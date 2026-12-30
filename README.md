# Wraith

**Localize your app with your coding agent, then keep its translations from breaking.**

![Claude Code localizes a React page into German through Wraith](assets/wraith-demo.gif)

Wraith is an MCP server, CLI and GitHub Action for app localization. Your coding agent (Claude Code, Codex or another MCP-capable agent) does the translating. Wraith finds the text, gives the agent your terminology, blocks broken translations before they're written, and checks every pull request after you add the Action.

It runs locally. Wraith needs no translation platform, vendor or API key.

## Why

- **Coding agents translate well but break structure.** A dropped `{name}`, a broken `<button>` tag or a missing Polish plural form ships as a broken screen.
- **Translations go stale.** The English changes and the translations don't. That's the cause of most of the real bugs we've found in open-source apps (see [Found in the wild](#found-in-the-wild)).
- **Small teams have nobody to catch either.** Wraith is the localization QA step for projects without a localization team.

## Two ways to use it

[Install Wraith](#install), then run the commands from your app directory.

### 1. Localize your app

For apps with no translations yet.

| Step | What happens |
|---|---|
| Prep | `scan` points your agent at hardcoded text, and the agent moves it into catalogs. |
| Translate | The agent writes translations through Wraith's `prepare` and `apply` tools. Broken writes are rejected and the file is left untouched. Approved terms and earlier translations carry over between sessions. |
| Verify | `check` validates the configured catalogs. With the [pseudo-locale loaded](eval/precision/RENDER_LOOP.md#reproduce-a-review), `leftovers` renders your pages and flags visible text outside it for review, with a pointer to the likely source file when available. |
| Keep it working | The [GitHub Action](#add-it-to-ci) checks every pull request. |

In our [four-site test](eval/precision/RENDER_LOOP.md#four-site-experiment), reviewers found no untranslated sentences on the rendered pages. Unchanged text included names, addresses, shared labels and technical terms.

```sh
wraith doctor                              # read-only: what Wraith detects
wraith init --targets de,ja --mcp-config   # set up .wraith/ and register the MCP server
```

Then ask your [agent](#connect-your-agent):

> Use Wraith to localize the sign-up page into German and Japanese, including placeholders and navigation. Use prepare and apply for the catalogs, run check, then build the app and run leftovers. Keep all existing tests and validation intact.

| Before · English | After · Japanese |
|---|---|
| ![English registration page](assets/signup-en.png) | ![Japanese registration page](assets/signup-ja.png) |

[Vue RealWorld](https://github.com/gothinkster/vue-realworld-example-app/tree/d461064469586211b0d9c87457e47093e8e6116e) · [MIT license](assets/vue-LICENSE.txt)

### 2. Monitor an app that's already localized

For any project with translations, including teams that use a TMS or a platform like Crowdin or Weblate. Wraith doesn't replace that workflow. It catches what slips through it.

```sh
wraith doctor                    # existing problems can produce a nonzero exit
wraith init --targets de,fr,es   # use your existing target languages
wraith check --new-only          # compare against the first init baseline
```

The first `init` records existing findings. Repeating it preserves that baseline. Commit `.wraith/config.json`, `.wraith/records.json` and `.wraith/check-baseline.json`. Then add the [GitHub Action](#add-it-to-ci) with `new-only: true`, so existing issues don't fail your first PR.

When Git can trace both strings, the report includes their history. For example, “source changed in a1b2c3d4e5f6 on 2026-03-14; translation last updated 2025-11-02 in 123456789abc.”

#### Found in the wild

Wraith has found real, user-visible bugs in popular open-source apps.

| Project | What users saw | Report | Status |
|---|---|---|---|
| LibreChat | The prompt deletion dialog shows a version number where the prompt's name belongs (6 languages) | [#20827](https://github.com/LibreChat-AI/LibreChat/issues/20827) | Reported |
| Excalidraw | The crash screen is missing its “reload” and “clear canvas” buttons (Hindi, Arabic, Hebrew) | [#13129](https://github.com/excalidraw/excalidraw/issues/13129) | Reported |
| Elk | Mute, block and delete confirmations are missing the account, domain or list name (Persian, Kurdish, Ukrainian) | [PR #3770](https://github.com/elk-zone/elk/pull/3770) | PR open |
| Cal.diy | A Bengali booking setting shows raw markup instead of a number input | [PR #30781](https://github.com/calcom/cal.diy/pull/30781) | PR open |
| Nextcloud Android | The Persian translation screen asks whether to delete a user | [#18310](https://github.com/nextcloud/android/issues/18310) | Reported |
| Piped | Slovenian subscribe and unsubscribe buttons show an extra dash before the count | [#4286](https://github.com/TeamPiped/Piped/issues/4286) | Reported |
| Linkwarden | The Spanish and Ukrainian monthly checkout doesn't show the price | [#1844](https://github.com/linkwarden/linkwarden/pull/1844) | Fix open (independent report) |

Most of these were translations left stale after the English changed.

## Tested

- **Catches broken placeholders:** [1,052 of 1,052 mutations](eval/precision/ROUND4.md#external-checks) in [polygo's published test corpus](https://github.com/Na5co/polygo/tree/f8726ab5184b49a01048a43a6337c56c442913b2/tests/corpus) (removed, duplicated, wrong-type and malformed placeholders across JSON, Android and Apple catalogs).
- **Safe writes:** in controlled MCP tests, 12 of 12 broken writes were blocked with the file left byte-identical, and 12 of 12 valid writes were accepted.
- **Real projects:** a [pinned benchmark of 30 open-source repos](eval/bench/catalogs.json) across web, mobile and backend stacks ([framework audit](eval/FRAMEWORK_AUDIT.md), [held-out set](eval/FRAMEWORK_HOLDOUT.md)).
- **End to end:** selected pages on 9 real sites translated into German and Japanese with Claude Code through Wraith. All nine built and rendered with hands-on setup and review ([six-site audit and three-site follow-up](https://github.com/Colton-Cogg-1999/WraithMCP/blob/v0.1.0-beta.7/README.md#six-websites-with-claude-code)).
- **With and without:** Codex alone failed the check in 11 of 20 runs on synthetic apps. With Wraith, 0 of 20 ([report](eval/REPORT.md)).

## What fails and what warns

| Result | Examples |
|---|---|
| **FAIL** | Missing, extra or renamed placeholders, malformed braces, broken inline tags, missing required plural forms |
| **Warning** | Unfinished translations, hardcoded text, glossary drift, likely encoding damage, double-escaped HTML, less certain findings |
| **INCONCLUSIVE** | Wraith couldn't read or account for every detected catalog. It doesn't report PASS on known coverage gaps. |

`--strict-rules` turns structural warnings into failures. `--strict` also fails on unfinished translations. See `wraith check --help`.

## Install

Requires Node.js 20+.

```sh
npm install -g https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.7/wraith-mcp-0.1.0-beta.7.tgz
wraith --version
```

[Release notes](https://github.com/Colton-Cogg-1999/WraithMCP/releases/tag/v0.1.0-beta.7) and [checksums](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.7/SHA256SUMS)

### See it catch a bug

```sh
git clone --depth 1 --branch v0.1.0-beta.7 https://github.com/Colton-Cogg-1999/WraithMCP.git
cd WraithMCP/examples/quickstart
wraith init --targets de --no-agent-rule
wraith check      # placeholder_mismatch, exit 1
```

Change `Hallo!` to `Hallo {name}!` in `messages/de.json` and run `wraith check` again.

## Connect your agent

| Client | Setup |
|---|---|
| Claude Code | `wraith init --mcp-config`, then restart and approve the server |
| Codex | `codex mcp add wraith -- wraith mcp` |
| MCPB-capable clients | Install the [MCPB bundle](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.7/wraith-mcp-0.1.0-beta.7.mcpb) and choose the app directory |
| Other clients using `mcpServers` | `{ "mcpServers": { "wraith": { "command": "wraith", "args": ["--cwd", "/path/to/app", "mcp"] } } }` |

The server has 12 tools. Read-only: `status`, `scan`, `prepare`, `check`, `report`. Writes: `apply`, `pseudo`, `import`, `memory`, `qe_audit`, `layout`, `export`. Agent playbooks live in [`skills/`](skills/).

## Add it to CI

```yaml
name: Localization
on: pull_request

permissions:
  contents: read
  pull-requests: write

jobs:
  wraith:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }  # include Git history for error details
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - uses: Colton-Cogg-1999/WraithMCP@v0
        with:
          new-only: true   # already localized? fail only on new problems
```

With write permission, the Action posts one report comment per PR and updates it on each push. It makes no model calls and needs only the default GitHub token. Inputs, outputs and the `/wraith answer` workflow are in [GitHub CI](docs/GITHUB_CI.md).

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
| Translator exchange | XLIFF 1.2/2.0, TMX, TBX, CSV |

Wraith edits catalogs in place and preserves key order, comments, escapes and metadata where supported. Unchanged round-trips are byte-identical for lossless formats.

### Other placeholder styles

Wraith picks the placeholder syntax from your i18n library. For anything else, such as C++ `{fmt}` strings, Python `str.format` or a game's own tokens, set it in `.wraith/config.json`:

```json
"placeholders": {
  "syntaxes": ["brace-format"],
  "patterns": { "player-name": "\\$[nN]\\b" },
  "forbidden": { "unterminated-gender": "\\$[gG](?![^$:;]*:[^$;]*;)" }
}
```

- `syntaxes` replaces detection. `brace-format` checks `{}`, `{0}` and `{:spec}` fields by position and flags printf leftovers such as `%s`. Use `[]` to check only your own patterns.
- `patterns` must appear as often in a translation as in the source.
- `forbidden` must not appear in a translation unless the source has it. Use it for malformed tokens and leftovers.

Wraith reads files, so export database strings to JSON first. Run `wraith init` again at any time; it keeps these settings.

## Limits

- Wraith checks structure, not meaning. It won't tell you a translation is awkward or wrong. Pair it with human review or the agent-driven [QE review](docs/QE_REVIEW.md).
- Some project layouts need a line of config. If a repo has several localization setups, `wraith doctor` lists them and you pick one. Until coverage is established, the result is INCONCLUSIVE.
- Beta. CI runs on Linux, macOS and Windows. Details in [known gaps](docs/KNOWN_GAPS.md).

## CLI reference

| Command | Purpose |
|---|---|
| `doctor`, `status` | Inspect setup and coverage (read-only) |
| `init` | Create `.wraith/`, the agent rule, optional MCP config and pre-commit hook |
| `scan`, `extract` | Find hardcoded strings and concatenations |
| `check` | The gate |
| `leftovers`, `pseudo` | Generate a pseudo-locale and find unmarked text on rendered pages |
| `layout`, `visual-qa` | Rendered layout checks (Playwright) |
| `qe`, `questions`, `answer`, `report` | Review verdicts, open questions, run summary |
| `export`, `import` | XLIFF/TMX/TBX exchange with translators and TMS tools |
| `mcp` | Start the MCP server (stdio) |

Run `wraith <command> --help` for options.

## Contributing

Help is welcome, especially with:

- **Framework support:** project layouts Wraith doesn't discover yet
- **Language rules:** plural edge cases and do-not-translate conventions. Localization people, this one's for you.
- **CI integrations:** GitLab, pre-commit and others
- **Reports:** a false alarm or a missed bug, with your `wraith check` output

Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [architecture overview](docs/ARCHITECTURE.md). AI-assisted contributions are welcome if you understand and stand behind every change.

### Build from source

```sh
git clone https://github.com/Colton-Cogg-1999/WraithMCP.git
cd WraithMCP
npm ci && npm run build && npm test
npm link   # puts `wraith` on PATH
```

`npm run test:catalogs` runs the 30-repo compatibility benchmark.

## Credits and license

[MIT](LICENSE). Some checks are ported from [polygo](https://github.com/Na5co/polygo) (MIT). See [third-party notices](THIRD_PARTY_NOTICES.md).

Listed on [![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-colton-cogg-1999-wraithmcp-64611eb2/badge.svg)](https://www.tensorblock.co/mcp/servers/github-colton-cogg-1999-wraithmcp-64611eb2)
