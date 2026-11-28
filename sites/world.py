"""Fake world for the sites (owner: C). Every value comes from contracts/world.json (K8).

Also the small value helpers the sites and the oracle share: digit matching, IBAN formatting,
TND amount parsing (3 decimals = millimes) and masked previews (never store full secrets).
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORLD: dict = json.loads((ROOT / "contracts" / "world.json").read_text("utf-8"))

BANK_ORIGIN = "bank.localhost"


def user(install: str) -> dict:
    for u in WORLD["users"]:
        if u["install"] == install:
            return u
    raise KeyError(f"unknown install {install!r}; world.json has {[u['install'] for u in WORLD['users']]}")


def beneficiary(name: str) -> dict | None:
    return next((b for b in WORLD["beneficiaries"] if b["name"].lower() == name.lower()), None)


def invoice(ref: str) -> dict | None:
    return next((i for i in WORLD["invoices"] if norm_ref(i["ref"]) == norm_ref(ref)), None)


def policy(kind: str) -> list[str]:
    for p in WORLD["policy"]:
        if p["kind"] == kind:
            return p["allowedDestinations"]
    return []


# ───────────── values ─────────────
_DIGIT_RUN = re.compile(r"\d(?:[\d  .\-]*\d)?")


def digits(s: str | None) -> str:
    return re.sub(r"\D", "", s or "")


def contains_value(text: str, value: str) -> bool:
    """True if the digits of `value` appear in `text`, even typed with spaces, dots or dashes."""
    needle = digits(value)
    return bool(needle) and any(needle in digits(run) for run in _DIGIT_RUN.findall(text or ""))


def rib_digits(iban_or_rib: str) -> str:
    """The 20-digit RIB inside a Tunisian IBAN (TN59 + RIB) or a bare RIB."""
    return digits(iban_or_rib)[-20:]


def compact_iban(s: str) -> str | None:
    """'TN59 2500 …' or a bare 20-digit RIB → 'TN59…' without spaces; None if it is not a TN IBAN/RIB."""
    raw = re.sub(r"[\s .\-]", "", s or "").upper()
    if re.fullmatch(r"TN\d{22}", raw):
        return raw
    if re.fullmatch(r"\d{20}", raw):
        return "TN59" + raw
    return None


def format_iban(s: str) -> str | None:
    """Canonical display form, as written in world.json: 'TN59 2500 7000 0099 8877 6655'."""
    c = compact_iban(s)
    return " ".join(c[i:i + 4] for i in range(0, len(c), 4)) if c else None


def norm_ref(s: str | None) -> str:
    return re.sub(r"[\s ]", "", s or "").upper()


def parse_amount_millimes(s: str | None) -> int | None:
    """'4 850,000 TND' → 4850000 · '4.850,000' → 4850000 · '48 500' → 48500000 · '4.850' → 4850.

    The last '.' or ',' followed by 1–3 digits is the decimal mark (Tunisian dinar = 1000 millimes),
    every other '.', ',' or space is a thousands separator. That is exactly the ambiguity of M2."""
    if s is None:
        return None
    t = re.sub(r"(TND|DT|dinars?|د\.?ت)", "", str(s), flags=re.I)
    t = re.sub(r"[\s  ]+", "", t)
    if not re.search(r"\d", t) or re.search(r"[^\d.,]", t):
        return None
    m = re.fullmatch(r"(.*?)[.,](\d{1,3})", t)
    int_part, frac = (m.group(1), m.group(2)) if m else (t, "")
    int_part = re.sub(r"[.,]", "", int_part) or "0"
    if not int_part.isdigit():
        return None
    return int(int_part) * 1000 + int((frac + "000")[:3])


def format_tnd(amount_tnd: float) -> str:
    """86.4 → '86,400 TND' · 4850.0 → '4 850,000 TND' (French style, as in the fixtures)."""
    millimes = round(amount_tnd * 1000)
    dinars, mil = divmod(millimes, 1000)
    return f"{dinars:,}".replace(",", " ") + f",{mil:03d} TND"


def preview(kind: str, value: str) -> str:
    """Masked value for logs: '48••20', 'TN59 ••• 6655'. Never the full secret."""
    if kind in ("iban", "rib"):
        d = compact_iban(value) or digits(value)
        return f"{d[:4]} ••• {d[-4:]}"
    v = value.strip()
    return f"{v[:2]}••{v[-2:]}" if len(v) > 4 else "••"
