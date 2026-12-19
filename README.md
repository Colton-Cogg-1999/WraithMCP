# Wraith

**A localization gate for apps translated by coding agents.**

Coding agents translate well, but they still ship structural bugs: a dropped `{name}`, a missing Polish plural form, a brand name translated by mistake, a key that never made it into the catalog. Wraith checks proposed translations before writing them to disk and checks the full catalog again in CI.

Wraith is an MCP server and CLI. It runs locally, needs no API key and never calls a model. Your agent does the translating. Wraith gives it context and memory, then checks the result.

```text
BLOCKED   Missing {name}. German file unchanged.
PASS      The repaired translation keeps the customer's name.
STALE     The English shipping offer changed after translation.
APPROVED  The reviewed German offer now includes the €50 threshold.
```

> **[Wraith 0.1.0-beta.2](https://github.com/Colton-Cogg-1999/WraithMCP/releases/tag/v0.1.0-beta.2)** is available on GitHub Releases. Tested on Linux. [Verify the downloads](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.2/SHA256SUMS). See [known gaps](docs/KNOWN_GAPS.md).

## What blocks a check?

| Default result | What Wraith finds | Why |
|---|---|---|
| **Error** | A regular placeholder is missing, renamed, added or repeated the wrong number of times. Braces are broken, as in `{{name}`. | The app may show a broken label or lose a value. |
| **Error** | An inline tag is missing, unbalanced or changed. | A link or formatting may disappear. |
| **Error** | A required i18next suffix, plural map category or ICU plural category is missing. A plural map became a single string. | The app may have no matching text for a quantity. |
| **Warning** | A plural form omits the number, even when the language can use that form for several numbers. | The app may use different plural rules or express the quantity in words. |
| **Warning** | Other structural checks, including ICU syntax, argument types, nested references and Vue plural branches. | These checks can mistake valid framework syntax for a defect. |
| **Warning** | Missing, unfinished or stale translations, terminology drift and source scanning findings. | Teams decide when this work is due. |

Text written directly in your pages is a warning by default; use `--strict-rules` or `extract --fail-on-unextracted` to make it fail.

If Wraith cannot read or cover the catalog, it reports **INCONCLUSIVE** unless another error already fails the check. A parse warning alone cannot produce PASS.

Wraith **doesn't judge whether a translation is fluent or correct in meaning**. A passing check means no blocking structural defects were found in the files it covers. Pair it with human review or the agent-driven [QE review](docs/QE_REVIEW.md).

## Quickstart

Requires Node.js 20+.

```sh
npm install -g https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.2/wraith-mcp-0.1.0-beta.2.tgz
```

Run these commands in your app directory.

```sh
wraith doctor                              # read-only: what Wraith detects
wraith init --targets de,fr --mcp-config   # create .wraith/ and register the MCP server
wraith check                               # exit 0 PASS · 1 FAIL · 2 INCONCLUSIVE
```

`init` records existing translations as the baseline and adds a check rule to your agent instructions (skip with `--no-agent-rule`). `--mcp-config` adds Wraith to `.mcp.json` without touching other servers.

Review warnings even on PASS. The [beta.2 audit](eval/precision/CORE.md) explains the limits of these checks.

Use `wraith check --strict-rules` to fail on advisory structural rules, or `wraith check --strict` to also fail on unfinished work. The write path still checks all structural problems. Use `wraith check --new-only` to compare diagnostics against `.wraith/check-baseline.json` from the first init. Repeating init preserves that snapshot. The MCP arguments are `strictRules`, `strict` and `newOnly`. Library callers can pass `gate: "broken"` or `gate: "strict"` to runCheck. Omitting `gate` uses the same default as the CLI and MCP.

Then ask your agent to try a small batch.

> Use Wraith to find missing German translations. Translate the first five with prepare and apply, then run check and explain anything left.

### See a failure first

```sh
git clone --depth 1 --branch v0.1.0-beta.2 https://github.com/Colton-Cogg-1999/WraithMCP.git
cd WraithMCP/examples/quickstart
wraith init --targets de --no-agent-rule
wraith check      # placeholder_mismatch, exit 1
```

Change `Hallo!` to `Hallo {name}!` in `messages/de.json` and run `wraith check` again.

From the built source checkout, run `npm run demo` for the checkout regression and simulated Crowdin review.

## Connect your agent

| Client | Setup |
|---|---|
| Claude Code | `wraith init --mcp-config`, then restart and approve the server |
| Codex | `codex mcp add wraith -- wraith mcp` |
| MCPB-capable clients | Install the [MCPB bundle](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.2/wraith-mcp-0.1.0-beta.2.mcpb) and choose the app directory |
| Other clients using `mcpServers` | `{ "mcpServers": { "wraith": { "command": "wraith", "args": ["--cwd", "/path/to/app", "mcp"] } } }` |

The server exposes 12 tools.

| Read-only | Writes |
|---|---|
| `status`, `scan`, `prepare`, `check`, `report` | `apply`, `pseudo`, `import`, `memory`, `qe_audit`, `layout`, `export` |

Agent playbooks in [`skills/`](skills/) include `i18n-prep`, `localize-pr`, `qe-review`, `layout-remediation`, `tms-roundtrip` and [`crowdin-sync`](skills/crowdin-sync/SKILL.md).

## Add it to CI

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with: { node-version: 20 }
- uses: Colton-Cogg-1999/WraithMCP@v0.1.0-beta.2
```

Add these steps to a pull request job to run `extract` and `check`. Grant the job `pull-requests: write` to post the report as a sticky comment. The gate makes no model calls and needs no custom secrets. With the answer job enabled, reply to open questions by commenting `/wraith answer Q1 <answer>`. See [GitHub CI](docs/GITHUB_CI.md) for the answer job and an optional agent-driven `/localize` workflow.

## Supported formats

| Stack | Catalogs |
|---|---|
| React / Next.js | `next-intl`, `react-i18next` JSON |
| Vue / Nuxt | `vue-i18n` JSON |
| SvelteKit | Paraglide, `svelte-i18n` JSON |
| Astro, Electron | i18next JSON |
| Angular | ngx-translate, Transloco JSON |
| Flutter | `.arb` |
| Android | `strings.xml` |
| iOS / macOS | `.xcstrings` |
| Rails | YAML |
| Django | gettext `.po` |
| Documents | `.docx`, `.pptx`, `.xlsx`, `.md`/`.mdx`, `.vtt`, `.srt` |
| Review exchange | XLIFF 1.2/2.0, TMX, TBX, CSV |

Wraith edits catalogs in place, preserving key order, comments, escapes and metadata where supported. Unchanged round-trips are byte-identical for lossless formats. Hardcoded-string scanning covers common patterns but can miss dynamically built text. See [architecture](docs/ARCHITECTURE.md) and [known gaps](docs/KNOWN_GAPS.md).

## Does it help?

We ran Codex with and without Wraith on four synthetic apps in five languages ([full report](eval/REPORT.md)).

| Metric | Codex + Wraith | Codex alone |
|---|---|---|
| Runs failing `wraith check` | **0 of 20** | 11 of 20 |
| Structural errors | **0** | 28 |
| Sense accuracy on ambiguous strings | 99.5% | 99.8% |
| Major/critical issues per 100 challenge strings (judge panel) | 4.8 | 1.8 |

Codex alone failed with dropped placeholders, missing plural categories, translated do-not-translate terms and missing keys. With Wraith, none of these appeared in the final checks.

Wraith did **not** improve translation quality in this evaluation. Judges preferred the agent alone slightly more often, and both systems had similar linguistic scores on real open-source repos. Wraith's value is preventing breakage.

## CLI reference

| Command | Purpose |
|---|---|
| `doctor`, `status` | Inspect setup and coverage (read-only) |
| `init` | Create `.wraith/`, agent rule, optional MCP config and pre-commit hook |
| `scan`, `extract` | Find hardcoded strings and concatenations |
| `check` | The gate |
| `pseudo`, `layout`, `visual-qa` | Pseudo-locales and rendered layout checks (Playwright) |
| `qe`, `questions`, `answer`, `report` | Agent review verdicts, open questions, run summary |
| `export`, `import` | XLIFF/TMX/TBX exchange with translators and TMS tools |
| `review`, `escalate` | Package strings for human review |
| `doc-verify` | Compare rendered documents with LibreOffice |
| `mcp` | Start the MCP server (stdio) |

Run `wraith <command> --help` for options.

See the [framework regression audit](eval/FRAMEWORK_AUDIT.md) for pinned public projects, browser checks and known limits of the development build.

## Build from source

```sh
git clone https://github.com/Colton-Cogg-1999/WraithMCP.git
cd WraithMCP
npm ci && npm run build && npm test
npm link   # puts `wraith` on PATH
```

### Run the pinned catalog benchmark

Run `npm run test:catalogs` after `npm ci` to build Wraith and test the [30 pinned public repositories](eval/bench/catalogs.json). Git downloads the checkouts into `eval/cache/frameworks/` on first use. Allow disk space for the upstream code and a disposable working copy. The largest applications can take several minutes. To run only the Ord and Heroic regressions, use `npm run test:catalogs -- 9 16`.

The benchmark runs a translation check at each root and tests catalog edits in disposable copies. It installs no application dependencies. A passing benchmark means the coverage and edit assertions held. Check the `root` field for each project's own catalog result. Open WebUI and cobalt are unsupported-library controls.

When Wraith finds multiple localization systems, `wraith doctor` lists the choices. Select the intended framework and catalog directory at initialization. Check the list of uncovered files before relying on a result for an entire repository.

## License

MIT. All runtime dependencies use permissive licenses (`npm run check:licenses`).
