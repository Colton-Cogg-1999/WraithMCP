# Wraith MCP

**Catch broken translations before they reach users.** Wraith is an open-source MCP server and CLI for localizing apps with a coding agent.

Your agent translates. Wraith finds text in the code, shows the agent where each string appears, remembers terminology, and checks the result. It runs locally without calling a model or requiring an API key. Your MCP client may send project context to its own model provider.

| When this happens | Wraith can help |
|---|---|
| `Hello {name}!` becomes `Hallo!` | Reject the missing placeholder before writing the translation. |
| A developer changes the source copy | Flag translations with an outdated source record. |
| A new agent session starts | Recover approved terms, previous translations and open questions from `.wraith/`. |
| German labels overflow or Arabic layouts break | Test rendered pages with optional Playwright checks. |

## Try a checkout regression

Yesterday the shop offered free shipping. Today the offer applies only above €50. The German translation still promises it to everyone.

[Download the offline demo](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.1/wraith-demo.mjs) after installing the CLI below. Run it with Node.js from the download directory.

```sh
node wraith-demo.mjs
```

The demo launches the actual MCP server against a temporary Next.js fixture. It submits sample translations, restarts the server to test its memory and simulates a Crowdin reviewer’s approval. It checks each result and exits with an error if a safeguard fails.

```text
BLOCKED   Missing {name}. German file unchanged.
PASS      The repaired translation keeps the customer’s name.
STALE     The English shipping offer changed after translation.
APPROVED  The reviewed German offer now includes the €50 threshold.
```

Use `node wraith-demo.mjs --keep` to inspect the catalogs, XLIFF files and saved decisions afterward. From a built source checkout, run `npm run demo`.

## Install the GitHub beta

