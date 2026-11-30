# Redmont Archives code workspace

The owner workspace keeps repositories, file paths, file contents, revision messages and queued runs encrypted in the existing D1 database. The Cloudflare Worker decrypts these records for the signed-in owner or, for a selected run, the paired runner. Cloudflare applies the new tables automatically on first use. The public archive and the workspace have separate sign-ins.

## Enable the workspace on the existing Pages project

Use the existing **redmontarchives** Pages project and its **DB** binding. In **Settings → Variables and Secrets**, add the following production secrets as encrypted values. Run the helper commands from the editable source folder with Node.js installed. They work without npm install.

| Cloudflare secret | Where to get the value |
| --- | --- |
| `REDMONT_CODE_KEY` | Run `node tools/workspace-secrets.mjs key` once. Save a private copy of the result. |
| `REDMONT_CODE_PASSWORD_HASH` | Run `node tools/workspace-secrets.mjs password` and enter the intended owner password at the hidden prompt. Paste the resulting verifier. |

The repository key unlocks existing data. Keep the same key during deploys and password changes. To change the password, generate and replace only `REDMONT_CODE_PASSWORD_HASH`. That invalidates existing workspace sessions.

Deploy using your existing Git-connected Pages project or the prebuilt upload package. To open the workspace, click an empty part of the archive page and use the number pad to enter **0 → 1 → 1 → 3 → 1 → 4** within 30 seconds. Sign in as **kaelzvx** with the workspace password. The workspace sign-in has a two-minute entry window.

## Repositories and runs

Create a repository, add a text file, or upload files or a folder. The workspace keeps the latest 12 revisions per file. A file can be 512 KiB, and a repository can hold up to 120 files totaling 10 MiB. ZIP downloads contain the current saved files in their original folder structure.

JavaScript, TypeScript and Redmont Script run in the browser. The JavaScript sandbox supports standard JavaScript, `console.log()`, and `readline()`. For Node.js and the other toolchains, connect the runner below. Select **Include repository files** when the entry script needs companion files. Connected runs support up to 32 files and 512 KiB of inputs. The runtime uses installed standard libraries and has no network access.

## Connect the 31-language runner

Use a dedicated Linux VM with Docker and Python 3. Rootless Docker reduces the privileges held by the engine. The agent connects out to Redmont Archives over HTTPS, so it requires neither an inbound port nor a separate domain. Each job runs as a non-root user in a fresh container with a read-only root filesystem and bounded execution time, memory, processes and output.

1. Run `node tools/workspace-secrets.mjs runner` from the source folder. Keep the runner token private and set the printed `REDMONT_CODE_RUNNER_HASH` value as an encrypted Pages secret.
2. In the source package, open the `runner` directory. Run `docker build -t redmont-runner:1 .`.
3. Run `python3 agent.py` and paste the runner token at its prompt. The agent uses `https://redmontarchives.com` by default. For a different deployment, pass `--url https://your-site.example`.

In Java and Scala, name the entry file after the main class or object. For compiled projects with dependencies or custom build steps, prepare a standard-library entry file and include its required repository files. Languages and entry-file extensions are listed in `runner/languages.json`.

## Redmont Script

Save a file ending in `.rms`. The language uses `let`, `set`, `print`, `if`/`else`/`end` and `repeat`/`end`. Expressions accept numbers, quoted strings, booleans, arithmetic, comparisons, `and`, `or`, `not`, and the `input()`, `number()`, `text()`, and `length()` functions. Start a comment line with `#`.

```text
let name = input()
let total = 0
repeat 3
  set total = total + 2
end
if total >= 6
  print "Hello, " + name
  print "Total: " + total
end
```
