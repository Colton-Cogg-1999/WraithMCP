# Changelog

## Unreleased

- **Other placeholder styles.** Set `placeholders.syntaxes` to `["brace-format"]` for C++ `{fmt}`, Python `str.format` and .NET strings. Wraith checks fields by position and reports printf leftovers. Before this, `{}` strings produced only ICU syntax warnings and a dropped or extra argument passed. On 1,349 AzerothCore server strings it found all 70 known argument bugs as errors with no false alarms.
- Add project tokens with `placeholders.patterns` (must match the source count) and `placeholders.forbidden` (must not appear unless the source has it), for example a game's `$g male:female;` gender tokens.
- Running `wraith init` again no longer removes `layout`, `charLimits` or `styleGuide` from `.wraith/config.json`.

## 0.1.0-beta.7 (2026-12-20)

- Updated Zod to 4.6.7 and locked cross-spawn to 7.1.2 to address GHSA-mrhx-c7xc-m3w5 and GHSA-ghv9-86vm-4v8m. CI audits runtime dependencies and Dependabot checks npm and GitHub Actions weekly.
- Existing errors include source and translation commit dates when Git history is available. These details leave the verdict unchanged.
- Opt in with `check --experimental-stale` to review translations older than their source. It ignores changes to case, spacing, punctuation and file formatting. Full history is required.

## 0.1.0-beta.6 (2026-12-20)

- The GitHub Action warns on hardcoded text by default, matching the CLI. Enable `fail-on-unextracted` to keep the former extraction gate.
- Set `new-only` to compare against the initial baseline. Use `strict-rules` to enforce advisory rules or `strict` to include unfinished translations. All four switches default to false.
- Use `Colton-Cogg-1999/WraithMCP@v0` to follow the v0 Action. See [GitHub CI](docs/GITHUB_CI.md).

## 0.1.0-beta.5 (2026-12-20)

- **Find text left on the page.** Run `wraith leftovers` against a local site using Wraith’s pseudo-locale. Playwright captures each page and reports unmarked text with likely source locations. The check found all 4 of 4 deliberately missed translations in separate controls. On seven real pages the second review made no further changes. Names, dates and other intentional text can be flagged.
- **Quieter plural checks.** A missing plural number is a warning by default. Use `--strict-rules` to enforce the [Polygo count rule](https://github.com/Na5co/polygo/blob/f8726ab5184b49a01048a43a6337c56c442913b2/src/check/plurals.rs) alongside the existing locale checks. Adapted under MIT, copyright 2026 Atanas Angelov. Ordinary missing placeholders and required plural forms still block.

## 0.1.0-beta.4 (2026-12-20)

- **Fixed a false PASS.** Beta.3 could report PASS after scanning source code even when the configured catalog directory was missing or empty and zero translation keys loaded. Wraith now reports INCONCLUSIVE (exit 2) and names the path to check.
- Find visible text in React arrays rendered with map and in SvelteKit mdsvex pages and post summaries.
- Warn about garbled text and HTML entities escaped twice. These checks are adapted from Polygo under its MIT license.
- GitHub releases now include stable download names for the tarball and MCPB bundle. The command stays `wraith`.

## 0.1.0-beta.3 (2026-12-19)

- Wraith now finds text written in static JSX template literals, including sentences split by links, and inline messages passed to next-intl's createTranslator.
- Run wraith init again to add a reminder to existing agent instructions. Agents must preserve the application's validation, tests and type checks and report blockers.
- The README now shows how to localize a website and what happened in six real applications.

## 0.1.0-beta.2 (2026-12-19)

- Text written directly in your pages is a warning by default; use `--strict-rules` or `extract --fail-on-unextracted` to make it fail. The library, CLI and MCP now share the same default.
- The default check blocks eight structural checks. Missing numbers in plural forms warn by default, including Ukrainian one. Unreadable input prevents a clean pass.
- Detect mismatched JSON interpolation braces. Noisy structural checks now warn in the default CLI and MCP gate. Use `--strict-rules` to make those warnings fail.
- The CLI and MCP check now separate broken translations from unfinished work. Use `--strict` to block unfinished translations or `--new-only` to compare with the initial snapshot.
- Wraith reports uncovered catalogs, lists setup commands for separate trees and checks generated Paraglide messages against the editable files.
- Edits follow locale and namespace ownership and verify the written value. Readback and ambiguous target failures block the edit.
- Improved plural checks for regional locales, exact selectors, untranslated families and individual variants. Added checks for both price bugs in the pinned Linkwarden application.

## 0.1.0-beta.1

First GitHub beta of the Wraith localization MCP server and CLI.

- Run `wraith doctor` to inspect an app and `wraith init --interactive` to choose languages.
- Connect with `wraith mcp` over stdio or add the project configuration with `--mcp-config`.
- Check supported frontend apps including React, Next.js, Vue, Nuxt, SvelteKit, Astro and Angular JSON projects.
- Review terminology through MCP, XLIFF reviewer notes and TBX glossary exchange.
- Check multiple detected workspace apps together and identify manually added translations without a source baseline.
- Keep repeated document translations aligned when surrounding paragraphs uniquely identify reordered blocks.

See [the quickstart](README.md) and [coverage limits](docs/KNOWN_GAPS.md).
