#!/usr/bin/env bash
# Owner: see CLAUDE.md. Run from anywhere.
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
exec uv run uvicorn sites.server:app --port 8080
