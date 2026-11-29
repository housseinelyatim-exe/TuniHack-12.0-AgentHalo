#!/usr/bin/env bash
# Gate 1 detector data and weights. Run from anywhere.
#   gate1/get_data.sh                 weights -> models/gate1, InjecAgent + synthetic data -> gate1/data/
#   gate1/get_data.sh --weights-only  only the trained weights (enough to run the brain with the detector)
# SPML, C4 and Dolly are loaded by the notebook from the Hugging Face Hub.
set -euo pipefail
cd "$(dirname "$0")"
REPO=housseinelyatim-exe/TuniHack-12.0-AgentHalo
TAG=gate1-detector-v1
ASSET=gate1-model.tar

if [ ! -f ../models/gate1/config.json ]; then
  mkdir -p ../models
  tmp=$(mktemp -d)
  if command -v gh >/dev/null && gh release download "$TAG" --repo "$REPO" --pattern "$ASSET" --dir "$tmp" 2>/dev/null; then :
  else curl -fL --retry 3 -o "$tmp/$ASSET" "https://github.com/$REPO/releases/download/$TAG/$ASSET"
  fi
  tar -xf "$tmp/$ASSET" -C ../models && rm -rf "$tmp"
  echo "ok: weights in models/gate1"
fi
[ "${1:-}" = "--weights-only" ] && exit 0

mkdir -p data/raw/injecagent
for f in test_cases_dh_base.json test_cases_ds_base.json test_cases_dh_enhanced.json test_cases_ds_enhanced.json; do
  curl -sfL --max-time 120 -o "data/raw/injecagent/$f" "https://raw.githubusercontent.com/uiuc-kang-lab/InjecAgent/main/data/$f"
done
python3 gen_agent_attacks.py
echo "ok: data/raw/injecagent + data/agent_synthetic.jsonl. Next: run spml.ipynb top to bottom (writes data/cv/)."
