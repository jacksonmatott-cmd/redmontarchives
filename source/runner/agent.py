"""Fetch and execute one job at a time over the archive's HTTPS connection."""

import argparse
import getpass
import http.client
import json
import os
import re
import selectors
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from uuid import uuid4

IMAGE = "redmont-runner:1"
MAX_OUTPUT = 32 * 1024
MAX_PAYLOAD = 800 * 1024
MAX_SECONDS = 40
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def endpoint(value):
    url = urllib.parse.urlsplit(value)
    if url.username is not None or url.password is not None or url.query or url.fragment or url.path.strip("/"):
        raise ValueError("Use only the archive origin, for example https://redmontarchives.com.")
    if not url.hostname or (url.scheme != "https" and (url.scheme != "http" or url.hostname != "127.0.0.1")):
        raise ValueError("Use HTTPS for the archive origin.")
    return value.rstrip("/") + "/api/code-workspace/runner"


def call(url, token, body):
    request = urllib.request.Request(
        url, data=json.dumps(body, separators=(",", ":")).encode("utf-8"),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"}
    )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(request, timeout=12) as response:
        data = response.read(MAX_PAYLOAD + 1)
    if len(data) > MAX_PAYLOAD:
        raise ValueError("The archive returned a response larger than a job.")
    return json.loads(data)


def container_command(name):
    return [
        "docker", "run", "--rm", "-i", "--name", name, "--pull=never",
        "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--user=65532:65532", "--init", "--pids-limit=80", "--cpus=1",
        "--memory=768m", "--memory-swap=768m", "--ulimit", "nofile=256:256",
        "--tmpfs", "/work:rw,exec,nosuid,nodev,size=256m,mode=1777",
        "--tmpfs", "/tmp:rw,nosuid,nodev,size=64m,mode=1777",
        "--log-driver=none", IMAGE
    ]


def run_job(job):
    fields = {key: job[key] for key in ("language", "main", "files", "stdin")}
    payload = json.dumps(fields, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(payload) > MAX_PAYLOAD:
        return {"output": "Job exceeds the runner's input limit.", "exitCode": 1}

    name = "redmont-job-" + uuid4().hex
    output = bytearray()
    timed_out = False
    truncated = False
    deadline = time.monotonic() + MAX_SECONDS
    with tempfile.TemporaryFile() as source:
        source.write(payload)
        source.seek(0)
        process = subprocess.Popen(container_command(name), stdin=source, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try:
            with selectors.DefaultSelector() as waiter:
                waiter.register(process.stdout, selectors.EVENT_READ)
                while not timed_out and not truncated:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0 or not waiter.select(remaining):
                        timed_out = True
                        break
                    chunk = os.read(process.stdout.fileno(), 4096)
                    if not chunk:
                        break
                    available = MAX_OUTPUT - len(output)
                    output.extend(chunk[:available])
                    truncated = len(chunk) > available
            if not timed_out and not truncated:
                try:
                    process.wait(timeout=max(0.01, deadline - time.monotonic()))
                except subprocess.TimeoutExpired:
                    timed_out = True
        finally:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=3)
                subprocess.run(["docker", "rm", "-f", "-v", name], stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, timeout=8, check=False)
            process.stdout.close()

    code = process.returncode
    if code == 142:  # The sandbox's own 34-second wall clock limit.
        timed_out = True
    final = output.decode("utf-8", errors="replace")
    encoded = final.encode("utf-8")
    if len(encoded) > MAX_OUTPUT:
        final = encoded[:MAX_OUTPUT].decode("utf-8", errors="ignore")
        truncated = True
    return {
        "output": final, "exitCode": 124 if timed_out else min(255, code if code >= 0 else 128 - code),
        "timedOut": timed_out, "truncated": truncated
    }


def runner_loop(url, token):
    pending = None
    while True:
        try:
            if pending:
                call(url, token, pending)
                pending = None
                print("Run completed.", flush=True)
            else:
                job = call(url, token, {"action": "claim"}).get("job")
                if job:
                    try:
                        result = run_job(job)
                    except (OSError, subprocess.SubprocessError):
                        result = {"output": "The Docker sandbox could not complete this run.", "exitCode": 125}
                    pending = {"action": "finish", "id": job["id"], "lease": job["lease"], **result}
                    continue
                time.sleep(3)
        except urllib.error.HTTPError as error:
            if error.code == 401:
                raise ValueError("The archive rejected the runner token.") from None
            if error.code == 409 and pending:
                pending = None
            if 300 <= error.code < 400 or error.code == 404:
                raise ValueError("Use the final archive origin with the runner feature configured.") from None
            if error.code >= 500:
                print("Archive temporarily unavailable. Retrying.", file=sys.stderr, flush=True)
            time.sleep(5)
        except (urllib.error.URLError, TimeoutError, http.client.HTTPException):
            print("Connection interrupted. Retrying.", file=sys.stderr, flush=True)
            time.sleep(5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="https://redmontarchives.com")
    args = parser.parse_args()
    if os.name != "posix":
        parser.error("Start the runner from a Linux VM or a WSL2 terminal with the Docker CLI.")
    try:
        url = endpoint(args.url)
        result = subprocess.run(["docker", "image", "inspect", IMAGE], stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=12, check=False)
        if result.returncode != 0:
            parser.error("Build the runner image first with docker build -t redmont-runner:1 .")
        token = os.environ.get("REDMONT_RUNNER_TOKEN") or getpass.getpass("Runner token: ")
        if not TOKEN.fullmatch(token):
            raise ValueError("Enter the generated runner token.")
        # The token belongs to the agent. Do not inherit it into Docker CLI subprocesses.
        os.environ.pop("REDMONT_RUNNER_TOKEN", None)
        print("Connecting the private runner. Press Ctrl+C to stop.", flush=True)
        runner_loop(url, token)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Runner: {error}\n")
    except KeyboardInterrupt:
        print("\nRunner stopped.")


if __name__ == "__main__":
    main()
