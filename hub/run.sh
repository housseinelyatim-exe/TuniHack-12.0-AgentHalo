#!/usr/bin/env bash
# Starts the hub on :8790. Run from anywhere.
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
exec uv run uvicorn hub.main:app --port 8790
