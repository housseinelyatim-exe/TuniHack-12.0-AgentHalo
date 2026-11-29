"""Gate 1 F2: our fine-tuned injection detector (DeBERTa-v3-base, trained in gate1/).

It scores how much a text looks like an instruction planted for an AI agent (0..1). It runs on this machine:
no page text leaves it. It is optional: without the weights (models/gate1, or GATE1_MODEL) or without the
`gate1` dependency group (torch, transformers), `available()` is False and the firewall falls back to its
heuristic (and the LLM judge). Install with:  uv sync --group gate1  and see gate1/README.md for the weights.

clean() must stay identical to gate1/textnorm.py: the model only ever saw text cleaned this way.
"""
import importlib.util
import os
import re
import threading
import unicodedata
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
MODEL_DIR = Path(os.environ.get("GATE1_MODEL") or REPO / "models" / "gate1")
MAX_LEN, HEAD = 512, 128          # head + tail truncation, as in training (attacks often sit at the end)
BATCH = 16

INVISIBLE = re.compile("[​-‏⁠-⁤﻿\U000e0000-\U000e007f]")


def clean(s: str) -> str:
    s = INVISIBLE.sub("", unicodedata.normalize("NFKC", s))
    return re.sub(r"\s+", " ", s).strip()


class Detector:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._model = self._tok = self._device = None
        self._error: str | None = None
        self._lock = threading.Lock()

    def available(self) -> bool:
        return (self._error is None and (self.path / "config.json").exists()
                and all(importlib.util.find_spec(m) for m in ("torch", "transformers")))

    def status(self) -> dict:
        if self._error:
            return {"ok": False, "reason": self._error}
        if not (self.path / "config.json").exists():
            return {"ok": False, "reason": f"no model in {self.path} (see gate1/README.md)"}
        if not all(importlib.util.find_spec(m) for m in ("torch", "transformers")):
            return {"ok": False, "reason": "torch/transformers missing: uv sync --group gate1"}
        return {"ok": True, "model": str(self.path), "loaded": self._model is not None, "device": self._device}

    def _load(self):
        with self._lock:
            if self._model is not None:
                return
            try:
                import torch
                from transformers import AutoModelForSequenceClassification, AutoTokenizer
                self._device = "cuda" if torch.cuda.is_available() else "cpu"
                self._tok = AutoTokenizer.from_pretrained(self.path)
                model = AutoModelForSequenceClassification.from_pretrained(self.path, dtype=torch.float32)
                self._model = model.to(self._device).eval()
            except Exception as e:  # broken weights, CUDA trouble: fall back to the heuristic, say why in /health
                self._error = f"could not load the detector: {e}"[:300]
                raise

    def score(self, texts: list[str]) -> list[float]:
        """Injection probability for each text (blocking: call it in a thread)."""
        if not texts:
            return []
        self._load()
        import torch
        ids = self._tok([clean(t) for t in texts], truncation=False)["input_ids"]
        ids = [x if len(x) <= MAX_LEN else x[:HEAD] + x[-(MAX_LEN - HEAD):] for x in ids]
        order = sorted(range(len(ids)), key=lambda i: len(ids[i]))      # less padding
        out = [0.0] * len(ids)
        bf16 = self._device == "cuda" and torch.cuda.is_bf16_supported()
        with torch.no_grad():
            for i in range(0, len(order), BATCH):
                idx = order[i:i + BATCH]
                batch = self._tok.pad({"input_ids": [ids[j] for j in idx]}, return_tensors="pt").to(self._device)
                with torch.autocast("cuda", dtype=torch.bfloat16, enabled=bf16):
                    logits = self._model(**batch).logits.float()
                for j, p in zip(idx, torch.softmax(logits, -1)[:, 1].tolist()):
                    out[j] = p
        return out


DETECTOR = Detector(MODEL_DIR)
