# Contributing to Wraith

Use Git and Node.js 20 or later. From a fresh checkout run this one command.

```sh
npm ci && npm run build
```

## Before a pull request

Reproduce the problem in a failing test. Make the smallest change that fixes it. Keep unrelated formatting and catalog bytes intact.

```sh
npm run typecheck
npm test
npm run build
npx vitest run --config dev/audit/vitest.config.ts
npx vitest run --config dev/audit2/vitest.config.ts
npx vitest run --config dev/audit3/vitest.config.ts
npm run test:package
```

Build first when testing the CLI or MCP subprocess. Optional checks use gettext, LibreOffice and Playwright with Chromium. See [CI](.github/workflows/ci.yml) for the platform matrix.

## Benchmarks

```sh
npm run test:frameworks
node eval/bench/frameworks.mjs --holdout
npm run test:catalogs
```

The [30-project suite](eval/bench/catalogs.json) downloads pinned revisions into the ignored eval/cache/frameworks directory and tests disposable copies. Allow disk space for both. Use `npm run test:catalogs -- 9 16` for Ord and Heroic alone. Passing means the assertions held, including unsupported cases. Preserve benchmark expectations. Explain any proposed policy change separately.

## Add a fixture

1. Start with a minimal temporary project like [the gate tests](tests/beta2.test.ts). Create synthetic strings, an English catalog, one target and the smallest framework manifest that reproduces the problem.
2. Assert the issue code, key, locale and verdict. Include a correct control and check strict behavior for warnings. For a rejected write compare all catalog bytes. For a valid edit verify the exact destination and read it back.
3. Run `npm test -- tests/beta2.test.ts` with your test path, then the full suite. Keep third-party text outside Git. Record upstream references and pins in [the source register](eval/THIRD_PARTY_SOURCES.md) and fetch into the ignored cache.

## AI assistance

AI help is welcome. You must understand and stand behind every change, check the tests and write the pull request description in your own words. Describe the failure, how to reproduce it, the fix and any remaining limits. Never relax validation, tests or type checks to get a pass.

## First warning exercise

Follow [Adding a warning end to end](docs/ARCHITECTURE.md#adding-a-warning-end-to-end) in a disposable checkout. Start with `npm test -- tests/your-rule.test.ts`. Rebuild before testing CLI and MCP processes. The optional reference DOCX tests require LibreOffice and `AUDIT_REF_DOCX` pointing to your own Word template. Without that file the three reference cases report skipped. For browser tests install Playwright locally and run `npx playwright install chromium` before `npm run test:frameworks:browser`.
