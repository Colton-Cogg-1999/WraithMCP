# Beta.2 precision audit, 19 December 2026

See the [subsequent calibration and fresh sample](ROUND4.md) and the [beta.2 release review](CORE.md) for the final policy.

**Publication was held after this round.** The third review found 45 false alarms in 200 error reports. Even removing the 27 cases where the source explicitly includes a number and the target conveys it grammatically leaves 18 of 200. The 5% goal was missed. Tuning stopped at the three-round limit.

## Frozen draws and results

| Round | Build | Sample commit | Review commit | Errors | Eligible | Real | False | Unsure | Sample false share (Wilson 95%) | Eligible estimate (conservative 95%) |
|---|---|---|---|---:|---:|---:|---:|---:|---|---|
| 1 | 540b303 | 277c09f | 697b605 | 2465 | 2311 | 110 | 60 | 30 | 30% (24.07–36.68) | 26.96% (12.98–48.33) |
| 2 | 962eaf7 | f2fb990 | e43c713 | 2304 | 1997 | 116 | 52 | 32 | 26% (20.41–32.49) | 21.56% (10.92–42.51) |
| 3 | a47b2e2 | 0f48712 | b93ba96 | 2130 | 1675 | 139 | 45 | 16 | 22.5% (17.26–28.77) | 19.51% (8.00–39.70) |

Run `python3 eval/precision/measure.py` to verify the IDs and recompute the table. The [manifest](../bench/catalogs.json) gives the one-based repo numbers. Each pool used runCheck with gate broken, default scope and error severity from onIssue in the 11 failing checkouts. The other 19 roots were outside the sample, including any errors within incomplete scans. The final installed build returned 4 PASS, 11 FAIL and 15 INCONCLUSIVE. The catalog harness checks different conditions, including translation completeness on NetNewsWire.

[draw.py](draw.py) ranks by SHA-256 of a fixed round seed, diagnostic ID and index. The ID includes repo, locale, key, file, code and message. Each nonempty repo gets a seat, then proportional allocation capped at 40. We excluded 154 historical IDs and prior draws. Forem exhausted its two errors by round three. All 600 diagnostic IDs are distinct. A new diagnostic can still describe the same translation. Excluding every previously sampled repo/locale/key leaves 47/194 false alarms in round two and 39/191 in round three. These are successive measurements on changing pools, with no controlled estimate of the improvement.

[First](review1.csv), [second](review2.csv) and [third](review3.csv) reviews include pinned lines, stable IDs, diagnostic categories and reasons. Classification used grouped rules for repeated patterns, direct source/target comparisons and selected caller checks. Round one was corrected when Elk's caller established that both n and v are supplied. Later line references were refined for multiline and plural entries. The draws retain the original IDs and order. These judgments are a single audit without independent native-speaker or runtime verification for every row.

The metric counts false alarms among reported errors. Unsure rows stay in the denominator. Among decided rows the final fraction is 45/184 (24.46%). Counting all unsure rows as false gives 61/200 (30.5%). Wilson intervals are descriptive. For inference, measure.py weights by eligible repo size and combines exact hypergeometric bounds with Bonferroni correction across nonempty strata. These intervals account for sampling, excluding labeling uncertainty and generalization beyond these pools.

## Changes and regression results

Each change had a failing regression test before the fix. The first group handles omitted fixed counts, literal percentages, single-category plurals, other/others keys, Arabic Vue expansions and multiword event syntax. The next group covers mixed-app event fields, Vue count aliases and positional branches. Explicit matching source counts remain required. The final review still found legitimate fixed counts, invariant nouns, Vue branch selection, formatting directives and literal percentages flagged as broken.

273 unit and 126 audit tests passed. All 30 catalog expectations passed with 28 byte-exact edit probes and two unsupported controls. Framework probes passed 47/47 and 39/39 held out, plus React, Vue and Angular browser checks. Installed MCP checks on ord-frontend, luggage-checker and Next-js-Boilerplate passed before damage, blocked the bad edit and failed after deliberate manual corruption. These exercises do not establish that every repo passes out of the box.

## Published Polygo comparison

Pinned [corpus](https://github.com/Na5co/polygo/tree/f8726ab5184b49a01048a43a6337c56c442913b2/tests/corpus) and [published pairs](https://github.com/Na5co/polygo/tree/f8726ab5184b49a01048a43a6337c56c442913b2/bench/killtest) only. Run after the third round, without executing Polygo or calling a model.

```sh
node eval/precision/polygo.mjs dist/index.js /path/to/polygo polygo-results.json
python3 eval/precision/blind.py dist/index.js /path/to/polygo
```

- File checks flagged 32/32 Apple answer-key placeholder defects and seven other pairs among 43,300 outside the key. Those seven need review. IceCubes plural checks detected 35/44 gaps, missing nine nested substitutions.
- Pair validation flagged 928/1,052 mutations. 922 produced a placeholder mismatch specifically. Drops 445/445, retypes 264/264, duplicates 165/165, brace changes 54/178 (48 specific). Android 272/272, Apple 420/420, JSON 236/360. Pair validation tests detection given the syntax, excluding discovery.
- No structural flags in either arm of 60 A/B pairs. The published German votes favored context 18 times, plain 5, with 7 ties. Bulgarian gave 8, 13 and 9 respectively. Neither arm used Wraith. These votes cannot measure Wraith translation quality.

## Upstream candidates

[PR list](pr-candidates.csv) groups public examples by repo, locale and key. Target files matched default branch snapshots at audit time. There are 19 caller-checked items, 116 unrelated Hungarian seat messages, 291 items needing additional review and two Linkwarden rows already in [#1844](https://github.com/linkwarden/linkwarden/pull/1844). The Hungarian expansion goes beyond the sample and never enters its statistics. Recheck open PRs, translation contribution policies and current source before filing. No upstream actions were taken.
