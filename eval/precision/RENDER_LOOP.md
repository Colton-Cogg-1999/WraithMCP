# Rendered localization review

The experimental branch parks the three discovery changes from the [earlier replay](BETA5.md). It keeps the Polygo attribution and reports numeric omissions as warnings on normal checks. Strict rules enforce both the count rule and prior CLDR checks. Required categories and ordinary placeholder names still block. Write validation is independent and can refuse an unsafe count omission.

## Reproduce a review

Run Playwright and Chromium in a development checkout. Start from a site with an English catalog. Generate a separate test catalog and load it through the app's own locale selector. The site must be able to load the generated locale. Wraith cannot install a universal router or language switcher.

```sh
wraith pseudo --locale en-x-pseudo
wraith leftovers --url http://localhost:3000 --routes /,/signup --locale-param lang --json
```

Use the app's actual port, pages and parameter. The default parameter is `locale`. Keep the pseudo catalog among configured target locales for this test copy, or remove test-only files and imports before checking the normal deliverable. A generated catalog left outside configured targets can produce INCONCLUSIVE. Do not disable coverage checks.

The browser scrolls each local page and captures a 1280-pixel-wide screenshot under `.wraith/leftovers/`. Use non-sensitive test data. Off-origin requests are blocked. A trace marker in a rendered message tells Wraith the app loaded that key from the pseudo catalog. Text without a marker goes on the review list. A source file and line are hints based on literal matches. Review each candidate and repeat after fixes. Exit 0 means no unmarked text was found in the captured views, 1 means candidates need review, and 2 means a page could not be verified. This does not test meaning, text in images, hidden dialogs or every responsive state. A page with no visible markers cannot pass.

## Four-site experiment

Claude Code used the installed beta.4 MCP server to wire and translate the requested pages into German, with an English source catalog and a test locale switch. A second pass used the new development CLI's report. No review edits were needed on the page with no candidates. The same app was rendered before and after review. This is a paired follow-up, not a randomized trial.

| App | Routes | German text items | Exact English matches before / after | Unmarked occurrences |
|---|---|---:|---:|---:|
| TailAdmin | /signin, /signup | 41 | 1 / 1 | 0 |
| mvasigh SvelteKit blog | /, /posts/welcome-to-my-blog | 40 | 16 / 16 | 8 |
| MekuHQ Convertly | /, /not-here | 215 | 45 / 45 | 33 |
| Adrijan-Petek crypto site | / | 49 | 12 / 12 | 5 |

The comparison counts visible text nodes and control labels containing letters, with whitespace normalized. Each German item is matched against English text on the same route. An identical name, date-independent label or shared term can be intentional. We found no clear untranslated instructions or sentences in the captured views. No improvement was measured. Translated catalogs may still contain untranslated values. Pseudo markers prove wiring only.

All four apps built. The Vue catalog gate flagged chart callbacks for sales and revenue outside the two auth routes. The callback returns inline English chart labels. We left those findings intact. A separate control inserted one hardcoded English label in each app. All four were found on the right route and traced to the correct file and line. Use `node eval/bench/leftovers.mjs` after building to test missing labels, scrolling, HTTP failure and screenshots on a synthetic page.
