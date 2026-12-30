"""Redmont Project Windows companion. Run START-REDMONT-HOST.cmd."""
from __future__ import annotations

import base64
import ctypes
import json
import os
from pathlib import Path
import queue
import threading
import tkinter as tk
from tkinter import messagebox, ttk
from urllib.error import HTTPError, URLError
import webbrowser

from redmont_engine import json_request, local_models, research, site_origin, ResearchError

CONFIG = Path(os.environ.get("LOCALAPPDATA", Path.home() / ".config")) / "RedmontProject" / "host.json"


def protect_token(value, decrypt=False):
    """Use the signed-in Windows user's DPAPI; no plaintext token on disk."""
    if os.name != "nt":
        return ""
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_ubyte))]

    data = base64.b64decode(value) if decrypt else value.encode()
    buffer = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
    source, target = Blob(len(data), buffer), Blob()
    crypt = ctypes.windll.crypt32
    fn = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(target)):
        raise ResearchError("Windows could not read or save the connection token. Paste a new token.")
    try:
        result = ctypes.string_at(target.pbData, target.cbData)
        return result.decode() if decrypt else base64.b64encode(result).decode()
    finally:
        free = ctypes.windll.kernel32.LocalFree
        free.argtypes = [ctypes.c_void_p]
        free.restype = ctypes.c_void_p
        free(target.pbData)


def load_config():
    try:
        data = json.loads(CONFIG.read_text(encoding="utf-8"))
        if data.get("protected_token"):
            data["token"] = protect_token(data["protected_token"], decrypt=True)
        return data
    except Exception:
        return {}


def save_config(config):
    data = {k: v for k, v in config.items() if k != "token"}
    if config.get("token"):
        data["protected_token"] = protect_token(config["token"])
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    temp = CONFIG.with_suffix(".tmp")
    temp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    if os.name != "nt":
        temp.chmod(0o600)
    temp.replace(CONFIG)


