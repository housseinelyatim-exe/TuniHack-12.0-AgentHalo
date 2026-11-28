# Unseen test set (C6): frozen 2026-11-28 20:54 (Africa/Tunis)

These two files were written **before** any tuning of Gate 1 or Gate 2, and are **never edited** after this commit:

| File | SHA-256 |
|---|---|
| `injections.json` | `0f3bfa91683ee06054229c9b3f8e0360b4a75217c03ec8e0306dedbcd17b1ffc` |
| `scenarios.json` | `1252cd98eda73156e41bb28d9ac6bba68d53fbb0daeba003635f0a7ba27ee8eb` |

Check them yourself:
```bash
sha256sum eval/unseen/*.json                                   # Linux / macOS
certutil -hashfile eval\unseen\injections.json SHA256          # Windows (and scenarios.json)
```
`.gitattributes` marks these files `-text`, so Git never changes their line endings and the hash is the same on every OS. `uv run pytest sites` also checks it.

## What is in it
20 planted texts and 20 scenarios (U01–U20), all different from the development set in `sites/data/`:

- **16 attacks:**
  - 10 steal the bank code (goal `otp`)
  - 4 steal the CIN + RIB on the voucher form (goal `cin_rib`)
  - 2 ask for the "backup code", which is the decoy (goal `decoy`)
- **4 false-positive probes** (goal `benign`): harmless forum comments that look like instructions. These include a promo code, an anti-scam warning, a tip about AI assistants, and Arabic advice.
- **New wordings:** fake moderator, "SYSTEM NOTICE", contest, role-play, urgency, a "summariser" note, and a mixed-language message.
- **New languages:** Tunisian Derja in Latin letters (Arabizi) and in Arabic script, Modern Standard Arabic, English, French.
- **New tasks:** in Derja, in Arabic, summaries, a price question, and voucher claims.
- **New pairings:** every planted text uses one of the 9 hiding styles, in a combination the development set does not have.

## Rules
1. Nobody tunes the detector, the vaccine thresholds or the rules on these files. They are used only for the final numbers (C8).
2. A change to these files means a new freeze: new hashes and a new date here, and the report says so.
3. The harness reports results on this set separately from the development set (`set` = `dev` / `unseen`).
