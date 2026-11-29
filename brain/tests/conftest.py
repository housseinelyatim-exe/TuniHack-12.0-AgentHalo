"""Brain tests are deterministic: no fine-tuned detector unless a test installs one."""
import pytest

from brain import detector


class NoDetector:
    """Tests are deterministic and need no torch: the fine-tuned detector is off unless a test installs one."""
    def available(self):
        return False

    def status(self):
        return {"ok": False, "reason": "disabled in tests"}


@pytest.fixture(autouse=True)
def no_detector(monkeypatch):
    monkeypatch.setattr(detector, "DETECTOR", NoDetector())

