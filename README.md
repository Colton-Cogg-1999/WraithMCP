# Wraith

**Localize your website with your coding agent, from the command line.**

![One minute with Claude Code and Wraith, from English to German](https://raw.githubusercontent.com/Colton-Cogg-1999/WraithMCP/v0.1.0-beta.6/assets/wraith-demo.gif)

*Edited for time. This English-only React sample already has a six-key English catalog. The demo tests a broken write before Claude Code translates the page.*

Ask Claude Code or Codex to translate your site. Wraith finds text, remembers terminology and checks proposed translations before writing them into your project. Wraith runs locally as an MCP server and CLI. It needs no translation platform or API key. Your agent does the translating and may use an external model.

After [setup](#quickstart), try this prompt.

> Use Wraith to localize the sign-up page into German and Japanese. Include field placeholders and navigation. Show me hardcoded text first. Use prepare and apply for the catalogs, run check, then build and inspect both pages. Keep all existing tests and validation intact. Report anything still in English.

| Before · English | After · Japanese |
|---|---|
| ![English registration page](assets/signup-en.png) | ![Japanese registration page](assets/signup-ja.png) |

[Vue RealWorld](https://github.com/gothinkster/vue-realworld-example-app/tree/d461064469586211b0d9c87457e47093e8e6116e) registration page from our audit. [MIT license](assets/vue-LICENSE.txt).

> **[Wraith 0.1.0-beta.6](https://github.com/Colton-Cogg-1999/WraithMCP/releases/tag/v0.1.0-beta.6)** is available on GitHub Releases. Tested on Linux. [Verify the downloads](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.6/SHA256SUMS). See [known gaps](docs/KNOWN_GAPS.md).

## What Wraith blocks vs. warns about

| Default result | Examples |
|---|---|
| **FAIL** | Missing, extra or renamed placeholders, incorrect counts, malformed braces, broken inline tags and missing required i18next, plural map or ICU forms |
| **Warning** | Unfinished or stale translations, hardcoded text, glossary drift, omitted plural numbers, likely encoding damage, double-escaped HTML and less certain syntax findings |
| **INCONCLUSIVE** | Wraith cannot read or account for all catalogs and has no blocking error |

Text written directly in your pages is a warning by default; use `--strict-rules` or `extract --fail-on-unextracted` to make it fail.

If Wraith cannot read or cover the catalog, it reports **INCONCLUSIVE** unless another error already fails the check. A missing or empty explicitly configured catalog directory now gives exit 2. Beta.3 could return PASS with zero keys loaded in that case. Check the source key count before assuming a site is covered.

Wraith **doesn't judge whether a translation is fluent or correct in meaning**. A passing check means no blocking structural defects were found in the files it covers. Pair it with human review or the agent-driven [QE review](docs/QE_REVIEW.md).

## Quickstart

### Install

Requires Node.js 20+. Install beta.6 from GitHub Releases.

```sh
npm install -g https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.6/wraith-mcp-0.1.0-beta.6.tgz
```

Run `wraith --version` to confirm the installed version.

Listed on [![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-colton-cogg-1999-wraithmcp-64611eb2/badge.svg)](https://www.tensorblock.co/mcp/servers/github-colton-cogg-1999-wraithmcp-64611eb2)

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
git clone --depth 1 --branch v0.1.0-beta.6 https://github.com/Colton-Cogg-1999/WraithMCP.git
cd WraithMCP/examples/quickstart
wraith init --targets de --no-agent-rule
wraith check      # placeholder_mismatch, exit 1
```

Change `Hallo!` to `Hallo {name}!` in `messages/de.json` and run `wraith check` again.

From the built source checkout, run `npm run demo` for the checkout regression and simulated Crowdin review.

### Find text left on the page

Run `wraith pseudo --locale en-x-pseudo` in a test checkout and load that generated catalog in your app. With Playwright and Chromium installed, start your app and run the following command with your port, routes and language query parameter.

```sh
wraith leftovers --url http://localhost:3000 --routes /,/signup --locale-param lang
```

Review screenshots and source hints under `.wraith/leftovers/` and in the command output. Names and dates may be intentional. Include the test locale in the test checkout’s targets or remove test wiring before checking the deliverable. [Four-site results and limits](eval/precision/RENDER_LOOP.md).

## Connect your agent

| Client | Setup |
|---|---|
| Claude Code | `wraith init --mcp-config`, then restart and approve the server |
| Codex | `codex mcp add wraith -- wraith mcp` |
| MCPB-capable clients | Install the [MCPB bundle](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.6/wraith-mcp-0.1.0-beta.6.mcpb) and choose the app directory |
| Other clients using `mcpServers` | `{ "mcpServers": { "wraith": { "command": "wraith", "args": ["--cwd", "/path/to/app", "mcp"] } } }` |

The server exposes 12 tools.

| Read-only | Writes |
|---|---|
| `status`, `scan`, `prepare`, `check`, `report` | `apply`, `pseudo`, `import`, `memory`, `qe_audit`, `layout`, `export` |

Agent playbooks in [`skills/`](skills/) include `i18n-prep`, `localize-pr`, `qe-review`, `layout-remediation`, `tms-roundtrip` and [`crowdin-sync`](skills/crowdin-sync/SKILL.md).

## Add it to CI

Run `wraith init` once, commit the baseline and configuration in `.wraith/`, and add these steps to a pull request job with `contents: read` and `pull-requests: write`.

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with: { node-version: 20 }
- uses: Colton-Cogg-1999/WraithMCP@v0
  with:
    new-only: true  # omit to check existing issues too
```

[The Action](docs/GITHUB_CI.md) updates one PR comment when permitted, warns on hardcoded and unfinished text by default, and supports opt-in `new-only`, `strict-rules`, `strict` and `fail-on-unextracted`.

## Six websites with Claude Code

We used the published beta.2 server with German and Japanese on three pages per app. The first three started with English catalogs only. The others had no translation setup.

| App | Visible items found | Distinct writes across both languages | Check |
|---|---:|---:|---|
| Next.js Boilerplate | 62/63 | 150 | PASS |
| ord-frontend | 46/46 | 906 | PASS |
| next-intl playground | 39/40 | 60 | INCONCLUSIVE |
| React RealWorld | 24/24 | 42 | PASS |
| Vue RealWorld | 27/27 | 48 | PASS |
| SvelteKit RealWorld | 25/25 | 40 | PASS |

All six built after setup and manual intervention. We counted visible labels, paragraphs and field hints by hand, including repeated navigation. Writes also include off-screen keys. The three RealWorld apps share a design. We simulated backend data and blocked external browser requests. No native-speaker review was performed.

For sites without catalogs the agent added translation helpers first. We adjusted routing, restored a changed test and reversed an attempt to weaken build validation. Some English remained even on passing pages. The playground intentionally references a missing key and contains uncovered MDX. Check the rendered pages yourself. Beta.3 adds scanner coverage for the two missed examples and instructions to preserve the app's checks.

### A tougher first-use test

On three additional English-only sites, beta.3 found 165 of 233 visible items. Beta.4 found 188 of 233 (81%) when we rescanned the same pages after fixing misses. This is a regression check on nine pages, not an estimate for every website. The agent also read source files. Vue help text, menu options and Svelte configuration values still need manual review.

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
