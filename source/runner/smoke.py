"""Check every configured native runtime with a small program."""

import base64
import json
import sys
from pathlib import Path

from agent import run_job

LANGUAGES = json.loads(Path(__file__).with_name("languages.json").read_text(encoding="utf-8"))
FIXTURES = {
    "javascript": ("main.js", 'console.log("redmont-ok");'),
    "typescript": ("folder/main.ts", 'const value: string = "redmont-ok"; console.log(value);'),
    "python": ("main.py", 'print("redmont-ok")'),
    "c": ("main.c", '#include <stdio.h>\nconst char *value(void);\nint main(void) { puts(value()); }'),
    "cpp": ("main.cpp", '#include <iostream>\nint main() { std::cout << "redmont-ok"; }'),
    "csharp": ("Main.cs", 'class Program { static void Main() { System.Console.WriteLine("redmont-ok"); } }'),
    "rust": ("main.rs", 'fn main() { println!("redmont-ok"); }'),
    "go": ("main.go", 'package main\nimport "fmt"\nfunc main() { fmt.Println("redmont-ok") }'),
    "java": ("example/Main.java", 'package example;\npublic class Main { public static void main(String[] x) { System.out.println("redmont-ok"); } }'),
    "kotlin": ("Main.kt", 'fun main() { println("redmont-ok") }'),
    "scala": ("Main.scala", 'object Main { def main(args: Array[String]): Unit = println("redmont-ok") }'),
    "ruby": ("main.rb", 'puts "redmont-ok"'),
    "php": ("main.php", '<?php echo "redmont-ok";'),
    "perl": ("main.pl", 'print "redmont-ok";'),
    "lua": ("main.lua", 'print("redmont-ok")'),
    "bash": ("main.sh", 'printf "%s\\n" redmont-ok'),
    "sql": ("main.sql", "SELECT 'redmont-ok';"),
    "r": ("main.r", 'cat("redmont-ok")'),
    "haskell": ("Main.hs", 'main = putStrLn "redmont-ok"'),
    "ocaml": ("main.ml", 'print_endline "redmont-ok";;'),
    "lisp": ("main.lisp", '(write-line "redmont-ok")'),
    "scheme": ("main.scm", '(display "redmont-ok")(newline)'),
    "tcl": ("main.tcl", 'puts "redmont-ok"'),
    "awk": ("main.awk", 'BEGIN { print "redmont-ok" }'),
    "erlang": ("main.escript", '#!/usr/bin/env escript\nmain(_) -> io:format("redmont-ok~n").'),
    "elixir": ("main.exs", 'IO.puts("redmont-ok")'),
    "pascal": ("main.pas", "program Main; begin writeln('redmont-ok'); end."),
    "fortran": ("main.f90", "program main\n print *, 'redmont-ok'\nend program main"),
    "d": ("main.d", 'import std.stdio; void main() { writeln("redmont-ok"); }'),
    "nim": ("main.nim", 'echo "redmont-ok"'),
    "cobol": ("main.cob", 'identification division.\nprogram-id. hello-world.\nprocedure division.\ndisplay "redmont-ok".\nstop run.\n')
}


def make_job(language):
    path, source = FIXTURES[language]
    files = [{"path": path, "content": base64.b64encode(source.encode()).decode()}]
    if language == "c":
        sibling = 'const char *value(void) { return "redmont-ok"; }'
        files.append({"path": "helper.c", "content": base64.b64encode(sibling.encode()).decode()})
    return {"language": language, "main": path, "files": files, "stdin": ""}


def main():
    assert set(FIXTURES) == {key for key, value in LANGUAGES.items() if value.get("run")}
    failed = 0
    for language in (sys.argv[1:] or FIXTURES):
        result = run_job(make_job(language))
        if result["exitCode"] == 0 and "redmont-ok" in result["output"]:
            print(f"{language}: passed", flush=True)
        else:
            print(f"{language}: failed ({result['exitCode']}) {result['output']}", flush=True)
            failed += 1
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
