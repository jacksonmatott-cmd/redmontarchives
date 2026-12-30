# Redmont Project · Local Qwen Host

Use this Windows companion to power website research on your existing Redmont website.

1. Install Python 3.11 or newer from https://www.python.org/downloads/ (include Tcl/Tk) and Ollama from https://ollama.com/download if they are not installed.
2. Keep Ollama open. In Terminal, install a local model with `ollama pull qwen3:1.7b`, or use an already installed Qwen model. Cloud models are rejected.
3. Extract this entire ZIP into its own folder. Open **START-REDMONT-HOST.cmd**. The first start creates a private Python environment and installs the pinned free search library.
4. Log in as the project owner at **https://redmontarchives.com/research-host**. Create a connection token and paste it into this program. Use your actual Redmont URL if it differs.
5. Choose your installed Qwen model, set a local website limit (1–30), and click **Start host**.
6. Open **/research** on your website and submit a prompt. The website returns only website links and credibility scores.

Your computer must stay awake with Ollama and this program running. No router changes, inbound port, tunnel, cloud AI key, or paid search subscription is needed. Python, Ollama and model installation are separate from the website deployment. Updates to the companion require downloading the new ZIP; it never silently executes code from GitHub.

The owner website setting controls the global maximum. The local maximum can reduce it further. Restart the host after changing its local settings. The owner can replace or revoke its token at any time. Windows protects the saved token for your signed-in Windows account using DPAPI. On other operating systems, the token is kept in memory and must be pasted again after restarting.

You can also use **Find websites locally** without pairing. Its output has only Website and Credibility columns. Double-click a website to open it.

## How research works

The program performs live web searches with the free DDGS search library, fetches readable public HTML pages, and asks your local Qwen model to select relevant candidates and estimate credibility from their evidence. It maps numeric model selections back to fetched URLs, so Qwen cannot invent links. Numeric IP URLs, private addresses, credentials in URLs and redirects into private networks are blocked. Unreadable pages and bot challenges are omitted. It never runs webpage instructions or exposes Ollama to the internet.

Scores range from 1 (poor evidence) to 10 (strong evidence). They are model estimates, not audited ratings or probabilities. Bounded excerpts have a maximum score of 7; full short pages can use the full scale. Identified authorship, primary evidence, source transparency, expertise and relevance guide the score. HTTPS or a .gov/.edu suffix alone does not justify a high score. Fewer than the selected maximum may be returned. Search blocking, model errors and offline states produce a service error rather than invented websites or scores.

The website stores prompts, account association and link/score results for up to 30 days in its existing D1 database. The project owner operates the host and receives queued prompts. Search services receive the prompt, and fetched websites receive a normal page request. Qwen inference runs locally. Avoid sensitive prompts. Deleting a request removes it from active website storage; an in-flight host may already have received it. Locally tried prompts/results are not saved by this program. Ollama and third-party services have their own logging and retention behavior.

## Troubleshooting

- **No models:** start Ollama, run `ollama pull qwen3:1.7b`, then click Refresh models.
- **Offline:** check the website address, paste a fresh token from the owner page, and click Start host. The website detects a heartbeat within a few seconds and marks it offline after 90 seconds without contact.
- **Search failure:** retry a different prompt after checking internet access. Free search engines can throttle or block automated queries.
- **Slow result:** larger Qwen models take more time. The host renews job leases while working. Stop/restart recovers abandoned work after five minutes; three unsuccessful attempts fail the request.
- **Setup fails:** use Python 3.11+ and run the launcher from the fully extracted folder. Remove only this program's `.venv` directory and rerun to reinstall dependencies; your settings remain in your Windows local application data folder.

Developer checks: `python -m unittest discover -s tests -v`.
