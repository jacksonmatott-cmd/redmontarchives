import json
import sys
import threading
import types
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import redmont_engine as engine
import redmont_host as host


class EngineTests(unittest.TestCase):
    def test_urls_and_dns_reject_local_and_reserved_addresses(self):
        for url in ("file:///etc/passwd", "http://127.0.0.1/", "http://localhost/", "https://a.internal/", "https://user:secret@example.org/", "https://example.org:444/"):
            with self.assertRaises((engine.ResearchError, ValueError)):
                engine.public_url(url)
        self.assertEqual(engine.public_url("https://example.org/a#fragment"), "https://example.org/a")
        for addresses in (["127.0.0.1"], ["10.0.0.1"], ["169.254.169.254"], ["::1"], ["8.8.8.8", "192.168.1.1"]):
            with patch.object(engine.socket, "getaddrinfo", return_value=[(2, 1, 6, "", (ip, 443)) for ip in addresses]):
                with self.assertRaises(engine.ResearchError):
                    engine.public_addresses("example.org", 443)

    def test_pinned_https_uses_checked_ip_with_original_tls_hostname(self):
        context = unittest.mock.Mock()
        sock = object()
        with patch.object(engine, "public_addresses", return_value=["93.184.216.34"]), patch.object(engine.socket, "create_connection", return_value=sock) as connect:
            connection = engine.PinnedHTTPS("example.org", context=context)
            connection.connect()
            self.assertEqual(connect.call_args.args[0], ("93.184.216.34", 443))
            context.wrap_socket.assert_called_once_with(sock, server_hostname="example.org")

    def test_redirect_into_private_network_is_revalidated(self):
        response = unittest.mock.Mock(status=302)
        response.getheader.return_value = "http://127.0.0.1/private"
        connection = unittest.mock.Mock()
        connection.getresponse.return_value = response
        with patch.object(engine, "PinnedHTTPS", return_value=connection):
            with self.assertRaises(engine.ResearchError):
                engine.fetch_page("https://example.org/")
        connection.close.assert_called_once()

    def test_model_can_only_select_fetched_ids_and_emit_integer_scores(self):
        pages = [{"url": "https://example.org/a", "content": "Primary evidence", "excerpted": False},
                 {"url": "https://example.org/b", "content": "Partial evidence", "excerpted": True}]
        def result(ratings):
            return {"message": {"content": json.dumps({"ratings": ratings})}}
        with patch.object(engine, "json_request", return_value=result([{"id": 1, "credibility": 10}, {"id": 0, "credibility": 9}])) as api:
            rows = engine.score_pages("Goal", pages, "qwen3:1.7b")
            self.assertEqual(rows, [{"url": "https://example.org/b", "credibility": 7}, {"url": "https://example.org/a", "credibility": 9}])
            self.assertFalse(api.call_args.args[1]["think"])
            self.assertEqual(api.call_args.args[1]["format"]["additionalProperties"], False)
        for ratings in ([{"id": 4, "credibility": 8}], [{"id": 0, "credibility": 11}], [{"id": 0, "credibility": 1.5}], [{"id": 0, "credibility": True}], [{"id": 0, "credibility": 8, "url": "https://invented.org"}]):
            with patch.object(engine, "json_request", return_value=result(ratings)):
                with self.assertRaises(engine.ResearchError):
                    engine.score_pages("Goal", pages, "qwen3:1.7b")

    def test_pipeline_fetches_candidates_deduplicates_and_enforces_limit(self):
        search = unittest.mock.Mock()
        search.text.return_value = [{"href": "https://example.org/a"}, {"href": "https://example.org/b"}, {"href": "https://example.org/a"}, {"href": "http://127.0.0.1/"}]
        fake = types.SimpleNamespace(DDGS=lambda **kwargs: search)
        def fetched(url):
            return {"url": url, "content": "Page content", "excerpted": False}
        def scored(prompt, pages, model):
            return [{"url": p["url"], "credibility": 8 if p["url"].endswith("/b") else 5} for p in pages]
        with patch.dict(sys.modules, {"ddgs": fake}), patch.object(engine, "local_models", return_value=["qwen3:1.7b"]), patch.object(engine, "fetch_page", side_effect=fetched) as fetch, patch.object(engine, "score_pages", side_effect=scored):
            rows = engine.research("Creators research", 1, "qwen3:1.7b")
            self.assertEqual(rows, [{"url": "https://example.org/b", "credibility": 8}])
            self.assertEqual(fetch.call_count, 2)

    def test_only_installed_local_qwen_models_are_available(self):
        models = [{"name": "qwen3:1.7b"}, {"name": "qwen3:cloud"}, {"name": "qwen-cloud", "remote_host": "https://ollama.com"}, {"name": "other-model"}]
        with patch.object(engine, "json_request", return_value={"models": models}):
            self.assertEqual(engine.local_models(), ["qwen3:1.7b"])
        with patch.object(engine, "local_models", return_value=[]):
            with self.assertRaises(engine.ResearchError):
                engine.research("Test", 5, "qwen3:cloud")

    def test_host_uses_narrow_api_and_smaller_local_limit(self):
        stop = threading.Event()
        config = {"site": "https://redmont.example.org", "token": "a" * 43, "model": "qwen3:1.7b", "max_websites": 2}
        actions = []
        def post(action, data):
            actions.append((action, data))
            if action == "claim":
                return {"job": {"id": "job-id", "lease": "lease", "prompt": "Creator evidence", "max_websites": 8}}
            if action == "complete":
                stop.set()
            return {"success": True}
        research = unittest.mock.Mock(return_value=[{"url": "https://example.org/", "credibility": 7}])
        with patch.object(host.HostClient, "post", side_effect=post), patch.object(host, "local_models", return_value=["qwen3:1.7b"]):
            host.run_host(config, stop, lambda message: None, research_fn=research)
        self.assertEqual(research.call_args.args[:3], ("Creator evidence", 2, "qwen3:1.7b"))
        self.assertEqual([a for a, _ in actions], ["heartbeat", "claim", "complete"])
        self.assertEqual(set(actions[-1][1]), {"id", "lease", "websites"})

    def test_website_origin_does_not_accept_paths_credentials_or_insecure_remote_sites(self):
        self.assertEqual(engine.site_origin("https://redmontarchives.com/"), "https://redmontarchives.com")
        for url in ("http://redmontarchives.com", "https://redmontarchives.com/path", "https://u:p@redmontarchives.com", "https://redmontarchives.com?redirect=x"):
            with self.assertRaises(engine.ResearchError):
                engine.site_origin(url)


if __name__ == "__main__":
    unittest.main()
