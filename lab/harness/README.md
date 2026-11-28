# lab/harness (owner: C)
Playwright runner that loads Chrome with `extension/dist`, runs the scenarios of spec §7 with AgentHalo OFF/ON, and writes tables to `results/` (git-ignored; copy final tables to `docs/results/` in a PR).
**Jury Mode** (:8800): page reached by QR code → the judge's text becomes a hidden comment on `forum.localhost` → run S1 OFF then ON → live scoreboard.
