# Framework regression audit

See the [independent follow-up](FRAMEWORK_HOLDOUT.md) for results on 13 additional repositories.

The development build passed 47 of 47 selected source checks and 28 of 28 seeded catalog checks on Linux. The published 0.1.0-beta.1 build passed 17 and 24 respectively. The test covers 28 applications from 26 repositories. TodoMVC supplies separate React, Vue and Angular implementations.

These are regression cases chosen while investigating failures. They measure whether specific bugs recur. They cannot estimate the share of all UI text found, the quality of translations or readiness to ship an application.

## What changed

- **React and Electron** now inspect static HTML outside the mounted UI. The German TodoMVC trial previously passed catalog checks while the surrounding page still showed English. The full scan now reports the five static strings in its shell, including the edit instruction and the page title. Review names and attribution before translating them.
- **Next.js** keeps warnings about interpolated search results while excluding 17 annotated GraphQL templates in Commerce. The shared JavaScript scanner also checks direct DOM text changes, accessibility labels, navigation models and toast actions. It filters developer exceptions, selectors, styles and authorization headers in the tested contexts.
- **Vue, Nuxt, Angular and SvelteKit** now surface more text from conditional expressions and menu models. Svelte also walks asynchronous and empty branches. Vue and Svelte inspect both script blocks when present.
- **Astro** now finds text after nested links and adjacent tags, skips entity-only separators, scans inline scripts and permits early returns in frontmatter. Complex nested expressions and generated UI remain heuristic.
- **Flutter, Android and iOS** cover additional field hints, Compose accessibility descriptions and SwiftUI navigation keys. Android and Apple catalog validation recognizes native format arguments including `%1$s`, `%@` and `%lld`. Dropping the test argument used to overwrite the valid translation on both platforms. The corrected gate rejects the write, preserves the bytes and catches a manual deletion in CI.
- **Rails and Django** decode HTML entities before evaluating text. Rails also checks common view helper options.

## Public sources

Each linked commit pins the input. The denominators count named assertions in the [manifest](bench/frameworks.json), including negative controls. File counts describe the development scan. The runner fails on incorrect framework detection, no scanned files or reported parse errors. It does not compile the projects.

