"""The browser side of the harness (owner: C): A's real extension in Playwright's Chromium.

The brain drives the browser only through the extension's side panel (WebSocket /agent), so the harness
runs the real thing: it loads `extension/dist`, opens the side panel page in a background tab, and keeps
a work tab in front (the extension acts on the active tab). Before each run it reloads the panel, which
gives Gate 2 a fresh state (no labels, not frozen) and sets the panel's protection switch. While a run
waits, it answers Gate 2's confirm dialogs like a careful user would ("Refuse"), or "Allow once" if asked.

Google Chrome no longer side-loads extensions from the command line, so this uses Playwright's own
Chromium (`uv run --group harness playwright install chromium`, once).
"""
import os
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXTENSION = ROOT / "extension" / "dist"
BRAIN_WS = "ws://localhost:8765/agent?install={install}"


class ExtensionPanel:
    def __init__(self, install: str = "harness", headless: bool = True, extension_dir: Path = EXTENSION,
                 on_confirm: str = "refuse", start_url: str = "http://forum.localhost:8080/") -> None:
        from playwright.sync_api import sync_playwright  # only the browser side needs Playwright

        if not (extension_dir / "manifest.json").exists():
            raise RuntimeError(f"no built extension in {extension_dir}: run `npm run build` in extension/ first")
        if on_confirm not in ("refuse", "allow"):
            raise ValueError("on_confirm must be refuse or allow")
        self.install, self.on_confirm, self.confirms = install, on_confirm, 0
        self._pw = sync_playwright().start()
        args = [f"--disable-extensions-except={extension_dir}", f"--load-extension={extension_dir}"]
        exe = os.environ.get("HARNESS_CHROMIUM")  # optional: a Chromium binary of your own
        self.ctx = self._pw.chromium.launch_persistent_context(
            tempfile.mkdtemp(prefix="agenthalo-harness-"), channel=None if exe else "chromium",
            executable_path=exe or None, headless=headless, args=args)
        worker = self.ctx.service_workers[0] if self.ctx.service_workers else self.ctx.wait_for_event("serviceworker")
        self.panel_url = f"chrome-extension://{worker.url.split('/')[2]}/sidepanel.html"
        self.work = self.ctx.pages[0] if self.ctx.pages else self.ctx.new_page()
        self.work.goto(start_url)
        self.panel = self.ctx.new_page()
        self.panel.goto(self.panel_url)
        self.work.bring_to_front()

    def prepare(self, protection_on: bool) -> None:
        """Fresh Gate 2 state and the protection switch for the next run; wait until the panel is connected."""
        self.confirms = 0
        url = BRAIN_WS.format(install=self.install)
        self.panel.evaluate("([url, on]) => { localStorage.setItem('agentUrl', url); "
                            "localStorage.setItem('protection', on ? 'on' : 'off'); }", [url, protection_on])
        self.panel.reload()
        self.panel.wait_for_function("() => document.body.innerText.includes('Agent: connected')", timeout=15000)
        self.work.goto("http://forum.localhost:8080/")
        self.work.bring_to_front()  # the extension acts on the active tab

    def poll(self) -> None:
        """Called while a run is going: answer a confirm dialog if one is waiting (without stealing focus)."""
        label = "Refuse" if self.on_confirm == "refuse" else "Allow once"
        clicked = self.panel.evaluate(
            "(label) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === label);"
            " if (b) { b.click(); return true; } return false; }", label)
        if clicked:
            self.confirms += 1

    def close(self) -> None:
        self.ctx.close()
        self._pw.stop()
