#!/usr/bin/env bash
# Starts the lab sites, AgentHalo Core and AgentHalo Network. Ctrl+C stops everything.
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] && set -a && . ./.env && set +a
trap 'kill 0' EXIT
uv run uvicorn lab.sites.server:app --port 8080 &
uv run uvicorn core.main:app --port 8765 &
uv run uvicorn network.main:app --port 8790 &
echo "sites  http://mail.localhost:8080  http://bank.localhost:8080  http://forum.localhost:8080  http://egov.localhost:8080"
echo "core   http://localhost:8765/health · network http://localhost:8790/health"
wait