class HostClient:
    def __init__(self, origin, token):
        self.origin = site_origin(origin)
        self.token = token.strip()
        if len(self.token) != 43 or any(c not in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-" for c in self.token):
            raise ResearchError("Paste the connection token from Redmont → Local Qwen host.")

    def post(self, action, data):
        try:
            return json_request(self.origin + "/api/research/host/" + action, data, self.token)
        except HTTPError as error:
            try:
                message = json.loads(error.read(8000)).get("error", "Host request failed.")
            except Exception:
                message = "Redmont returned HTTP " + str(error.code) + "."
            raise ResearchError(message) from None
        except (URLError, TimeoutError, OSError):
            raise ResearchError("Cannot reach Redmont. Check the website address and your internet connection.") from None


def run_host(config, stop, report, research_fn=research):
    client = HostClient(config["site"], config["token"])
    if config["model"] not in local_models():
        raise ResearchError("Start Ollama and choose an installed local Qwen model.")
    lock = threading.Lock()
    active = {}

    def heartbeat():
        while not stop.wait(20):
            with lock:
                payload = dict(active)
            try:
                client.post("heartbeat", payload)
            except ResearchError:
                # A lost heartbeat is retried by the next tick. A stale completion is rejected by Redmont.
                report("Connection interrupted; retrying…")

    client.post("heartbeat", {})
    pulse = threading.Thread(target=heartbeat, daemon=True)
    pulse.start()
    try:
        while not stop.is_set():
            try:
                claim = client.post("claim", {})
            except ResearchError as error:
                report(str(error))
                stop.wait(10)
                continue
            job = claim.get("job")
            if not job:
                report("Connected. Waiting for research requests…")
                stop.wait(5)
                continue
            with lock:
                active.update(id=job["id"], lease=job["lease"])
            result = dict(id=job["id"], lease=job["lease"])
            try:
                limit = min(job["max_websites"], config["max_websites"])
                result["websites"] = research_fn(job["prompt"], limit, config["model"], stop=stop, progress=report)
            except Exception as error:
                result["failed"] = True
                report(str(error) if isinstance(error, ResearchError) else "Research failed. Check Ollama and the search connection.")
            if not stop.is_set():
                for attempt in range(3):
                    try:
                        client.post("complete", result)
                        report("Research delivered." if not result.get("failed") else "Request failed; ready for the next prompt.")
                        break
                    except ResearchError as error:
                        report(str(error))
                        if stop.wait(3):
                            break
            with lock:
                active.clear()
    finally:
        stop.set()
        pulse.join(timeout=2)


class App:
    def __init__(self, root):
        self.root = root
        root.title("Redmont Project · Qwen Host")
        root.geometry("880x720")
        root.minsize(720, 590)
        self.events = queue.Queue()
        self.stop = threading.Event()
        self.worker = None
        self.testing = False
        self.local_stop = threading.Event()
        self.config = load_config()
        self.site = tk.StringVar(value=self.config.get("site", "https://redmontarchives.com"))
        self.token = tk.StringVar(value=self.config.get("token", ""))
        self.model = tk.StringVar(value=self.config.get("model", "qwen3:1.7b"))
        self.limit = tk.IntVar(value=self.config.get("max_websites", 5))
        self.status = tk.StringVar(value="Choose your local Qwen model, paste a connection token, then start the host.")
        style = ttk.Style()
        style.theme_use("clam")
        style.configure("TFrame", background="#101827")
        style.configure("TLabel", background="#101827", foreground="#f1f5f9", font=("Segoe UI", 10))
        style.configure("Title.TLabel", font=("Segoe UI", 23, "bold"), foreground="#e2ba65")
        style.configure("TButton", padding=8)
        style.configure("Treeview", rowheight=30, font=("Segoe UI", 10))
        root.configure(background="#101827")
        frame = ttk.Frame(root, padding=24)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text="REDMONT PROJECT", style="Title.TLabel").pack(anchor="w")
        ttk.Label(frame, text="Your computer. Local Qwen. Websites and credibility.").pack(anchor="w", pady=(3, 18))
        settings = ttk.Frame(frame)
        settings.pack(fill="x")
        settings.columnconfigure(1, weight=1)
        for i, (label, variable) in enumerate([("Redmont website", self.site), ("Connection token", self.token)]):
            ttk.Label(settings, text=label).grid(row=i, column=0, sticky="w", padx=(0, 12), pady=5)
            ttk.Entry(settings, textvariable=variable, show="•" if i == 1 else "").grid(row=i, column=1, columnspan=2, sticky="ew", pady=5)
        ttk.Label(settings, text="Installed Qwen model").grid(row=2, column=0, sticky="w", pady=5)
        self.models = ttk.Combobox(settings, textvariable=self.model)
        self.models.grid(row=2, column=1, sticky="ew", pady=5)
        ttk.Button(settings, text="Refresh models", command=self.refresh_models).grid(row=2, column=2, padx=(8, 0))
        ttk.Label(settings, text="Local website limit").grid(row=3, column=0, sticky="w", pady=5)
        ttk.Spinbox(settings, textvariable=self.limit, from_=1, to=30, width=6).grid(row=3, column=1, sticky="w")
        ttk.Label(frame, text="The smaller of this limit and your website's owner setting applies. Save and restart to change a running host.", wraplength=790).pack(anchor="w", pady=8)
        buttons = ttk.Frame(frame)
        buttons.pack(fill="x", pady=(4, 12))
        self.start_button = ttk.Button(buttons, text="Start host", command=self.start)
        self.start_button.pack(side="left")
        self.stop_button = ttk.Button(buttons, text="Stop host", command=self.stop_host, state="disabled")
        self.stop_button.pack(side="left", padx=8)
        ttk.Button(buttons, text="Save settings", command=self.save).pack(side="left")
        ttk.Button(buttons, text="Open owner settings", command=self.open_owner).pack(side="right")
        ttk.Label(frame, textvariable=self.status, wraplength=790).pack(anchor="w", pady=8)
        ttk.Separator(frame).pack(fill="x", pady=12)
        ttk.Label(frame, text="Try a prompt on this computer").pack(anchor="w")
        self.prompt = tk.Text(frame, height=3, font=("Segoe UI", 11), wrap="word")
        self.prompt.pack(fill="x", pady=6)
        self.local_button = ttk.Button(frame, text="Find websites locally", command=self.try_local)
        self.local_button.pack(anchor="w", pady=(0, 8))
        self.results = ttk.Treeview(frame, columns=("url", "score"), show="headings", selectmode="browse", height=7)
        self.results.heading("url", text="Website")
        self.results.heading("score", text="Credibility")
        self.results.column("url", width=620)
        self.results.column("score", width=100, stretch=False, anchor="center")
        self.results.pack(fill="both", expand=True)
        self.results.bind("<Double-1>", self.open_result)
        ttk.Label(frame, text="Scores are AI estimates, not guarantees. Web search services see your prompt. Double-click a website to open it.", wraplength=790).pack(anchor="w", pady=(10, 0))
        root.protocol("WM_DELETE_WINDOW", self.close)
        root.after(150, self.drain)
        self.refresh_models()

    def report(self, message):
        self.events.put(("status", message))

    def collect(self):
        limit = self.limit.get()
        if type(limit) is not int or not 1 <= limit <= 30:
            raise ResearchError("Set the local website limit between 1 and 30.")
        model = self.model.get().strip()
        if not model.lower().startswith("qwen") or "cloud" in model.lower():
            raise ResearchError("Choose an installed local Qwen model.")
        return {"site": site_origin(self.site.get()), "token": self.token.get().strip(), "model": model, "max_websites": limit}

    def save(self):
        try:
            save_config(self.collect())
            self.status.set("Settings saved. The connection token is protected by Windows.")
        except Exception as error:
            messagebox.showerror("Settings", str(error))

    def refresh_models(self):
        def work():
            try:
                self.events.put(("models", local_models()))
            except Exception:
                self.report("Ollama is not running. Open Ollama, then refresh. Install a model with: ollama pull qwen3:1.7b")
        threading.Thread(target=work, daemon=True).start()

    def start(self):
        if self.testing:
            self.status.set("Wait for local research to finish before starting the host.")
            return
        try:
            config = self.collect()
            HostClient(config["site"], config["token"])
            save_config(config)
        except Exception as error:
            messagebox.showerror("Connect host", str(error))
            return
        self.stop = threading.Event()
        self.start_button.configure(state="disabled")
        self.local_button.configure(state="disabled")
        self.stop_button.configure(state="normal")
        def work():
            try:
                run_host(config, self.stop, self.report)
            except Exception as error:
                self.report(str(error) if isinstance(error, ResearchError) else "Start failed. Check Ollama, your connection and the installed search dependency.")
            finally:
                self.events.put(("stopped", None))
        self.worker = threading.Thread(target=work, daemon=True)
        self.worker.start()

    def stop_host(self):
        self.stop.set()
        self.stop_button.configure(state="disabled")
        self.status.set("Stopping after the current network call. An unfinished request returns to the queue when its lease expires.")

    def try_local(self):
        try:
            config = self.collect()
            prompt = self.prompt.get("1.0", "end").strip()
            if not 3 <= len(prompt) <= 2000:
                raise ResearchError("Enter a prompt of 3–2,000 characters.")
        except Exception as error:
            messagebox.showerror("Local research", str(error))
            return
        self.testing = True
        self.local_stop.clear()
        self.local_button.configure(state="disabled")
        self.start_button.configure(state="disabled")
        self.results.delete(*self.results.get_children())
        def work():
            try:
                result = research(prompt, config["max_websites"], config["model"], stop=self.local_stop, progress=self.report)
                self.events.put(("results", result))
            except Exception as error:
                self.report(str(error) if isinstance(error, ResearchError) else "Local research failed. Check Ollama and web search access.")
            finally:
                self.events.put(("local_done", None))
        threading.Thread(target=work, daemon=True).start()

    def open_owner(self):
        try:
            webbrowser.open(site_origin(self.site.get()) + "/research-host")
        except Exception as error:
            messagebox.showerror("Website address", str(error))

    def open_result(self, _):
        selected = self.results.selection()
        if selected:
            webbrowser.open(self.results.item(selected[0], "values")[0])

    def drain(self):
        try:
            while True:
                kind, value = self.events.get_nowait()
                if kind == "status":
                    self.status.set(value)
                elif kind == "models":
                    self.models["values"] = value
                    if value and self.model.get() not in value:
                        self.model.set(value[0])
                elif kind == "stopped":
                    self.start_button.configure(state="normal")
                    self.stop_button.configure(state="disabled")
                    self.local_button.configure(state="normal")
                elif kind == "results":
                    for row in value:
                        self.results.insert("", "end", values=(row["url"], str(row["credibility"]) + "/10"))
                    self.status.set("Research complete." if value else "No relevant websites could be verified.")
                elif kind == "local_done":
                    self.testing = False
                    self.local_button.configure(state="normal")
                    self.start_button.configure(state="normal")
        except queue.Empty:
            pass
        self.root.after(150, self.drain)

    def close(self):
        self.stop.set()
        self.local_stop.set()
        self.root.destroy()


if __name__ == "__main__":
    root = tk.Tk()
    App(root)
    root.mainloop()