Find [Wraith in the official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.Colton-Cogg-1999%2Fwraith-mcp/versions/latest). Use Node.js 20 or newer. This release is distributed through [GitHub Releases](https://github.com/Colton-Cogg-1999/WraithMCP/releases/tag/v0.1.0-beta.1).

```sh
npm install -g https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.1/wraith-mcp-0.1.0-beta.1.tgz
wraith --version
```

For clients that accept MCP bundles, [download Wraith MCPB](https://github.com/Colton-Cogg-1999/WraithMCP/releases/download/v0.1.0-beta.1/wraith-mcp-0.1.0-beta.1.mcpb) and choose the app directory Wraith may read and edit. This installs the server in the client. For terminal commands, use the CLI installation above.

In your app directory, run `wraith doctor` to inspect coverage without writing files. Use `wraith init --interactive` to choose languages or run the following command to configure German and French.

```sh
wraith init --targets de,fr --mcp-config
```

This creates `.wraith/`, records existing translations and adds a check rule to the agent instructions. Use `--no-agent-rule` to skip that edit. The optional `--mcp-config` flag adds Wraith to the project's `.mcp.json` and preserves other servers. Use it with clients that read this file, such as Claude Code. Restart the client and approve the project server when prompted.

### Other MCP clients

For Codex, run `codex mcp add wraith -- wraith mcp` and start Codex in the app directory. For a client with its own JSON configuration, use the following entry. Set the working directory to the app root or replace the args with `["--cwd", "/absolute/path/to/app", "mcp"]`.

```json
{ "mcpServers": { "wraith": { "command": "wraith", "args": ["mcp"] } } }
```

Start with a small request.

> Use Wraith to scan this app. Show me missing German translations, then translate the first five using prepare and apply. Run check and explain any remaining issues.

### Try a real failure in a disposable example

The [React fixture](examples/quickstart) contains a deliberately broken German greeting. It needs no running app or framework install.

```sh
git clone --depth 1 --branch v0.1.0-beta.1 https://github.com/Colton-Cogg-1999/WraithMCP.git
cd WraithMCP/examples/quickstart
wraith init --targets de --no-agent-rule
wraith check
```

Expect `placeholder_mismatch` and exit code 1. Change `Hallo!` to `Hallo {name}!` in `messages/de.json`, or ask your agent to fix the placeholder through Wraith. Run `wraith check` again for a pass.

### What a green check means

`PASS` (0) means the checks found no blocking defects in the covered files. `FAIL` (1) identifies errors. `INCONCLUSIVE` (2) indicates insufficient coverage. A passing check cannot certify meaning, fluency, or complete detection of UI copy.

For a workspace with multiple detected apps, run `wraith check` at the root for an aggregate result. Use `wraith --cwd apps/web init --targets de` and point the MCP client at that app for edits. After verifying translations added manually, use `wraith import --format locales` to establish their baseline. See [known limitations](docs/KNOWN_GAPS.md).

### Build from source

```sh
git clone https://github.com/Colton-Cogg-1999/WraithMCP.git
cd WraithMCP
npm ci
npm run build
npm test
npm run test:package
```

Use `node /absolute/path/to/WraithMCP/dist/bin.js mcp` from the target project, or run `npm link` from the checkout to put `wraith` on PATH.

## Supported Frameworks & Documents

### Software Stacks (Two-Layer Architecture: Format Layer + Scanner Layer)

| Stack | Library | Locale Format | Placeholder & Plural Model | Scanner |
|---|---|---|---|---|
| **React / Next.js** | `next-intl`, `react-i18next` | Splice-based lossless JSON (preserves key order, escapes, BOM) | ICU (cardinal + `selectordinal` + rich tags), `{{x}}`, `$t()`, i18next `_one`/`_few`/`_many` suffix plurals | `@babel/parser` AST |
| **Angular** | ngx-translate, Transloco | JSON under `public/i18n` or `src/assets/i18n` | `{{name}}` | HTML and literal inline component templates |
| **Vue / Nuxt** | `vue-i18n`, `@nuxtjs/i18n` | Splice-based lossless JSON | `{x}`, `@:linked`, pipe plurals `a \| b`, raw `@` check | `@vue/compiler-sfc` + Babel |
| **SvelteKit** | Paraglide (v1 & v2 variants), `svelte-i18n` | Splice-based lossless JSON (ignores `$schema`) | ICU-like `{x}`, Paraglide 2 match variants | `svelte/compiler` + Babel |
| **Astro** | `i18next`, `astro-i18next`, Paraglide | Splice-based lossless JSON | ICU, `{{x}}`, `{x}` | `.astro` frontmatter + template scanner + Babel |
| **Electron** | `i18next`, `react-i18next` | Splice-based lossless JSON | ICU, `{{x}}`, `{x}` | Main + renderer JS/TS Babel scanner |
| **Flutter** | `flutter_localizations` | Lossless `.arb` (preserves `@@locale` & `@key` metadata, surfaces `@key.description`) | ICU, `{x}` | Dart scanner (`AppLocalizations` / `S.of` / `l10n` + `Text()`) |
| **Android** | Android Resources | Lossless `res/values*/strings.xml` (respects `translatable="false"`, `<plurals>`, `values-es-rMX`) | `%1$s`, `%d`, `{x}` | Kotlin / Java (`R.string.*`) & XML layout (`@string/*`) scanner |
| **iOS / macOS** | Apple String Catalogs | Lossless multi-locale `.xcstrings` (preserves other locales, `shouldTranslate: false`, comments, plurals) | `%@`, `%lld`, `{x}` | Swift scanner (`String(localized:)`, `NSLocalizedString`, `Text()`) |
| **Rails** | Built-in I18n | Lossless YAML (`yaml` CST, `lineWidth: 0`, nested `config/locales/**`) | `%{x}`, `%<name>fmt`, plural subkeys (refuses scalar overwrite) | ERB & Ruby scanner (incl. lazy `t(".key")` & helpers) |
| **Django** | Gettext | Lossless PO (comments/refs preserved, clears `#, fuzzy`, respects `Plural-Forms`) | `%(x)s`, `{x}`, positional `%s`, `msgid`-based source (works with standard `makemessages` layout) | Django template & Python scanner (`blocktrans` → `%(var)s`) |

- **Hardcoded-string detection is heuristic.** Static AST/template scanning catches common JSX, attribute, variable-initializer, array, state-setter, and template patterns while suppressing technical strings (URLs, SQL, headers, loggers), but it cannot guarantee 100% recall on arbitrary dynamic indirection or custom helpers. Combine `wraith scan` with `wraith pseudo` visual inspection to catch anything missed statically.
- **Deterministic checks do not verify linguistic accuracy.** `wraith check` returns `PASS`, `FAIL`, or `INCONCLUSIVE` for structural, placeholder, plural, glossary, staleness, and scanner checks — it does not prove native fluency.

### Documents

- **DOCX (`.docx`):** Byte-preserving OOXML splice engine — never deserializes into a lossy DOM.
  - Merges adjacent `<w:r>` runs with identical `<w:rPr>` formatting while keeping bookmark and comment-range anchors intact.
  - Handles body, tables, headers/footers, footnotes/endnotes, comments, text boxes (deduplicating `mc:Fallback`), inline content controls (`w:sdt`), smart tags (`w:smartTag`/`w:customXml`), hyperlinks (including `HYPERLINK` complex fields), and tracked insertions (`w:ins`).
  - Protects tracked deletions (`w:del`), dynamic fields (`PAGE`, `DATE`), and drawings; strips XML-invalid control characters; enforces ZIP decompression limits.
  - Incremental batch translation persists content-hashed segment records in `.wraith/documents.json` so insertions/deletions/reordering never shift translations onto the wrong paragraph, source edits surface as `stale_source`, and manual reviewer edits in the target document survive subsequent batches; unchanged round-trips are byte-identical.
- **PPTX (`.pptx`):** Byte-preserving OOXML splice engine across `ppt/slides/slide*.xml` and `ppt/notesSlides/notesSlide*.xml` in numeric slide order, preserving `<a:rPr>` run formatting via `<g id="n">...</g>`.
- **XLSX (`.xlsx`):** Byte-preserving OOXML splice engine across `xl/sharedStrings.xml` and worksheet inline strings (`<is>`), preserving formulas (`<f>`), numeric/date cells, rich-text runs, and `xml:space="preserve"`.
- **Subtitles (`.vtt`, `.srt`):** Byte-preserving WebVTT and SubRip engine preserving headers (`WEBVTT`, `NOTE`, `STYLE`, `REGION`), cue IDs, timestamps, cue settings, inline tags, and CRLF/LF endings; rejects blank-line/timestamp injection and surfaces reading-speed constraints (`durationSec`, `maxChars` at 20 CPS, `maxLines: 2`, `maxCharsPerLine: 42`).
- **Nuanced document formatting verification (`wraith doc-verify`):** Renders source and translated DOCX/PPTX/XLSX via headless LibreOffice (`soffice --headless --convert-to pdf`) and validates XLSX formula integrity. Natural page reflow in prose DOCX (patient letters, studies, contracts) is reported as informational rather than failing, unless an explicit `--max-pages` budget is set for fixed-page layouts; PPTX slide-count mismatches and XML render failures always fail.
- **Markdown / MDX (`.md`, `.mdx`):** Paragraph-level segmentation (preserves soft-wrapped prose & CRLF), skips fenced/indented code blocks, link-reference URLs, and multi-line MDX `import`/`export` blocks, and protects inline code, URLs, and MDX `{expressions}` via `<x/>`/`<g>` tags.

---

## CLI Commands (Works Without Any Agent)

Global option: `-C, --cwd <dir>` (project root). Gates exit `0` PASS · `1` FAIL · `2` INCONCLUSIVE.

| Command | Purpose | Key options |
|---|---|---|
| `wraith doctor` | Read-only setup, coverage and recommendations | `--json` |
| `wraith init` | create `.wraith/config.json`, agent rule, optional hook | `--interactive` `--source en` `--targets es-MX,fr` `--mcp-config` `--hook` |
| `wraith status` | project facts (read-only) | `--json` |
| `wraith scan` | hardcoded strings, concatenations, usage | `--file <substr>` `--json` |
| `wraith extract` | deterministic extraction gate: hardcoded strings / concatenations / hardcoded formatting left in source (reports; the agent refactors) | `--fail-on-unextracted` `--json` |
| `wraith check` | deterministic verification gate | `-l <locale>` `--severity` `--code` `--json` |
| `wraith pseudo` | pseudo-locales with zero-width key IDs | `--mode auto\|expand\|rtl\|cjk\|tall\|long-word\|format` `--no-key-ids` `--format-overlay` |
| `wraith layout` | rendered layout checks + codemods | `--url` `--routes` `-l` `--locale-pattern query\|prefix\|cookie` `--fix` `--dry-run` |
| `wraith visual-qa` | geometry regression diff vs baseline | `--capture-baseline` `--base <path>` `--routes` `--locales` `--url` `--locale-pattern` `--json` |
| `wraith qe` | ok/flag review by your agent in code context → `.wraith/qe-verdicts.json` | `--prepare` `--all` `--submit <file>` `--locales` `--json` |
| `wraith questions` | Open Questions the agent filed about strings it couldn't interpret | `--status open\|answered\|resolved\|all` `--json` |
| `wraith answer <id> <text>` | answer an Open Question (`Q2`) or override an assumption (`A3`); the agent then revisits the affected strings | |
| `wraith review` | package / ingest cross-model MQM review | `--locale` `--output` `--ingest` |
| `wraith escalate` | CSV/XLSX/HTML human review export / import | `--locale` `--output-dir` `--import` |
| `wraith export` | TMS bundle: XLIFF 2.0, TMX 1.4b, TBX-Basic, screenshots | `--format xliff2` `--out` `--locales` `--only-flagged` `--include-tm` `--include-glossary` `--bundle-screenshots` |
| `wraith import <file-or-dir>` | glossary/TM/locale assets, or reviewed `.xliff`/`.xlf` (auto-detected, validated, stored as human-reviewed TM) | `--format auto\|csv\|tbx\|tmx\|locales\|xliff` |
| `wraith report` | end-of-run report: translated, needs attention, caught and fixed, open questions (Q1…), assumptions (A1…) | `--since <iso>` `--json` |
| `wraith doc-verify <src> <tgt>` | LibreOffice PDF formatting-integrity & XLSX formula verifier (nuanced DOCX reflow vs fixed-page/PPTX budgets) | `--max-pages <n>` `--json` |
| `wraith mcp` | start the MCP server (stdio) | |

Exit codes for `visual-qa`: `1` regression, `2` no Playwright/server/baseline. `qe` exits `1` if any string is flagged and `2` if any is unreviewed. `extract --fail-on-unextracted` exits `1` while hardcoded strings or concatenations remain.

## Crowdin review

The [crowdin-sync skill](skills/crowdin-sync/SKILL.md) connects Wraith to the Crowdin CLI. Wraith exports XLIFF 1.2 with translator notes, placeholders and required length limits. The Crowdin CLI handles authentication, uploads and approved downloads. Wraith validates the returned files and records approved edits in translation memory.

Follow the skill to configure locale mappings and download only approved translations. See [the format guide](docs/TMS.md) for details.

## Glossary rules by language

Use the MCP `memory` tool to set preferred and prohibited wording for a source term.

```json
{
  "operation": {
    "action": "set_glossary",
    "term": "Workspace",
    "translations": { "de": "Arbeitsbereich" },
    "prohibited": { "de": ["Büro"], "fr": ["Bureau"] }
  }
}
```

Each supplied list replaces that locale’s restrictions. Pass `"fr": []` to clear the French list. Omitted locales keep their rules. A prohibited list can stand alone when several translations are acceptable.

For CSV imports, use a column such as `prohibited:de` and separate alternatives with `|`. Run `wraith check` to catch violations. Target XLIFF files include terminology notes for reviewers. Use `wraith export --include-glossary` to share the rules as preferred and deprecated terms in `glossary.tbx`.

## Layout & Formatting QA (v1)

Wraith stays model-free while verifying rendered UI layout and locale formatting deterministically:

- **Target-aware pseudo-locales (`wraith pseudo --mode auto`):** generates `en-XA` (IBM length-scaled expansion + format overlay), `ar-XB` (RTL RLO/PDF with LRI/PDI isolation for placeholders & DNT brands), `ja-XC` (CJK fullwidth without spaces), `th-XD` (stacked tall diacritics), and `de-XE` (unbreakable compound words) based on `targetLocales`. Each pseudo string embeds its key ID in invisible zero-width characters so rendered browser findings map directly back to catalog keys.
- **Rendered Playwright checks (`wraith layout`):** renders configured routes across pseudo and target locales at 375px and 1280px to measure horizontal/vertical overflow, clipped text, overlapping sibling boxes, tofu/missing glyphs, `dir`/`lang` mismatches, and hardcoded formats surviving in `format` mode. Returns `INCONCLUSIVE` (never `PASS`) when Playwright is not installed or no `baseUrl` is configured.
- **Remediation ladder (`wraith layout --fix` + `.wraith/layout.json` budgets):**
  1. Deterministic mechanical codemods (`layout --fix`, `destructiveHint: true`): Tailwind physical→logical (`ml-/mr-`→`ms-/me-`, `pl-/pr-`→`ps-/pe-`, `left-/right-`→`start-/end-`, `text-left/right`→`text-start/end`, `rounded-l/r`, `border-l/r`), fixed `w-*`→`min-w-*` on constrained text, root `<html>` `dir`/`lang` injection across Next.js/React, Vue, SvelteKit, Rails, and Django, and `hyphens-auto` on flagged long-word elements.
  2. Structured agent prescriptions (`file:line`, constraint, measured overflow px) for judgment edits.
  3. Per-key/locale width budgets saved to `.wraith/layout.json`, surfaced in `prepare`, and enforced in `check` (`layout_budget_exceeded`).
  4. Approved locale abbreviations in `.wraith/glossary.json` (`abbreviations`) with full labels kept in `title` / `aria-label`.
- **Static CSS & formatting rules:** detects tight layout constraints in inline `style={{...}}`, styled-components/Emotion, CSS Modules, and plain CSS, plus `hardcoded_formatting` findings for `.toFixed()`, locale-less `toLocaleString()`/`Intl.*Format()`, currency concatenation, manually assembled dates, `.toUpperCase()`/`.toLowerCase()` on visible text, and locale-less `.localeCompare()`.

### Honest Limits of Layout & Formatting v1
- **Rendered checks require a running dev server and optional Playwright.** Without Playwright or a reachable `baseUrl`, `wraith layout` returns `INCONCLUSIVE` and falls back to static checks only.
- **Character-based width budgets are approximate.** v1 converts measured element pixel width into `budgetChars` using an average glyph-width heuristic (`0.56 × fontSize`), so variable-width proportional fonts and CJK/Arabic scripts should still be re-verified via `wraith layout`.
- **Mechanical codemods are Tailwind-first.** Automatic `--fix` rewrites target Tailwind utility classes and root HTML `dir`/`lang`; custom CSS modules, styled-components, and structural flexbox/grid refactors are emitted as agent prescriptions rather than mutated automatically.

### The report and follow-ups

`wraith report` (MCP `report`) is what the agent shows you at the end of a run:

- **Translated:** per locale, with how many strings were written this run and how many were reviewed ok, flagged, or not reviewed yet.
- **Needs attention:** `check` errors and strings flagged in QE review, with reasons and suggested fixes.
- **Caught and fixed:** errors Wraith blocked or the reviewer flagged during this run that were then fixed, e.g. a dropped placeholder rejected by `apply`. These come from a local run log (`.wraith/run-log.jsonl`, gitignored). A new run starts after an hour of inactivity, or set the start with `--since`.
- **Still ambiguous:** open questions (`Q1`…) with the agent's current guess.
- **Assumptions:** `A1`… (register, brand handling, terminology), including any you overrode.
- **Same English, different meaning:** strings like "Open" (status) vs "Open" (button) that were translated differently on purpose and reviewed in context, each shown with its Context Note, so you can confirm them at a glance instead of wading through warnings.

To follow up, reply with an ID: `Q1: it's a social-media post` answers a question, and `A2: use informal du` overrides an assumption. You can also use `wraith answer A2 "…"`. Overrides are binding: `prepare` and QE review pass them on as project decisions, and `check` warns (`assumption_overridden`) until the agent has applied them. On long runs the agent posts a one-line progress update after each batch.

### Context Notes, Character Limits & Open Questions

- **Context Notes:** the first time the agent translates a string, it writes one plain sentence saying what the string means and where it appears, for example "Button that saves the open document, not about saving money." The note is stored in `.wraith/context-notes.json`, pinned to the source text, and reused by every later translation, QE review and TMS export. If the source changes, the note is marked stale and gets rewritten.
- **Character Limits:** you can declare them in `.wraith/config.json` (`"charLimits": {"checkout.*": 24, "nav.home": 10}`). Declared limits and widths measured in the rendered UI by `wraith layout` (`layout_budget_exceeded`) are binding: exceeding either fails `check` (measured on visible rendered characters rather than raw ICU/placeholder syntax). Unmeasured buttons, tabs, badges and similar constrained labels get an **inferred** length budget from the IBM expansion guideline (short labels may triple, longer ones grow less); inferred limits warn (`char_limit_inferred`) so the agent shortens to fit or asks an Open Question if shortening would lose meaning.
- **Open Questions:** when a string's meaning is unclear even after reading the code, the agent translates its best guess, files a question (`Q1`, `Q2`, …) in `.wraith/questions.json`, and asks you all of them in one batch at the end of the run. Answer in chat or with `wraith answer Q2 "it's a social-media post"`. Answers are committed with the repo, so nothing is asked twice. `check` warns (`open_question`, `answer_pending`) until each affected string reflects its answer.

### Visual QA, QE & TMS

- **`visual-qa`:** per-element geometry (`lineCount`, size, overflow, clipping, occlusion, font load, contrast) diffed against `.wraith/visual-baseline.json`; rules `line_wrap_regression`, `container_blowout`, `text_truncation`, `element_occlusion`, `missing_glyph_tofu`, `contrast_regression`. Failure-only screenshots in `.wraith/artifacts/visual-qa/`. See [docs/VISUAL_QA.md](docs/VISUAL_QA.md).
- **`qe`:** your coding agent reviews each translated string in a fresh context, reading the file where it is used, and gives an `ok` or `flag` verdict with a reason. Verdicts are pinned to the exact text, so only changed strings are re-reviewed. See [docs/QE_REVIEW.md](docs/QE_REVIEW.md).
- **`export` / `import`:** XLIFF 2.0 units carry `mda:` metadata (file, line, component, `qe_status`, `max_chars`, `max_width_px`, TM similarity) and review notes; reviewed XLIFF is re-validated and stored in `.wraith/tm.json` as `human-reviewed`, which outranks `llm-generated` TM. See [docs/TMS.md](docs/TMS.md).
- **`directional_asset` check (warning):** directional icons (`ArrowLeft/Right`, `ChevronLeft/Right`, `CaretLeft/Right`, back/next arrows, directional svg/img names) without `rtl:rotate-180`, `rtl:-scale-x-100`, dir-aware mirroring, or a logical swap — only when `ar`, `he`, `fa`, or `ur` is a target.

## MCP Tools

The server exposes 12 tools over stdio.

| Tools | What they do |
|---|---|
| `status`, `scan`, `prepare`, `check`, `report` | Inspect the project and prepare translation work without editing files. |
| `memory`, `qe_audit` | Manage terminology and record review decisions. |
| `apply`, `pseudo`, `import` | Write translations, pseudo-locales or reviewed changes. |
| `layout`, `export` | Inspect or fix rendered layouts and produce files for reviewers. |

Prompt: `/localize`. Agent playbooks: [`skills/`](skills/) — `i18n-prep`, `localize-pr`, `layout-remediation`, `qe-review`, `tms-roundtrip`, `crowdin-sync` ([docs/SKILLS.md](docs/SKILLS.md)).

## CI Quickstart

**Simplest:** add the Wraith Action. The 3-step `gate` job runs on every PR and posts the report as a sticky comment (add the companion `answer` job in [docs/GITHUB_CI.md](docs/GITHUB_CI.md#quick-start-the-wraith-action) to record `/wraith answer Q1 …` replies from PR comments). There are no model calls and no secrets:

```yaml
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - uses: Colton-Cogg-1999/WraithMCP@v0.1.0-beta.1
```

**Full workflow:** [`examples/workflows/wraith.yml`](examples/workflows/wraith.yml) (copy to `.github/workflows/wraith.yml`, also usable via `workflow_call` once placed there):

- **`deterministic-l10n-gate`** (pull_request, 0 LLM tokens): `wraith extract --fail-on-unextracted`, `wraith check`, `wraith visual-qa --base .wraith/visual-baseline.json`; sticky PR summary; artifacts on failure.
- **`update-baseline`** (push to main): recaptures the baseline as an artifact; commit it via a reviewed PR.
- **`agentic-localize`** (`/localize` comment by OWNER/MEMBER/COLLABORATOR, or manual): Claude Code or Codex translates changed source keys via the `localize-pr` skill, then `check` and an ok/flag review in a fresh subagent context; commits only on `PASS`; flagged keys are exported as XLIFF and commented with their reasons.

Set `preview_build` / `preview_start` / `preview_url` (defaults `npm run build`, `npm run start`, `http://localhost:3000`) and secrets `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` for `/localize`. Details: [docs/GITHUB_CI.md](docs/GITHUB_CI.md).

## Benchmarks

From [eval/REPORT.md](eval/REPORT.md) (Stage 3, 4 synthetic stacks × 5 languages; A = Codex + Wraith MCP, A0 = Codex alone, B = DeepL + XML + glossary, B+ctx = DeepL with `context`):

| System | Challenge sense accuracy | `wraith check` errors |
|---|---|---|
| A | 99.5% | 0 |
| A0 | 99.8% | 28 |
| B | 59.3% | 53 |
| B+ctx | 86.7% | 42 |

Layout & Formatting v1 (`nextjs-commerce`, 7 locales, 375/1280px): **26 → 8 → 0** rendered defects (baseline → `layout --fix` → one prescribed agent edit).

Stage 4 (TM ablation: human-reviewed TM) is **dry-run validated; full run pending** — `node eval/run.mjs run --scopes tm-ablation`, results to `eval/REPORT.md` Section 13.

---

## Standalone Executables & Platform Compatibility

```bash
# Use an official standalone nodejs.org binary for portable Linux builds:
WRAITH_NODE_BIN=/path/to/official/node npm run build:sea
```

- **Linux (`x64`):** Built and verified locally via Node SEA (`node --build-sea`). Note that building with a distro-packaged shared-library `/usr/bin/node` (e.g. Arch Linux) links distro shared libraries (`ldd` warning is printed automatically); portable Linux release binaries must be built against an official standalone `nodejs.org` runtime.
- **macOS & Windows:** CI build matrix is configured in [`.github/workflows/release.yml`](.github/workflows/release.yml) (including `codesign --sign -` on macOS), but **macOS and Windows binaries have not yet been executed or verified in this environment**.

---

## Architecture & Docs

- [docs/SPEC.md](docs/SPEC.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/SCHEMAS.md](docs/SCHEMAS.md)
- [docs/DECISIONS.md](docs/DECISIONS.md)
- [docs/VISUAL_QA.md](docs/VISUAL_QA.md)
- [docs/QE_REVIEW.md](docs/QE_REVIEW.md)
- [docs/TMS.md](docs/TMS.md)
- [docs/END_TO_END_ARCHITECTURE.md](docs/END_TO_END_ARCHITECTURE.md)
- [docs/GITHUB_CI.md](docs/GITHUB_CI.md)
- [docs/SKILLS.md](docs/SKILLS.md)
- [eval/REPORT.md](eval/REPORT.md)
- [REMEDIATION.md](REMEDIATION.md)
- [audit/AUDIT_REPORT.md](audit/AUDIT_REPORT.md) (historical audit record)

## License

MIT — all 142 runtime dependencies are audited permissive (MIT / Apache-2.0 / BSD / ISC).
