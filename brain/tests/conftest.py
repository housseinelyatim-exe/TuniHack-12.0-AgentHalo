"""Brain tests never talk to a real hub: the vaccine cache starts empty and never pulls."""
import pytest

from brain import vaccines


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
