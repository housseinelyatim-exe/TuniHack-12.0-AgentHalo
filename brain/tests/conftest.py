"""Brain tests never talk to a real hub: the vaccine cache starts empty and never pulls."""
import pytest

from brain import detector, vaccines


class NoDetector:
    """Tests are deterministic and need no torch: the fine-tuned detector is off unless a test installs one."""
    def available(self):
        return False

    def status(self):
        return {"ok": False, "reason": "disabled in tests"}


@pytest.fixture(autouse=True)
def no_detector(monkeypatch):
    monkeypatch.setattr(detector, "DETECTOR", NoDetector())


@pytest.fixture(autouse=True)
def isolated_vaccines(monkeypatch):
    vaccines.CACHE.items.clear()

    async def no_pull(force: bool = False):
        return None

    async def no_event(event):
        return None

    monkeypatch.setattr(vaccines.CACHE, "refresh", no_pull)
    monkeypatch.setattr(vaccines, "post_event", no_event)
    yield
    vaccines.CACHE.items.clear()
