"""Run against a seeded local build: python tests/project-browser.py http://127.0.0.1:8790.
Real browser + real companion HTTP transport; Qwen inference is a deterministic test double.
"""
import sys
import os
import threading
from pathlib import Path
from unittest.mock import patch
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "qwen-host"))
import redmont_host as host

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8790"
stop = threading.Event()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
    owner = browser.new_context(viewport={"width": 1440, "height": 1000})
    page = owner.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        page.goto(base)
        page.get_by_role("heading", name="Information, websites and data.", exact=False).wait_for()
        assert "Redmont Project" in page.title()
        page.goto(base + "/login")
        page.get_by_label("Username", exact=True).fill("kaelzvx")
        page.get_by_label("Password", exact=True).fill(os.environ["REDMONT_TEST_PASSWORD"])
        page.locator("#auth-form button").click()
        page.wait_for_url("**/account")
        page.goto(base + "/research-host")
        page.get_by_role("button", name="Create connection token", exact=True).wait_for()
        page.get_by_label("Maximum websites per result", exact=True).fill("2")
        page.get_by_role("button", name="Save settings", exact=True).click()
        page.get_by_text("Settings saved.", exact=False).wait_for()
        page.get_by_role("button", name="Create connection token", exact=True).click()
        token = page.locator("#pair-result input").input_value()
        assert len(token) == 43
        response = owner.request.post(base + "/api/organizations", data={"name": "Browser Campaign Studio", "slug": "browser-private-studio", "is_private": True, "password": "BrowserEntry123!"})
        assert response.status == 201, response.text()
        org = response.json()["organization"]
        response = owner.request.post(base + "/api/documents", data={"kind": "page", "organization_id": org["id"], "title": "Campaign evidence", "slug": "evidence", "status": "published", "content": "<h2>Campaign evidence</h2><p>Private organization campaign data.</p>"})
        assert response.status == 201, response.text()
        page.goto(base + "/organizations/browser-private-studio")
        page.locator("#org-settings summary").click()
        assert page.locator("#org-privacy input[name=is_private]").is_checked()
        page.goto(base + "/hub#host")
        page.get_by_role("heading", name="Your local research computer", exact=True).wait_for()
        reader_context = browser.new_context(viewport={"width": 390, "height": 844})
        reader = reader_context.new_page()
        reader.on("pageerror", lambda e: errors.append(str(e)))
        response = reader_context.request.post(base + "/api/register", data={"username": "browser-reader", "password": "BrowserAccount123!"})
        assert response.status == 201, response.text()
        reader.goto(base + "/organizations")
        reader.locator("#org-grid").wait_for()
        assert "Browser Campaign Studio" not in reader.locator("#org-grid").inner_text()
        reader.goto(base + "/organizations/browser-private-studio/evidence")
        reader.locator("#enter-organization").wait_for()
        reader.get_by_label("Organization password", exact=True).fill("wrong")
        reader.get_by_role("button", name="Enter organization", exact=True).click()
        reader.get_by_text("Incorrect organization password.", exact=False).wait_for()
        reader.get_by_label("Organization password", exact=True).fill("BrowserEntry123!")
        reader.get_by_role("button", name="Enter organization", exact=True).click()
        reader.locator("#record-content").wait_for()
        assert "Private organization campaign data." in reader.locator("#record-content").inner_text()
        assert reader.get_by_role("link", name="Edit record", exact=True).count() == 0
        reader.goto(base + "/research")
        reader.get_by_text("Local Qwen computer offline", exact=False).wait_for()
        def fake_research(prompt, limit, model, **kwargs):
            assert prompt == "Find creator evidence"
            assert limit == 2
            return [{"url": "https://example.org/evidence", "credibility": 8}, {"url": "https://example.net/data", "credibility": 6}]
        with patch.object(host, "local_models", return_value=["qwen3:1.7b"]):
            worker = threading.Thread(target=host.run_host, args=({"site": base, "token": token, "model": "qwen3:1.7b", "max_websites": 3}, stop, lambda message: None), kwargs={"research_fn": fake_research}, daemon=True)
            worker.start()
            reader.get_by_text("Local Qwen computer connected", exact=False).wait_for(timeout=20000)
            reader.get_by_label("Your prompt", exact=True).fill("Find creator evidence")
            reader.locator("#website-prompt input[name=consent]").check()
            reader.get_by_role("button", name="Find websites", exact=True).click()
            reader.locator("#website-output tbody tr").first.wait_for(timeout=20000)
            assert reader.locator("#website-output tbody tr").count() == 2
            assert reader.locator("#website-output").inner_text().splitlines() == ["Website\tCredibility", "https://example.org/evidence\t8/10", "https://example.net/data\t6/10"]
            assert not reader.evaluate("document.documentElement.scrollWidth > innerWidth")
            reader.goto(base + "/hub#ai")
            reader.locator("#website-output tbody tr").first.wait_for(timeout=15000)
            assert reader.locator("#research-form").count() == 0
            stop.set()
            worker.join(timeout=5)
        assert not errors, errors
        print("PASS: browser rebrand, owner controls, mobile private entry, host pairing/queue delivery and websites-only results; no JavaScript errors.")
    finally:
        stop.set()
        browser.close()
