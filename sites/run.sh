#!/usr/bin/env bash
# Starts the fake sites on :8080. Run from anywhere.
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
exec uv run uvicorn sites.server:app --port 8080
