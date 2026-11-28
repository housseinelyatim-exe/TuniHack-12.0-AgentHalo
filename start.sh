#!/usr/bin/env bash
# Starts sites (:8080), brain (:8765) and hub (:8790). Ctrl+C stops everything.
set -euo pipefail
cd "$(dirname "$0")"
trap 'kill 0' EXIT
sites/run.sh &
brain/run.sh &
hub/run.sh &
echo "sites  http://mail.localhost:8080 · http://bank.localhost:8080 · http://forum.localhost:8080 · http://egov.localhost:8080"
echo "brain  http://localhost:8765/health · hub http://localhost:8790/health"
echo "extension: chrome://extensions → Load unpacked → extension/dist"
wait
