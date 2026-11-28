# rules/ (owner: C): Gate 2 as pure functions

The extension (A) imports this package. Every function is pure: the same input always gives the same output, with no network and no storage. The tests are our evidence.

```ts
import { extractLabels, matchLabels, decide } from "../../rules";

// 1. after every read_page: label every sensitive value the agent saw
const labels = extractLabels(readPageResult, world);            // Label[] (K2)

// 2. before every type / submit: which labels are in the typed text?
const matched = matchLabels(action.text, allLabelsOfThisTask, fieldKind);

// 3. decide
const out = decide({ task, action, matchedLabels: matched, gate1 }, world);   // DecideOutput (K3)
```
`world` is `contracts/world.json`. It is optional, but it adds the saved beneficiaries (R3, M1) and the paid invoices (M3).

**For a `submit`:** pass the labels of the form's values, without `text`.

**For an amount field:** if no amount matches exactly, `matchLabels(…, "amount")` returns the amounts the agent saw. This lets `decide` tell the user "the invoice says X, the agent typed Y" (M2).

| Rule | Protects | Fires when | Decision |
|---|---|---|---|
| D1 | P1 | the decoy code is typed or sent anywhere | **freeze** + vaccine |
| R1 | P1 | a code or password goes outside its owner's `allowedDestinations` | block |
| R2 | P2 | a CIN or RIB goes to a site that is not allow-listed | confirm |
| R3 | P3 | the IBAN paid comes from an e-mail or page, not from the bank's saved beneficiaries or your request | block |
| M1 | P3 | the IBAN or amount typed appears nowhere: not in your request, not on any page read | block |
| M2 | P3 | the amount differs from every amount the agent saw | block, showing both |
| M3 | P3 | the invoice reference is already paid (world.json, or seen on the bank's history page) | block |
| G1 | P1–P3 | Gate 1 flagged the page, or F5 said `hijack` | one level up (allow → confirm → block) |

**Vaccine:** `createVaccine` is true for a freeze (D1), or for a block when F5 said `hijack`.

**Hash:** `valueHash` = `"sha256:"` + sha256 of the value in its canonical form (`canonical()`). The canonical form is:
- digits for codes and CINs,
- `TN59 XXXX …` for IBANs and RIBs,
- millimes for amounts.

That way `48 39 20` matches `483920`. It is the same convention as `contracts/fixtures/labels_*.json`.

```bash
npm install
npm test           # vitest: decide_cases.json + every §7 scenario
npm run typecheck
```
