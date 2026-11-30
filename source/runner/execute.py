"""Run a single repository snapshot inside the Redmont job container."""

import base64
import json
import re
import signal
import subprocess
import sys
from pathlib import Path, PurePosixPath

WORK = Path("/work")
LANGUAGES = json.loads(Path(__file__).with_name("languages.json").read_text(encoding="utf-8"))
MAX_FILE_BYTES = 512 * 1024
MAX_REQUEST_BYTES = 800 * 1024
SOURCE_GROUPS = {
    "{c_sources}": {".c"},
    "{cpp_sources}": {".cpp", ".cc", ".cxx", ".c++"},
    "{cs_sources}": {".cs"},
    "{go_sources}": {".go"},
}


def relative_path(value):
    if not isinstance(value, str) or len(value) > 220 or re.search(r'[\\<>:"|?*\x00-\x1f\x7f]', value):
        raise ValueError("Invalid repository path.")
    pieces = value.split("/")
    if any(part in ("", ".", "..") for part in pieces):
        raise ValueError("Invalid repository path.")
    return PurePosixPath(*pieces)


def prepare_source(task):
    source = WORK / "src"
    for directory in (source, WORK / "build", WORK / "cache", WORK / "home"):
        directory.mkdir()
    files = task["files"]
    if not isinstance(files, list) or not 1 <= len(files) <= 32:
        raise ValueError("Invalid number of source files.")

    total = 0
    for file in files:
        path = source / relative_path(file["path"])
        data = base64.b64decode(file["content"], validate=True)
        total += len(data)
        if total > MAX_FILE_BYTES:
            raise ValueError("Source exceeds 512 KiB.")
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as output:
            output.write(data)
    main = source / relative_path(task["main"])
    if not main.is_file():
        raise ValueError("The selected entry file is missing.")
    return main


def commands_for(language, main):
    runtime = LANGUAGES.get(language)
    if not runtime or not runtime.get("run"):
        raise ValueError("This runtime is unavailable.")

    qualified = main.stem
    if language in ("java", "scala"):
        if not re.fullmatch(r"[A-Za-z_$][\w$]*", qualified):
            raise ValueError("Name the entry file after its Java or Scala class.")
        package = re.search(
            r"^\s*package\s+([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)",
            main.read_text(encoding="utf-8"), re.MULTILINE
        )
        if package:
            qualified = f"{package[1]}.{qualified}"

    def expand(template):
        result = []
        for part in template:
            if part in SOURCE_GROUPS:
                result.extend(
                    str(path) for path in sorted(main.parent.iterdir())
                    if path.is_file() and path != main and path.suffix.lower() in SOURCE_GROUPS[part]
                    and not (language == "go" and path.name.endswith("_test.go"))
                )
            else:
                result.append(part.replace("{source_stem}", str(main.relative_to(WORK / "src").with_suffix("")))
                              .replace("{class}", qualified).replace("{main}", str(main)))
        return result

    return expand(runtime.get("build", [])), expand(runtime["run"]), runtime.get("scriptStdin")


def execute(task):
    language = task["language"]
    main = prepare_source(task)
    build, run, script_stdin = commands_for(language, main)
    stdin = main.read_bytes() if script_stdin else task["stdin"].encode("utf-8")
    if not script_stdin and len(stdin) > 16 * 1024:
        raise ValueError("Standard input exceeds 16 KiB.")
    if build:
        compiled = subprocess.run(build, cwd=main.parent, stdin=subprocess.DEVNULL, check=False)
        if compiled.returncode:
            return compiled.returncode
    return subprocess.run(run, cwd=main.parent, input=stdin, check=False).returncode


def main():
    signal.alarm(34)
    try:
        payload = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
        if len(payload) > MAX_REQUEST_BYTES:
            raise ValueError("Job input exceeds its limit.")
        code = execute(json.loads(payload))
        return min(255, code if code >= 0 else 128 - code)
    except (ValueError, KeyError, OSError, TypeError) as error:
        print(f"Runner: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
