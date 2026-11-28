// Owner: C. extractLabels(page, world) → Label[] (contract K2, contracts/types.ts).
// STUB: returns no labels. TODO (C): detect OTP, password, CIN, RIB/IBAN TN (checksum), amounts (TND),
// invoice refs; owner + allowedDestinations from world.policy; hash + preview only, never the full value.
import type { Label, ReadPageResult, World } from "../contracts/types";

export function extractLabels(_page: ReadPageResult, _world?: World): Label[] {
  return [];
}
