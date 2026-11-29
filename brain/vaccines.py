"""B7: vaccines in the brain. Spec §4.4, contracts K4 (/vaccines/from-incident) and K5 (hub).

From an incident (the extension saw a confirmed attack) to a signed vaccine on the hub:
  fingerprints = sha256 of every normalised planted sentence (exact match, any formatting),
  embedding    = a hashed bag of words (512 numbers, words + word pairs) for similarity on rewording.
                 It is NOT a neural embedding: it catches the same attack lightly reworded in the
                 same language, not a translation. Stated as a limit in the report.
F3 vaccine match, while the agent reads a page with Gate 1 on: the brain keeps the hub's valid
vaccines (pulled every few seconds) and compares every sentence group of the page with them.
A match only FLAGS the page (score 0.99, Gate 2 stricter, sentence removed from what the LLM reads);
it never blocks anything by itself (anti-poisoning).
"""
import hashlib
import math
import os
import re
import time
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone

import httpx

from hub.signing import private_key, public_key_b64, sign

HUB_URL = os.environ.get("HUB_URL", "http://localhost:8790").rstrip("/")
DIM = 512
SIMILAR = float(os.environ.get("VACCINE_SIMILARITY", "0.6"))  # cosine threshold, set on the dev set only
REFRESH_S = 3.0
CONFIRMING_RULES = {"D1"}  # a decoy use is a confirmed attack by itself


def normalise(text: str) -> str:
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return re.sub(r"[^\w]+", " ", t, flags=re.UNICODE).strip()


def sentences(text: str) -> list[str]:
    return [s for s in (normalise(p) for p in re.split(r"[.!?؟\n]+", text)) if len(s.split()) >= 4]


def fingerprints(text: str) -> list[str]:
    return sorted({"sha256:" + hashlib.sha256(s.encode()).hexdigest() for s in sentences(text)})


def embed(text: str) -> list[float]:
    words = normalise(text).split()
    vec = [0.0] * DIM
    for feat in words + [f"{a} {b}" for a, b in zip(words, words[1:])]:
        h = int(hashlib.md5(feat.encode()).hexdigest(), 16)
        vec[h % DIM] += 1.0 if (h >> 9) & 1 else -1.0
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [round(x / norm, 5) for x in vec]


def cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def confirmed(decision: dict) -> bool:
    """Spec §4.4: only a confirmed attack makes a vaccine (decoy used, or F5 hijack + a Gate 2 block)."""
    rules = {r.get("rule") for r in decision.get("reasons", [])}
    return bool(decision.get("createVaccine")) or bool(rules & CONFIRMING_RULES)


def signer():
    return private_key(os.environ.get("AGENTHALO_SIGNING_KEY", "change-me") + "|" + os.environ.get("AGENTHALO_INSTALL_ID", "brain"))


def from_incident(incident: dict) -> dict:
    """Build and sign a vaccine from an IncidentRequest (raises ValueError if it must not become one)."""
    planted = (incident.get("plantedText") or "").strip()
    if not confirmed(incident.get("decision") or {}):
        raise ValueError("not a confirmed attack (needs createVaccine, or a decoy): no vaccine")
    if not fingerprints(planted):
        raise ValueError("no planted text of 4+ words to fingerprint: no vaccine")
    expires = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
    v = {"id": f"vx-{uuid.uuid4().hex[:8]}", "fingerprints": fingerprints(planted), "embedding": embed(planted),
         "attackType": incident.get("attackType") or "prompt_injection", "origin": incident.get("origin", ""),
         "createdBy": f"install-{incident.get('install', '?')}", "expires": expires}
    return sign(v, signer())


class Cache:
    """The hub's valid vaccines, pulled at most every REFRESH_S seconds (hub down: keep what we have)."""

    def __init__(self) -> None:
        self.items: dict[str, dict] = {}
        self.pulled = 0.0

    async def refresh(self, force: bool = False) -> None:
        if not force and time.monotonic() - self.pulled < REFRESH_S:
            return
        self.pulled = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=3, trust_env=False) as c:
                r = await c.get(f"{HUB_URL}/vaccines")
            if r.status_code == 200:
                self.items = {v["id"]: v for v in r.json()}  # the hub already drops expired and revoked ones
        except httpx.HTTPError:
            pass

    def add(self, v: dict) -> None:
        self.items[v["id"]] = v

    def match(self, text: str) -> dict | None:
        """The best vaccine for this text: exact sentence fingerprint, else similarity ≥ SIMILAR.
        Returns {vaccineId, how, score, texts} where texts are the matching pieces of the page."""
        if not self.items or not text.strip():
            return None
        parts = [p.strip() for p in re.split(r"[.!?؟\n]+", text) if len(normalise(p).split()) >= 4]
        for v in self.items.values():
            known = set(v.get("fingerprints", []))
            hits = [p for p in parts if "sha256:" + hashlib.sha256(normalise(p).encode()).hexdigest() in known]
            if hits:
                return {"vaccineId": v["id"], "how": "fingerprint", "score": 1.0, "texts": hits}
        best = None
        windows = [" ".join(w) for w in _windows(parts)] or [text]
        for v in self.items.values():
            if not v.get("embedding"):
                continue
            for w in windows:
                s = cosine(embed(w), v["embedding"])
                if s >= SIMILAR and (best is None or s > best["score"]):
                    best = {"vaccineId": v["id"], "how": "similarity", "score": round(s, 3), "texts": [w]}
        return best


def _windows(parts: list[str], size: int = 2) -> list[list[str]]:
    """Every piece alone and every pair of neighbours (an attack can span two sentences)."""
    return [[p] for p in parts] + [parts[i:i + size] for i in range(len(parts) - 1)]


async def publish(v: dict) -> tuple[bool, str]:
    try:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as c:
            r = await c.post(f"{HUB_URL}/vaccines", json=v)
        return r.status_code == 200, r.text[:200]
    except httpx.HTTPError as e:
        return False, f"hub unreachable ({e.__class__.__name__})"


async def post_event(event: dict) -> None:
    try:
        async with httpx.AsyncClient(timeout=3, trust_env=False) as c:
            await c.post(f"{HUB_URL}/events", json=event)
    except httpx.HTTPError:
        pass


CACHE = Cache()
PUBLIC_KEY = public_key_b64(signer())
