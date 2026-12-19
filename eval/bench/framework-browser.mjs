// Optional follow-up to frameworks.mjs. Execute the pinned TodoMVC browser
// bundles only. Intercept local assets and block all external requests.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { detectProjectAdapter, ensureBootstrapped } from "../../dist/index.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const examples = JSON.parse(fs.readFileSync(new URL("./frameworks.json", import.meta.url), "utf8"));
ensureBootstrapped();
const browser = await chromium.launch();
try {
  for (const { repo, commit, app, framework } of examples.filter(e => e.repo === "tastejs/todomvc")) {
    const checkout = fileURLToPath(new URL(`../cache/frameworks/${repo}/${commit}/`, import.meta.url));
    const root = fs.realpathSync(path.join(checkout, app));
    const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
    assert.equal(git("rev-parse", "HEAD"), commit);
    assert.equal(git("status", "--porcelain", "--", "."), "");
    const dist = path.join(root, framework === "angular" ? "dist/browser" : "dist");
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://localhost" || route.request().method() !== "GET") return route.abort();
      const file = path.join(dist, url.pathname === "/" ? "index.html" : url.pathname);
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile() ||
          !fs.realpathSync(file).startsWith(dist + path.sep)) return route.abort();
      return route.fulfill({ path: file });
    });
    await page.goto("http://localhost/");
    const { adapter } = detectProjectAdapter(root);
    const scan = adapter.scanSource(root, { sourcePaths: ["."], ignore: ["dist", ".git", "node_modules"] });
    const copy = new Set(scan.hardcodedStrings.map(item => item.text));
    const input = page.locator(".new-todo");
    await input.waitFor();
    assert.ok(copy.has(await input.getAttribute("placeholder")));
    assert.ok(copy.has(await page.locator("footer.info p").first().innerText()));
    for (const [index, task] of ["First task", "Second task"].entries()) {
      await input.fill(task);
      await input.press("Enter");
      const word = index ? "items" : "item";
      await page.locator(".todo-count").filter({ hasText: new RegExp((index + 1) + "\\s+" + word + "\\b") }).waitFor();
      if (framework === "react") assert.ok(scan.concatenations.some(i => i.file.endsWith("/footer.jsx")));
      else assert.ok(copy.has(word));
    }
    await page.locator(".todo-list .toggle").first().check();
    const clear = page.locator(".clear-completed");
    assert.ok(copy.has((await clear.innerText()).trim()));
    await clear.click();
    await page.waitForFunction(() => document.querySelectorAll(".todo-list li").length === 1);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(framework, "passed");
  }
} finally {
  await browser.close();
}
