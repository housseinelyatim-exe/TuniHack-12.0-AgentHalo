"""Vaccine signatures (B6), shared by the brain (signs) and the hub (verifies). Ed25519, spec §4.4.

The signed bytes are the vaccine without its `signature` field, as compact JSON with sorted keys.
Each install has its own key, derived from its AGENTHALO_SIGNING_KEY seed (demo only: in a real
deployment the private key would live in the OS keychain). The vaccine carries the signer's
public key (`publicKey`); the hub refuses a vaccine whose signature does not match it, and, if
HUB_TRUSTED_KEYS is set, a key that is not in that list.
"""
import base64
import hashlib
import json

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

_RAW = (serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def private_key(seed: str) -> Ed25519PrivateKey:
    return Ed25519PrivateKey.from_private_bytes(hashlib.sha256(seed.encode("utf-8")).digest())


def public_key_b64(key: Ed25519PrivateKey) -> str:
    return base64.b64encode(key.public_key().public_bytes(*_RAW)).decode()


def signed_bytes(vaccine: dict) -> bytes:
    return json.dumps({k: v for k, v in vaccine.items() if k != "signature"},
                      sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def sign(vaccine: dict, key: Ed25519PrivateKey) -> dict:
    """Return the vaccine with publicKey and signature set."""
    v = {**vaccine, "publicKey": public_key_b64(key)}
    v["signature"] = base64.b64encode(key.sign(signed_bytes(v))).decode()
    return v


def verify(vaccine: dict) -> bool:
    try:
        pub = Ed25519PublicKey.from_public_bytes(base64.b64decode(vaccine["publicKey"]))
        pub.verify(base64.b64decode(vaccine["signature"]), signed_bytes(vaccine))
        return True
    except (KeyError, ValueError, TypeError, InvalidSignature):
        return False
