import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { scanProject } from "../src/index.js";

function scan(files: Record<string, string>, framework = "vue") {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-discovery-"));
  try {
    fs.writeFileSync(path.join(rootDir, "package.json"), JSON.stringify({ dependencies: { [framework]: "*" } }));
    for (const [file, source] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(rootDir, file)), { recursive: true });
      fs.writeFileSync(path.join(rootDir, file), source);
    }
    return scanProject({ rootDir, saveUsage: false }).hardcodedStrings.items.map(item => item.text);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
}

it("finds Vue field help and static option labels without treating values as labels", () => {
  const text = scan({ "src/Form.vue": `<template>
    <FormField help="Use your work address" :options="{ post: 'By mail', other: current }" />
    <Select :options="[{ label: 'Home delivery', value: 'Internal code' }]" />
    <Widget :settings="{ other: 'Configuration only' }" />
  </template>` });
  expect(text.sort()).toEqual(["By mail", "Home delivery", "Use your work address"]);
});

it("recognizes grouped navigation and explicit logout actions without scanning unrelated labels", () => {
  const text = scan({ "src/menuSide.js": `export default [
    {label:"Team space", menu:[{label:"Team invites",icon:mail}]},
    {label:"Leave account", isLogout:true}
  ]`, "src/misc.js": 'export default [{label:"Backend field", icon:icon}]' });
  expect(text.sort()).toEqual(["Leave account", "Team invites", "Team space"]);
});

it("finds SvelteKit site copy and routed titles but excludes URLs and private config", () => {
  const text = scan({ "src/lib/config.ts": `
    export const siteTitle = "Green acres", siteDescription = "Visit the farm";
    const siteAuthor = "Do not show";
    export const siteURL = "example.test";
    export const navItems = [{ title: "The farm shop", route: "/shop" }];
  ` }, "@sveltejs/kit");
  expect(text.sort()).toEqual(["Green acres", "The farm shop", "Visit the farm"]);
});
