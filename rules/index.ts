// Owner: C. Public API of the rules package, imported by the extension (A): `import { decide, extractLabels, matchLabels } from "../../rules"`.
//   labels = extractLabels(readPageResult, world)            after every read_page
//   matched = matchLabels(action.text, allLabelsOfTheTask, fieldKind)
//   decide({ task, action, matchedLabels: matched, gate1 }, world)   before every type / submit
export { decide } from "./decide";
export { extractLabels, type ExtractOptions } from "./extractLabels";
export { matchLabels, hashValue, canonical, preview, parseAmountMillimes, formatTnd, formatIban, isValidRib } from "./values";
export { sha256Hex } from "./sha256";
