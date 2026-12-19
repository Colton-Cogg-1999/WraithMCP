import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { initProject, runCheck } from "../src/index.js";

const roots: string[] = [];
afterEach(() => {
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function project(values: Record<string, string>) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-content-"));
  roots.push(rootDir);
  fs.mkdirSync(path.join(rootDir, "messages"));
  fs.writeFileSync(path.join(rootDir, "package.json"), JSON.stringify({ dependencies: { next: "15", "next-intl": "4" } }));
  fs.writeFileSync(path.join(rootDir, "page.tsx"), "export default () => <main/>");
  const file = (locale: string) => path.join(rootDir, "messages", locale + ".json");
  fs.writeFileSync(file("en"), JSON.stringify(Object.fromEntries(Object.keys(values).map(k => [k, "Text"]))));
  fs.writeFileSync(file("de"), JSON.stringify(values));
  initProject({ rootDir, targetLocales: ["de"] });
  return rootDir;
}

it("warns on likely encoding damage while retaining legitimate accented text", () => {
  const rootDir = project({ cafe: "CafÃ©", punctuation: "SchÃ¶n â€“ danke", clean: "Café für Ângela", dash: "Hallo â€“ Welt" });
  const result = runCheck({ rootDir });
  const hits = result.issues.items.filter(x => x.code === "mojibake");
  expect(hits.map(x => x.key).sort()).toEqual(["cafe", "dash", "punctuation"]);
  expect(hits.every(x => x.severity === "warning")).toBe(true);
  expect(result.outcome).toBe("PASS");
  expect(runCheck({ rootDir, strictRules: true }).outcome).toBe("FAIL");
});

it("warns on twice-escaped HTML and leaves ordinary entities alone", () => {
  const rootDir = project({
    named: "Fisch &amp;amp; Chips",
    numeric: "Links &amp;#8594; rechts",
    hex: "A &amp;#x2022; B",
    spaces: "Erste&amp;nbsp;Seite",
    clean: "Links &amp; rechts &#187; &lt;OK&gt;",
  });
  const result = runCheck({ rootDir });
  const hits = result.issues.items.filter(x => x.code === "double_escaped");
  expect(hits.map(x => x.key).sort()).toEqual(["hex", "named", "numeric", "spaces"]);
  expect(hits.every(x => x.severity === "warning")).toBe(true);
  expect(result.outcome).toBe("PASS");
  expect(runCheck({ rootDir, strictRules: true }).outcome).toBe("FAIL");
});
