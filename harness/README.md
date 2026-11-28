# harness/ (owner: C)
Playwright harness: runs every scenario (spec §7) × configuration (off / gate1 / gate2 / both / both+vaccines) by calling the brain's `POST /tasks` (contract K6), then reads the sites' ground-truth **oracle** `GET /__oracle` (K7) and resets with `POST /__reset`. Writes CSV/Markdown to `eval/results/`. Before the brain is ready, it replays fixtures against the sites.