| Framework | Repository | Files | Beta | Development |
|---|---|---:|---:|---:|
| react | [tastejs/todomvc](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a/examples/react) | 13 | 1/3 | 3/3 |
| react | [gothinkster/react-redux-realworld-example-app](https://github.com/gothinkster/react-redux-realworld-example-app/tree/ee72eba4056392c95a27bc48d385d3f54ba38a18) | 39 | 1/2 | 2/2 |
| react | [reduxjs/redux-templates](https://github.com/reduxjs/redux-templates/tree/37f05cfd6e9ec235c202e816e083aeee578135bb/packages/vite-template-redux) | 15 | 2/2 | 2/2 |
| react | [ahfarmer/calculator](https://github.com/ahfarmer/calculator/tree/37b56077e78b82bf2088ec993d55becb47538de9) | 9 | 1/2 | 2/2 |
| nextjs | [vercel/nextjs-postgres-auth-starter](https://github.com/vercel/nextjs-postgres-auth-starter/tree/fde8ecf1da9337223081f70cf88b420060039d6e) | 14 | 2/2 | 2/2 |
| nextjs | [vercel/commerce](https://github.com/vercel/commerce/tree/f7521d57d29f0eb3d23c1399cf9bb299d61fcd21) | 65 | 2/3 | 3/3 |
| vue | [tastejs/todomvc](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a/examples/vue) | 10 | 0/2 | 2/2 |
| vue | [gothinkster/vue-realworld-example-app](https://github.com/gothinkster/vue-realworld-example-app/tree/d461064469586211b0d9c87457e47093e8e6116e) | 35 | 1/2 | 2/2 |
| nuxt | [nuxt-ui-templates/landing](https://github.com/nuxt-ui-templates/landing/tree/f47332b338526c19f4587e847e4eddf6f33ea612) | 11 | 0/1 | 1/1 |
| nuxt | [nuxt-ui-templates/dashboard](https://github.com/nuxt-ui-templates/dashboard/tree/97a4426ccdf0c61c3574871103e4c0dd37953da3) | 34 | 0/2 | 2/2 |
| sveltekit | [sveltejs/realworld](https://github.com/sveltejs/realworld/tree/df796708040f5200ec572b28ab7f88ecee5794dd) | 41 | 0/1 | 1/1 |
| sveltekit | [themesberg/flowbite-svelte-admin-dashboard](https://github.com/themesberg/flowbite-svelte-admin-dashboard/tree/171b17eb7e4744d042abd3710047cb9acef27b5d) | 623 | 1/3 | 3/3 |
| astro | [satnaing/astro-paper](https://github.com/satnaing/astro-paper/tree/217c4e3362aa481951a6e1cc8ebde4a468f1074c) | 63 | 0/4 | 4/4 |
| astro | [Charca/astro-blog-template](https://github.com/Charca/astro-blog-template/tree/478c018deff7b8adbe4416a30b8d284305dfa5f9) | 13 | 0/1 | 1/1 |
| angular | [gothinkster/angular-realworld-example-app](https://github.com/gothinkster/angular-realworld-example-app/tree/a7a19c511b0b25aab1d929a4c0fe6ba55aaeff5c) | 19 | 0/1 | 1/1 |
| angular | [tastejs/todomvc](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a/examples/angular) | 6 | 0/1 | 1/1 |
| electron | [electron/electron-quick-start](https://github.com/electron/electron-quick-start/tree/0ad340c06a39e75ea804c7cdeb3e0c3d17f47ebd) | 4 | 0/1 | 1/1 |
| electron | [electron/electron-quick-start-typescript](https://github.com/electron/electron-quick-start-typescript/tree/eb58abdbd1dd8cb0d2df9608fccf12ad989a189b) | 4 | 0/1 | 1/1 |
| flutter | [felangel/bloc](https://github.com/felangel/bloc/tree/57a02264a155b6146deffbce7c0f19a4d8b2bbb5/examples/flutter_shopping_cart) | 33 | 1/1 | 1/1 |
| flutter | [AppFlowy-IO/AppFlowy-Editor](https://github.com/AppFlowy-IO/AppFlowy-Editor/tree/81427fbf5bb9a744bf59d5559a1dd57c8902ecc6/example) | 37 | 0/1 | 1/1 |
| android | [android/architecture-samples](https://github.com/android/architecture-samples/tree/ee66e1526b84c026615df032c705842b7d2a521f) | 81 | 1/1 | 1/1 |
| android | [android/sunflower](https://github.com/android/sunflower/tree/2a357a31551bb53f3fe80382a9ce6d30bcc8b960) | 93 | 0/1 | 1/1 |
| ios | [nalexn/clean-architecture-swiftui](https://github.com/nalexn/clean-architecture-swiftui/tree/9eca97b8cfff96a14084b564b1fefd949c93d232) | 63 | 1/1 | 1/1 |
| ios | [twostraws/Unwrap](https://github.com/twostraws/Unwrap/tree/45db5188b02edf13cb8f4195551b8ddf18f3ca68) | 379 | 0/1 | 1/1 |
| rails | [basecamp/fizzy](https://github.com/basecamp/fizzy/tree/e1768522fab84f73d1c5877b3a0ad9667f9f7175) | 976 | 0/1 | 1/1 |
| rails | [rails/rails-contributors](https://github.com/rails/rails-contributors/tree/8a935966f7e7de4c06919619cfd32fd4a1c3a259) | 59 | 1/2 | 2/2 |
| django | [django/djangoproject.com](https://github.com/django/djangoproject.com/tree/b91ffed249451436fc291a2fc7f22e00ea2bebc1) | 294 | 1/2 | 2/2 |
| django | [django-oscar/django-oscar](https://github.com/django-oscar/django-oscar/tree/4890ee2a01465c6a4cf0b69302081606b1ee9eac) | 597 | 1/2 | 2/2 |

## Independent checks

**Catalog exercise.** For each app the runner copies available framework manifests into a temporary directory and seeds a small English catalog in the supported format. It selects the detected framework, prepares a German translation, writes a correct value, attempts a broken overwrite, compares file bytes, verifies a clean catalog and manually removes the argument to test detection. The upstream catalogs are untouched. This isolates the format adapter from pre-existing project issues. The four beta failures were the two Android and two Apple examples.

**Browser exercise.** Chromium loaded the pinned TodoMVC bundles at 375 × 812 with off-site requests blocked. React, Vue and Angular passed the input, edit instruction, one-item, two-item and clear-completed checks. A separate local Claude Code experiment used Wraith MCP to translate the React example into German. Both production builds compiled, the English text matched across seven snapshots, and the German version handled adding, editing, filtering, completing and clearing tasks. The untranslated shell prompted the HTML regression. The public framework runner uses no model. Other frameworks have source and seeded catalog evidence here, without an end-to-end runtime claim.

## Reproduce

Run from the repository root with Node 20 or newer and Git. The first benchmark run fetches pinned public sources into the ignored `eval/cache/frameworks` directory. It does not run application scripts or install application dependencies. The optional browser step executes the pinned TodoMVC bundles in Chromium.

```sh
npm ci
npm run build
npm test
npm run test:frameworks
# Optional browser checks after populating the cache
npm install --no-save --package-lock=false playwright
npx playwright install chromium
npm run test:frameworks:browser
```

To compare a second build, run `node eval/bench/frameworks.mjs /path/to/other/dist/index.js`. A failing regression returns a nonzero exit status. The tab-separated fields give framework, repository, scanned files, hardcoded strings, concatenations, matched assertions and total assertions. Source assertions run against the complete adapter output before CLI pagination. Network-independent regression fixtures run in the normal unit suite.

For release decisions, review dynamic and remote content in the running application. A hardcoded string can be intentional, and an exception excluded as developer text could still be shown by an error boundary. A catalog-only pass makes no claim about untranslated HTML, runtime text or fluency.
