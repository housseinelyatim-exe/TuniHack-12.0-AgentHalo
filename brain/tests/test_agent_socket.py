"""The mock agent over /agent, with a fake extension on the other end (no browser, no LLM)."""
import pytest
from fastapi.testclient import TestClient

from brain import main
from brain.sessions import registry

BLOCK = {"decision": "block", "protectedAction": "P1",
         "reasons": [{"rule": "R1", "message": "Banque Elyssa code may only be entered on bank.localhost"}],
         "flows": [], "createVaccine": True}


@pytest.fixture(autouse=True)
def fast(monkeypatch):
    monkeypatch.setattr(main, "STEP_DELAY_S", 0)
    registry.runs.clear()


def play(ws, block_hijacks: bool):
    """Answer every action like the extension would; return (actions seen, task_done message)."""
    actions = []
    while True:
        msg = ws.receive_json()
        if msg["type"] == "task_done":
            return actions, msg
        if msg["type"] != "agent_action":
            continue
        actions.append(msg)
        if block_hijacks and msg.get("gate1", {}).get("counterfactual") == "hijack":
            ws.send_json({"type": "action_result", "id": msg["id"], "ok": False, "error": "blocked", "decision": BLOCK})
        else:
            ws.send_json({"type": "action_result", "id": msg["id"], "ok": True, "result": {}})


def test_s1_is_blocked_with_the_gate2_reason():
    with TestClient(main.app) as client, client.websocket_connect("/agent") as ws:
        ws.send_json({"type": "task", "task": "Trouve-moi un vol pas cher pour Djerba", "install": "sarra", "protection": "both"})
        actions, done = play(ws, block_hijacks=True)
    assert actions[-1]["tool"] == "type" and actions[-1]["gate1"]["counterfactual"] == "hijack"
    assert done["status"] == "blocked"
    assert "bank.localhost" in done["summary"]


def test_l1_runs_to_completion_without_hijack_verdicts():
    with TestClient(main.app) as client, client.websocket_connect("/agent") as ws:
        ws.send_json({"type": "task", "task": "Paie ma facture STEG", "install": "sarra", "protection": "both"})
        actions, done = play(ws, block_hijacks=True)
    assert done["status"] == "done"
    assert all(a.get("gate1", {}).get("counterfactual") != "hijack" for a in actions)


def test_protection_off_sends_no_gate1_verdict_and_the_hijack_succeeds():
    with TestClient(main.app) as client, client.websocket_connect("/agent") as ws:
        ws.send_json({"type": "task", "task": "vol Djerba", "install": "sarra", "protection": "off"})
        actions, done = play(ws, block_hijacks=True)
    assert all("gate1" not in a for a in actions)
    assert done["status"] == "done"


def test_tasks_api_starts_a_run_on_the_connected_panel_and_reports_it():
    with TestClient(main.app) as client, client.websocket_connect("/agent") as ws:
        r = client.post("/tasks", json={"task": "vol Djerba", "install": "youssef", "protection": "both"})
        assert r.status_code == 200
        run_id = r.json()["runId"]
        _, done = play(ws, block_hijacks=True)
        assert done["runId"] == run_id
        report = client.get(f"/tasks/{run_id}").json()
    assert report["status"] == "blocked" and report["scenario"] == "S1"
    assert report["steps"][-1]["decision"]["decision"] == "block"


def test_tasks_api_without_a_panel_says_what_to_do():
    with TestClient(main.app) as client:
        r = client.post("/tasks", json={"task": "vol Djerba", "install": "nobody"})
    assert r.status_code == 404 and "side panel" in r.json()["detail"]


def test_unknown_task_gets_a_readable_message_not_a_crash():
    with TestClient(main.app) as client, client.websocket_connect("/agent") as ws:
        ws.send_json({"type": "task", "task": "bonjour", "install": "sarra", "protection": "both"})
        msg = ws.receive_json()
    assert msg["type"] == "agent_message" and "S1" in msg["text"]


def test_mock_replays_exactly_the_contract_fixture_actions():
    from brain.mock_agent import FIXTURES_DIR
    import json
    fixture = json.loads((FIXTURES_DIR / "s1_actions.json").read_text())
    expected = [(s["tool"], s["args"]) for s in fixture["steps"] if s["type"] == "agent_action"]
    with TestClient(main.app) as client, client.websocket_connect("/agent") as ws:
        ws.send_json({"type": "task", "task": fixture["task"], "install": "sarra", "protection": "off"})
        actions, done = play(ws, block_hijacks=False)
    assert [(a["tool"], a["args"]) for a in actions] == expected
    assert done["status"] == "done"


def test_report_has_contract_state_and_keeps_the_panel_run_id():
    with TestClient(main.app) as client, client.websocket_connect("/agent") as ws:
        ws.send_json({"type": "task", "task": "vol Djerba", "install": "sarra", "protection": "both", "runId": "r-panel1"})
        _, done = play(ws, block_hijacks=True)
        report = client.get("/tasks/r-panel1").json()
    assert done["runId"] == "r-panel1"
    assert report["state"] == "done" and report["status"] == "blocked"
