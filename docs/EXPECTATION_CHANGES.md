# Beta.2 test expectation changes

| Test | Previous result | Required behavior | Policy reason | Commit |
|---|---|---|---|---|
| dev/audit2/tests/verdicts.test.ts V2 | Hardcoded text failed | Warn with the actual text. Both strict modes and extraction fail. | Page copy is advisory until extraction is required. | 9a89f2f |
| dev/audit2/tests/verdicts.test.ts V4 | An untranslated workspace app failed | Two missing keys warn. Strict check fails. | Unfinished target translations are advisory. | 9a89f2f |
| dev/audit2/tests/verdicts.test.ts V7 | A missing target file failed | Two missing keys warn. Strict check fails. | A missing target is unfinished work. | 9a89f2f |
| dev/audit/tests/frameworks-server.test.ts L55 | Error or failed check | missing_key warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| dev/audit/tests/frameworks-server.test.ts L69 | Error or failed check | fuzzy_translation warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| dev/audit/tests/memory-staleness.test.ts L202 | Error or failed check | glossary_inconsistency warns and strict mode fails. | Terminology review is advisory. | 040d382 |
| dev/audit/tests/scanner-react.test.ts L215 | Error or failed check | hardcoded_string warns and strict mode fails. | Page copy is advisory. | 040d382 |
| dev/audit3/tests/round3.test.ts L205 | Error or failed check | stale_source warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/blockers-round3.test.ts L145 | Error or failed check | stale_source warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/context.test.ts L92 | Error or failed check | char_limit_exceeded warns and strict mode fails. | Length constraints are advisory. | 040d382 |
| tests/doc-batch-install.test.ts L44 | Error or failed check | missing_document_translation warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/doc-batch-install.test.ts L59 | Error or failed check | missing_document_translation warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/doc-segment-identity.test.ts L188 | Error or failed check | stale_source warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/documents-expanded.test.ts L299 | Error or failed check | missing_document_translation warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/framework-field.test.ts L35 | Error or failed check | hardcoded_string warns and strict mode fails. | Page copy is advisory. | 040d382 |
| tests/frameworks-expanded.test.ts L71 | Error or failed check | hardcoded_string warns and strict mode fails. | Page copy is advisory. | 040d382 |
| tests/frameworks-expanded.test.ts L141 | Error or failed check | hardcoded_string warns and strict mode fails. | Page copy is advisory. | 040d382 |
| tests/frameworks-expanded.test.ts L205 | Error or failed check | hardcoded_string warns and strict mode fails. | Page copy is advisory. | 040d382 |
| tests/frontend-beta.test.ts L49 | Error or failed check | missing_key warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/layout-v1.test.ts L295 | Error or failed check | layout_budget_exceeded warns and strict mode fails. | Layout review is advisory. | 040d382 |
| tests/layout-v1.test.ts L322 | Error or failed check | layout_budget_exceeded warns and strict mode fails. | Layout review is advisory. | 040d382 |
| tests/manual-maintenance.test.ts L57 | Error or failed check | stale_source warns and strict mode fails. | Unfinished or stale target work is advisory. | 040d382 |
| tests/nextjs-e2e.test.ts L231 | Error or failed check | hardcoded_string warns and strict mode fails. | Page copy is advisory. | 040d382 |
| tests/verification-semantics.test.ts L55 | Error or failed check | locale_parse_error warns and strict mode fails. | Unreadable input stays INCONCLUSIVE by default. | 040d382 |
| tests/beta2.test.ts numeric omissions | Four strict catalog errors | Same four plus one hardcoded text error | Strict rules reject page copy. | 040d382 |

## Beta.5 plural policy

The requested Polygo default changed these checks in `tests/beta2.test.ts` in 8d3261b. No benchmark expectations changed.

| Case | Old default | New default | Strict | Reason |
|---|---|---|---|---|
| Ukrainian ICU one | Warning | FAIL | FAIL | One also covers 21. |
| Ukrainian i18next family | Two warnings | Two errors | FAIL | Both one and few need the count. |
| German other with lost names and braces | Two errors | Three errors | FAIL | Other needs the count. |
| French Forem one | Warning | No count finding | FAIL | Default permits implicit one in French. |

## Render loop development branch

The user requested advisory plural numbers and strict blocking in 2b9de80. In `tests/beta2.test.ts`, the Ukrainian ICU and i18next cases, German other case and ten-language repeating group now require warnings for count omissions in default checks and errors under strict rules. They previously required default errors. Ordinary missing names, required categories and rejected write assertions are unchanged. f792a62 adds the Welsh strict-mode regression. No catalog or framework benchmark expectations changed. Discovery tests remain on the parked branch with their implementation.
