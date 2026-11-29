#!/usr/bin/env bash
# Starts the brain on :8765. Run from anywhere.
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
# Gate 1 detector (optional): with its weights in models/gate1 (or GATE1_MODEL), run with the gate1 dependency group
GROUP=""; [ -f "${GATE1_MODEL:-models/gate1}/config.json" ] && GROUP="--group gate1"
exec uv run $GROUP uvicorn brain.main:app --port 8765
