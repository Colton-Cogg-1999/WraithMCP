import { expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listAdapters, runCheck, scanJsTsFile } from "../src/index.js";

function scan(adapterId: string, file: string, code: string | Buffer) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-field-"));
  try {
    fs.writeFileSync(path.join(root, file), code);
    const adapter = listAdapters().find(a => a.id === adapterId)!;
    const result = adapter.scanSource(root, { sourcePaths: ["."], ignore: [] });
    return { ...result, texts: result.hardcodedStrings.map(item => item.text) };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

it.each(["react-nextjs", "electron", "vue-nuxt"])("finds HTML outside the mounted %s app", id => {
  const result = scan(id, "index.html", `<!doctype html><title>Reading room</title>
    <div id="app"></div><footer>Read <a href="/">the guide</a> before starting.</footer>
    <img alt="Book &amp; pen"><script>const hidden = "not copy"</script>
    <!-- ignore me --><style>body{color:green}</style><code>npm run test</code>`);
  expect(result.texts).toEqual(["Reading room", "Read", "the guide", "before starting.", "Book & pen"]);
});

it("blocks a clean React catalog when visible shell text remains", () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-shell-"));
  try {
    fs.writeFileSync(path.join(rootDir, "package.json"), '{"dependencies":{"react":"19"}}');
    fs.writeFileSync(path.join(rootDir, "index.html"), "<main id='app'></main><footer>Edit a card</footer>");
    fs.mkdirSync(path.join(rootDir, "locales"));
    fs.writeFileSync(path.join(rootDir, "locales/en.json"), '{"save":"Save"}');
    fs.writeFileSync(path.join(rootDir, "locales/de.json"), '{"save":"Speichern"}');
    expect(runCheck({ rootDir }).issues.items).toEqual(expect.arrayContaining([expect.objectContaining({ code: "hardcoded_string", severity: "warning" })]));
    expect(runCheck({ gate: "strict", rootDir }).outcome).toBe("FAIL");
    const result = runCheck({ gate: "strict", rootDir });
    expect(result.outcome).toBe("FAIL");
    expect(result.countsByCode.hardcoded_string).toBe(1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

it("preserves visible Next.js templates and excludes annotated GraphQL documents", () => {
  const result = scanJsTsFile("app.tsx", "app.tsx", [
    'const q = /* GraphQL */ `query List { items { ...Row } } ${row}`;',
    'const banner = <p>{`Welcome back ${name}`}</p>;',
  ].join("\n"));
  expect(result.concatenations.map(i => i.line)).toEqual([2]);
});

it("finds navigation, toast actions and runtime DOM copy without treating identifiers as labels", () => {
  const result = scan("vue-nuxt", "layout.vue", `<script setup>
    const items = computed(() => [{ label: "Our plans", to: "/plans" }])
    toast.add({ title: "Allow cookies?", actions: [{label: "Accept all"}] })
    const internal = { label: "Hidden key" }
    node.textContent = open ? "Collapse" : "Expand"
    const textSize = { md: "text-base" }
  </script><template><nav :items="items"/></template>`);
  expect(result.texts).toEqual(["Our plans", "Allow cookies?", "Accept all", "Collapse", "Expand"]);
});

it.each([
  ["angular", "view.html", "{{ choice === 'hidden' ? 'Day' : 'Night' }}"],
  ["vue-nuxt", "view.vue", "<template>{{ choice === 'hidden' ? 'Day' : 'Night' }}</template>"],
  ["sveltekit", "view.svelte", "<div class={on ? 'green' : 'red'}>{choice === 'hidden' ? 'Day' : 'Night'}</div>"],
])("finds only displayed branches in %s", (id, file, markup) => {
  expect(scan(id, file, markup).texts).toEqual(["Day", "Night"]);
});

it("checks each and await fallback branches in Svelte", () => {
  const result = scan("sveltekit", "view.svelte",
    "{#each rows as row}{row}{:else}No results{/each}{#await task}Waiting{:then result}Ready{:catch err}Failed{/await}");
  expect(result.texts).toEqual(["No results", "Waiting", "Ready", "Failed"]);
});

it.each([
  ["sveltekit", "page.svelte", "{#if broken}"],
  ["vue-nuxt", "page.vue", "<template><p>Missing close</template>"],
  ["astro", "page.astro", "---\nconst = ;\n---\n<div/>"],
  ["electron", "page.js", "const = ;"],
])("reports damaged %s sources", (id, file, code) => {
  expect(scan(id, file, code).parseFailures?.[0].file).toBe(file);
});

it("distinguishes Astro control flow, entities, dynamic props and visible sibling text", () => {
  const result = scan("astro", "page.astro", [
    "---", "if (off) return Astro.redirect('/')", "---",
    "<div>{ready && (<p>First sentence</p>)}</div>",
    '<img alt={name} src="/image"><span>&raquo;</span><span>Second sentence</span>',
    '<a href={home} aria-label="Return home">Start here</a>',
    '<script>const label = "Saved"; node.innerText = label</script>',
    '<script type="application/ld+json">{"name":"schema"}</script>',
  ].join("\n"));
  expect(result.parseFailures).toEqual([]);
  expect(result.texts.sort()).toEqual(["First sentence", "Return home", "Saved", "Second sentence", "Start here"]);
  expect(result.hardcodedStrings.find(i => i.text === "Saved")?.line).toBe(7);
});

it("recognizes Compose accessibility descriptions and resource references", () => {
  const result = scan("android", "View.kt", 'Text(text = "Sync now")\nIcon(x, contentDescription = "Open gallery")\nText(stringResource(R.string.heading))');
  expect(result.texts).toEqual(["Sync now", "Open gallery"]);
  expect(result.usageByKey.heading).toHaveLength(1);
});

it("counts SwiftUI navigation and input localization keys", () => {
  const result = scan("ios", "View.swift", 'NavigationLink("Overview", value: row)\nTextField("User", text: $user)');
  expect(Object.keys(result.usageByKey)).toEqual(["Overview", "User"]);
});

it("includes Flutter input hints without consuming dynamic strings", () => {
  const result = scan("flutter", "view.dart", `InputDecoration(hintText: "What's next?", labelText: 'Task', errorText: '$error')`);
  expect(result.texts).toEqual(["What's next?", "Task"]);
});

it.each([["rails", "view.html.erb"], ["django", "view.html"]])("decodes HTML entities in %s", (id, file) => {
  expect(scan(id, file, "<i>&mdash;</i><p>Tea &amp; coffee</p>").texts).toEqual(["Tea & coffee"]);
});

it("reads Rails helper options at the correct source line", () => {
  const result = scan("rails", "view.html.erb", '<%= f.text_field :name,\n placeholder: "Your name" %>');
  expect(result.hardcodedStrings).toMatchObject([{ line: 2, text: "Your name" }]);
});

it("keeps paths relative to a project reached through an alias", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-alias-"));
  try {
    const project = path.join(root, "project");
    const alias = path.join(root, "alias");
    fs.mkdirSync(project);
    fs.symlinkSync(project, alias, "junction");
    fs.writeFileSync(path.join(project, "view.vue"), "<template><button>Retry</button></template>");
    const result = listAdapters().find(a => a.id === "vue-nuxt")!.scanSource(alias, { sourcePaths: ["."], ignore: [] });
    expect(result.hardcodedStrings[0].file).toBe("view.vue");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("reads TypeScript assertions and UTF-16 files without hiding syntax errors", () => {
  expect(scan("vue-nuxt", "state.ts", "const ids = <number[]>[]").parseFailures).toEqual([]);
  expect(scan("react-nextjs", "page.ts", "const broken = ;").parseFailures).toHaveLength(1);
  const data = Buffer.from("\uFEFFalert('Welcome back')", "utf16le");
  for (const bytes of [data, Buffer.from(data).swap16()]) {
    expect(scan("react-nextjs", "data.ts", bytes).texts).toEqual(["Welcome back"]);
  }
});

it("finds Vue form messages and nested menu labels while ignoring unbound objects", () => {
  const result = scan("vue-nuxt", "view.vue", `<script setup lang="ts">
    const rules = { user: [{ required: true, message: "请输入用户名", trigger: "blur" }] }
    const columns = [{ label: "About us", children: [{ label: "Visit us" }] }]
    const data = { message: "Internal", label: "Identifier" }
  </script><template><Menu :columns="columns"/><Form :rules="rules"/></template>`);
  expect(result.texts).toEqual(["请输入用户名", "About us", "Visit us"]);
});

it("does not treat native Angular i18n blocks as raw prose", () => {
  const result = scan("angular", "view.html",
    '<div i18n>{state, select, ok {Ready} other {Waiting}}</div><button>Continue</button>');
  expect(result.texts).toEqual(["Continue"]);
});
