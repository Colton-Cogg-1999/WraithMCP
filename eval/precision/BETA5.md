# Count policy replay

The beta.5 development branch permits an implicit number in zero, one and two, except for ru, uk, be, hr, sr, bs, sh, lt, lv and prg. A repeated category can represent many different numbers. Removing a person's name remains an error. Strict checks retain the prior CLDR selector and format-specific checks. These checks do not emulate every application's runtime plural backend.

## Paired results

We ran the installed beta.4 build and the new build against the 11 pinned projects represented in the 800 original classifications. We matched emitted errors by the existing draw identity (project, locale, key, file, code and message), without relabeling or taking a new sample. This measures the fraction of matched errors previously labeled false alarms. It cannot estimate new errors outside the reviewed set. The conservative column counts all uncertain findings as false.

| Check | Matched errors | Real | False | Unsure | False share | Conservative |
|---|---:|---:|---:|---:|---:|---:|
| beta.4 default | 508 | 422 | 10 | 76 | 1.97% | 16.93% |
| beta.5 default | 522 | 429 | 14 | 79 | 2.68% | 17.82% |
| Default additions only | 14 | 7 | 4 | 3 | 28.57% | 50.00% |
| beta.4 translations only | 509 | 422 | 11 | 76 | 2.16% | 17.09% |
| beta.5 translations only | 546 | 429 | 38 | 79 | 6.96% | 21.43% |

The [earlier historical table](CORE.md) applied an allowlist directly to 800 rows. Its 517 errors differ from the 508 exact matches on the running beta.4 default check. The historical labels are frozen even where additional callers warrant review.

Two new default false alarms each came from Elk and diaspora. The translations-only check cannot read the Vue source to identify formatted aliases. Its 37 additions included 25 Elk findings previously labeled false. Before releasing, review the Vue alias handling and the Rails cases. The new rule alone exceeds the previous 5% target.

## Scanner holdouts

Run `npm run build && node eval/bench/discovery.mjs` with Python 3 and Git. Counts refer to strings reported by the scanner, which can include duplicates and false positives.

| Input | beta.4 | beta.5 |
|---|---:|---:|
| Original Vue dashboard | 182 | 216 |
| Original SvelteKit blog | 94 | 100 |
| New TailAdmin Vue dashboard | 563 | 563 |
| New mvasigh SvelteKit blog | 13 | 13 |

Only the first two sites showed gains. These measurements do not establish an improvement in visible-text coverage on new sites.
