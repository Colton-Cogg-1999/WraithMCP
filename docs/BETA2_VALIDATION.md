# Early beta.2 validation

**Historical results.** Publication was held after this run. See the [beta.2 release review](../eval/precision/CORE.md) for the final policy. The no-setup checks produced 4 passes, 11 failures and 15 incomplete results. The [follow-up audit](../eval/precision/README.md) exceeded the false-alarm ceiling. The figures and artifacts below describe the earlier build. The tests used Linux builds using Node 26.13.1.

## Benchmark history

The first checked-in manifest and test driver were [58cb131](https://github.com/Colton-Cogg-1999/WraithMCP/commit/58cb1319175a226e9e15f5d6116b58a38842ba75). All 30 SHAs, target locales, inventories and source expectations predate the fixes. The manifest is unchanged. The original runner enforced clean pinned checkouts, the two unsupported controls and the Ord placeholder failure. The Ord fix came next in 952f4f1.

- d209822 added the executable Heroic path and readback assertion in the same commit as its routing fix. Git alone cannot establish red-before-green for that change.
- bc8cfef added executable checks after related fixes. These cover explicit Chatwoot and FluffyChat selection, adapter detection, Rocket.Chat key 500 and its target path, preparation of existing keys, blocking an invalid parameter without writing, correct edit path, exact readback, unchanged surrounding bytes, source locale, Ord's 448 keys and automatic Heroic namespace discovery. The inventory comparison uses tracked Git paths to avoid following a NewPipe alias twice. An uncovered path must be listed with an incomplete result.
- 4bb2326 added two positive controls after discovery of the Linkwarden defects. The prior raw ledger already contains both. No production fix was required. No earlier benchmark expectation was removed or relaxed.
- The separate MCP pagination unit test now verifies the same 150 errors under strict mode and additionally asserts 150 unfinished warnings under the new default.

## Reading the evidence

The spreadsheet compares the first implementation of the new policy with the earlier build. The first run predates the zero-source safeguard. Open WebUI originally passed with zero source keys. The final result is INCONCLUSIVE. The editable benchmark uses the original programmatic severity policy and translation scope. Its root totals are not the CLI totals. Its 30 passing cases mean its assertions held, including safe refusals for unsupported projects.

The no-setup run used the installed library with the same gate and scope as the CLI. We also ran installed doctor in each pinned checkout and verified all outcomes matched. Times cover the unconfigured gate, excluding installation, server startup, checkout copying and benchmark edits. These were sparse working trees with the benchmark catalogs present. The edit benchmark checks the tracked inventories, runs independently in temporary directories and takes several minutes. It does not build all 30 applications.

## Findings

The 11 failing roots had 3,474 error diagnostics initially and 2,465 after the changes. Including diagnostics inside incomplete roots gives 4,025 and 2,733. These are diagnostics, not distinct product defects. One bad translation can trigger several. The spreadsheet links catalog keys to the pinned revisions. Wraith supplied the key owners and parsed values. A separate Python pass looked up the corresponding keys in the raw files, including XML, PO, Apple JSON, ARB and YAML. Source scanner failures are file-level diagnostics and may lack an exact line. Missing families have a file search instead of a nonexistent target line.

The historical sample selected 200 of 3,007 manual-review records without replacement using Python random.Random(20261219).sample in original CSV order. It includes at least 59 false positives. Of these, 29 compared a zero variant against the wrong source variant, 28 used exact selectors covering the everyday integers and two applied English rules to zh_TW. Thirteen others concerned unfinished work. Forty-six showed plural differences, 41 showed token differences and 41 still require contextual review. The sample is a lower bound for the old manual-review pool only.

This initial run did not establish a final false-alarm percentage. The earlier build had 465 diagnostics about zero, one or two variants in failing projects, 163 pipe-related diagnostics and 68 repetition warnings promoted by structural placeholder rules. In particular, Arabic can express two episodes with a dual noun. A matching token diff does not prove broken output. Caller and language review are incomplete. No claim of 95% precision is supported.

## Linkwarden

Both entries appeared in the beta.1 export. Spanish was selected for manual confirmation. The Ukrainian line was still marked Manual review. The recognizer reported the missing expected variable even though it did not name the space-containing replacement. The monthly branch supplies monthlyPrice. Spanish used annualPrice and Ukrainian used monthly Price. Both trigger the installed check. [PR 1844](https://github.com/linkwarden/linkwarden/pull/1844) already contains both repairs. No PR or comment was sent.

## Coverage

Doctor offered 47 selection lines across 15 incomplete roots. We ran forced discovery and source loading for each path. Forty-six returned source entries. The deliberately malformed Starlight test catalog did not. Selecting one tree does not provide whole-repo coverage. Generic React JSON selection is only a catalog reader for non-React code. Open WebUI and cobalt have no native SvelteKit adapter for their respective libraries.

- Gauzy has 18 Angular selections covering the 14 primary and 32 other files. The inventory also reports an ng-package manifest.
- Tandoor's additional PO has its own selection under cookbook/locale/tr. The two standard Django roots and Vue tree are also listed.
- Kavita lists 43 backend JSON files beyond the UI catalogs.
- Zulip lists 98 JSON files beside the PO files. Its regional English JSON catalog is en-GB.

## Installed application trials

Claude Code used an initial installed beta.2 tarball. Exact MCP requests replayed on the final installation produced byte-identical German output. For each app we called the installed MCP check, asked apply to write a missing parameter, verified the original bytes, injected the bad value directly, observed a failed check, and restored the original file. All three had zero writes on rejection and a placeholder_mismatch on direct corruption. The built examples demonstrate selected UI states. No live authentication or paid service was exercised.

- Next.js Boilerplate used npm install with legacy peer resolution because the upstream lockfile did not match. Registered de and the Clerk locale. Built with build:next. The hardcoded demo banner is still English.
- Ord used a disposable copy without the private type-only API package, plus the missing public date peer dependency. The public API URL pointed to loopback. The production build ran without a full type check. Claude revised existing German text. The OTP screen used an intercepted 204 response. No message was sent.
- Luggage Checker is a single screen. Added de, a units label with a real parameter, and a Svelte 5 snippet migration to fix a crash in the original filter component. Screenshots show initial and result states.

No tag, push, registry submission or publication was performed.
