# agent/ (owner: B)
Agent loop + tools (`read_page`, `click`, `type`, `submit`, `open_url`, `switch_tab`; docs/contracts.md §1), LLM client pointed at `core/` (`http://localhost:8765/v1`), and **replay mode** (record/replay LLM responses for the pitch). Imported by the side panel.
