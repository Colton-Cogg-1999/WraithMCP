# Beta coverage and limitations

Install with `npm install -g wraith-mcp` or use the [GitHub fallback](../README.md#quickstart). Upgrade from beta.3 if you configure a catalog directory. An empty or missing configured directory could previously pass with zero loaded keys. Confirm the detected key count with `wraith doctor`.

- **False alarms.** The [release policy review](../eval/precision/CORE.md) found 15 false alarms and 76 uncertain cases among 517 historical findings that meet the blocking criteria. Map plural coverage can overflag valid fallback wording. Numeric omissions warn by default. Nested Apple plural substitutions can escape detection.
- **Manual changes.** A translation added alongside a new source key after initialization has no recorded source hash. Checks stay read-only and report `missing_baseline`. Review those translations and run `wraith import --format locales` before editing the source again. The audit keeps STALE-2 as an expected failure because an unrecorded earlier edit cannot be reconstructed from current files.
- **Workspaces.** When no root framework takes precedence, the root check combines detected apps in conventional `apps/*`, `packages/*` and simple npm workspace directories. Each configured app uses its own settings and glossary. Uninitialized children inherit source and target locales only. Unsupported packages, nested workspaces and custom layouts require separate checks. Use one app directory per MCP editing session.
- **Scanning.** Static scans can miss dynamically constructed copy. The Angular adapter covers JSON catalogs, static HTML and literal inline templates with common ngx-translate and Transloco pipes. Angular compiler XLIFF, custom loaders, TypeScript translation services and arbitrary computed templates are outside this coverage. Confirm dynamic content in the running app.
- **Documents.** Wraith can distinguish repeated paragraphs after a reorder when each has a distinct unchanged preceding segment and the group matches completely. Otherwise it falls back to occurrence order. Review repeated passages after structural changes.
- **Human review.** Structural checks do not establish translation accuracy. Layout checks require a running site and Playwright. Document rendering checks require LibreOffice. Third-party hosted TMS integrations have not been verified for this release.

## Beta.2 limitations

- Several catalog roots require a choice. Doctor prints separate initialization commands. These select one tree at a time. They cannot prove coverage of other trees or add support for an unknown runtime. Generic JSON selections only check compatible catalogs.
- SvelteKit with i18next or sveltekit-i18n has no dedicated adapter. A mismatched source locale or an uncovered catalog prevents a verified result.
- The new-only snapshot matches recorded diagnostic details. Changing a message without changing its diagnostic can still match the baseline. Keep the snapshot under review. Run a full check before release.
- Plural checks use everyday integers from 0 through 100. Some languages can express a count implicitly. Review such findings and runtime-specific formatting manually. A dropped parameter can be intentional.
- The German app exercises cover selected public UI states. Authenticated flows, live Crowdin synchronization, production backends, macOS and Windows are unverified.
