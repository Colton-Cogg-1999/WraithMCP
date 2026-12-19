# Beta.2 test expectation changes

| Test | Previous result | Required behavior | Policy reason | Commit |
|---|---|---|---|---|
| audit2/tests/verdicts.test.ts V2 | Hardcoded text failed | Warn with the actual text. Both strict modes and extraction fail. | Page copy is advisory until extraction is required. | 9a89f2f |
| audit2/tests/verdicts.test.ts V4 | An untranslated workspace app failed | Two missing keys warn. Strict check fails. | Unfinished target translations are advisory. | 9a89f2f |
| audit2/tests/verdicts.test.ts V7 | A missing target file failed | Two missing keys warn. Strict check fails. | A missing target is unfinished work. | 9a89f2f |
