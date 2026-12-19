# Independent framework audit

I selected one new public project per framework and recorded three file-specific expectations per project before running either scanner. The original regression set contains none of these repositories. The first pass at [be83a13](https://github.com/Colton-Cogg-1999/WraithMCP/commit/be83a131f9b221f539e93146f6a8c8989fb8bb01) matched **36 of 39** expectations. The beta matched **19 of 39**. Two additional files failed to parse in the first pass. The final column is a regression rerun after addressing these findings.

| Framework | Pinned source | Beta | First pass | Rerun |
|---|---|---:|---:|---:|
| react | [oldboyxx/jira_clone](https://github.com/oldboyxx/jira_clone/tree/26a9e77b1789fef9cb43edb5d6018cf1663cf035/client) | 3/3 | 3/3 | 3/3 |
| nextjs | [vercel/nextjs-subscription-payments](https://github.com/vercel/nextjs-subscription-payments/tree/bdd0813206e47e6b218d42f15a7976c8a0d3c3eb) | 3/3 | 3/3 | 3/3 |
| vue | [lin-xin/vue-manage-system](https://github.com/lin-xin/vue-manage-system/tree/6a7019ec1a74cc05297d18647a5f944c242d468a) | 1/3 | 2/3 | 3/3 |
| nuxt | [nuxt-ui-templates/saas](https://github.com/nuxt-ui-templates/saas/tree/ebe1cd2f9bfae99ea1fe5b819e59741e8e114ac4) | 0/3 | 2/3 | 3/3 |
| sveltekit | [huntabyte/shadcn-svelte](https://github.com/huntabyte/shadcn-svelte/tree/bca34ee5996de4a66df8be376961b09a1d95cdb2/docs) | 0/3 | 3/3 | 3/3 |
| astro | [markhorn-dev/astro-nano](https://github.com/markhorn-dev/astro-nano/tree/66aa017d614828ba5dba02a9e51a1a714850ad31) | 2/3 | 3/3 | 3/3 |
| angular | [angular-university/angular-course](https://github.com/angular-university/angular-course/tree/53d20adbc9cc6324f74534c98cdb56775d21747c) | 2/3 | 2/3 | 3/3 |
| electron | [electron/simple-samples](https://github.com/electron/simple-samples/tree/3e4372b0273272ce40a267ad4d583cd6201aa540/hash) | 0/3 | 3/3 | 3/3 |
| flutter | [flame-engine/flame](https://github.com/flame-engine/flame/tree/516f7d8ec17e845b92120fbc5ecac0aa1c712e64/examples) | 1/3 | 3/3 | 3/3 |
| android | [android/compose-samples](https://github.com/android/compose-samples/tree/924e1b5587f54f1a8b48c39aee0f30c2f503f97d/Reply) | 1/3 | 3/3 | 3/3 |
| ios | [apple/sample-food-truck](https://github.com/apple/sample-food-truck/tree/3954a769e99f3cc53297d94f2b960ceb2665b3d6) | 2/3 | 3/3 | 3/3 |
| rails | [lobsters/lobsters](https://github.com/lobsters/lobsters/tree/4a13ad12c4519ef361e2871fd79a837f5b6e64d6) | 2/3 | 3/3 | 3/3 |
| django | [django-cms/django-cms](https://github.com/django-cms/django-cms/tree/2cf87898d5562b319bd905e7789d0fd6b5f99c00) | 2/3 | 3/3 | 3/3 |

## Findings and fixes

- **Vue** missed a Chinese username validation message. **Nuxt** missed a nested footer label without a URL. The scanner now connects directly bound rules and menu models to their literal messages and labels.
- **Angular** reported an ICU selector in an element marked for native translation as ordinary copy. The scanner now respects the element's i18n marker. It still does not validate Angular native translation files.
- **Next.js** included a UTF-16LE generated database types file. The Vue store also used a valid TypeScript angle-bracket assertion. Decoding byte-order marks and distinguishing TypeScript from JSX resolved both parse failures. All 13 reruns completed without reported parse failures.
- **CI** exposed a separate path error on macOS. The scanner now keeps reported paths relative to the caller's project directory even when the operating system resolves it through a symlink. A regression test recreates that condition locally.

The 13 seeded catalog exercises passed on both the first push and the rerun. The beta passed 11, accepting the broken Android and Apple overwrites. The catalog tests use each project's manifests with temporary English and German messages. They verify successful writes, blocked placeholder loss, byte preservation and detection after a manual edit.

These are source and catalog checks. No complete application builds, browser flows, translation quality assessments or native device runs were performed for this set. The three checks per repo cannot measure overall recall. The follow-up has seen these examples, so use new repositories for any future independent evaluation.

## Reproduction

Run from the Wraith checkout. The [manifest](bench/framework-holdout.json) specifies the exact revisions, files and expected results. The runner downloads missing pinned checkouts into the ignored cache. It never installs dependencies from those projects or runs their application code.

```sh
npm ci
npm run build
npm run test:frameworks -- --holdout
```

Pass a second build's absolute dist/index.js path after the flag to compare revisions. Parse failures count separately from the source assertions and fail the command. The [original regression set](FRAMEWORK_AUDIT.md) remains available through `npm run test:frameworks`.
