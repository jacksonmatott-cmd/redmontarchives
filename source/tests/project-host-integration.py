"""Live HTTP integration with the local Worker, with deterministic model output.
Run against a seeded local server; never point this test at production.
"""
import json
import sys
import os
import threading
import time
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "qwen-host"))
import redmont_host as host

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8790"
assert base.startswith("http://127.0.0.1:"), "Use an isolated local test server."
def call(path, data=None, cookie=""):
    request = Request(base + path, data=None if data is None else json.dumps(data).encode(), headers={"Content-Type": "application/json", "Cookie": cookie})
    with urlopen(request, timeout=10) as response:
        result = json.load(response)
        return result, response.headers.get("Set-Cookie", "").split(";")[0]

_, cookie = call("/api/login", {"username": "kaelzvx", "password": os.environ["REDMONT_TEST_PASSWORD"]})
settings, _ = call("/api/research/settings", cookie=cookie)
call("/api/research/settings", {"revision": settings["revision"], "max_websites": 2}, cookie)
pair, _ = call("/api/research/pair", {}, cookie)
stop = threading.Event()
def research(prompt, limit, model, **kwargs):
    assert prompt == "Find creator evidence"
    assert limit == 2
    return [{"url": "https://example.org/evidence", "credibility": 8}, {"url": "https://example.net/data", "credibility": 6}]
with patch.object(host, "local_models", return_value=["qwen3:1.7b"]):
    worker = threading.Thread(target=host.run_host, args=({"site": base, "token": pair["token"], "model": "qwen3:1.7b", "max_websites": 3}, stop, lambda message: None), kwargs={"research_fn": research}, daemon=True)
    worker.start()
    try:
        deadline = time.monotonic() + 25
        while not call("/api/research/status")[0]["online"]:
            assert time.monotonic() < deadline
            time.sleep(.1)
        job, _ = call("/api/research/jobs", {"prompt": "Find creator evidence", "consent": True}, cookie)
        while True:
            result, _ = call("/api/research/jobs/" + job["job"]["id"], cookie=cookie)
            if result["job"]["status"] == "completed":
                break
            assert time.monotonic() < deadline, result
            time.sleep(.1)
        assert result["job"]["websites"] == research("Find creator evidence", 2, "qwen3:1.7b")
        assert all(set(row) == {"url", "credibility"} for row in result["job"]["websites"])
        print("PASS: real companion HTTP pairing, heartbeat, claim, completion, user result and website limit. Qwen inference used a test double.")
    finally:
        stop.set()
        worker.join(timeout=5)
