import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, expect, it } from "vitest";
import {
  createWraithMcpServer, importGlossaryCsv, importGlossaryTbx, initProject,
  lookupMemory, recordGlossaryTerm, runCheck, runTmsExport, WraithStore,
} from "../src/index.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function project() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-terms-"));
  dirs.push(rootDir);
  fs.writeFileSync(path.join(rootDir, "package.json"), JSON.stringify({ dependencies: { "react-i18next": "^15" } }));
  for (const [locale, title] of Object.entries({ en: "Workspace", de: "Bereich", fr: "Bureau", "en-GB": "Office" })) {
    const dir = path.join(rootDir, "src/locales", locale);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "common.json"), JSON.stringify({ title }));
  }
  initProject({ rootDir, sourceLocale: "en", targetLocales: ["de", "fr", "en-GB"], framework: "react", localesPath: "src/locales" });
  return rootDir;
}

it("sets, looks up and clears locale-specific restrictions through MCP", async () => {
  const root = project();
  const server = createWraithMcpServer({ rootDir: root });
  const client = new Client({ name: "terms", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  const set = (prohibited: Record<string, string[]>) => client.callTool({
    name: "memory", arguments: { operation: { action: "set_glossary", term: "Workspace", prohibited } },
  });
  try {
    expect((await set({ fr: ["Bureau"] })).isError).toBeFalsy();
    expect(lookupMemory(root, { query: "Work", targetLocale: "fr" }).glossaryHits[0].prohibitedTerms).toEqual(["Bureau"]);
    const records = new WraithStore(root).readRecords().records.title;
    expect(records.fr.reviewStatus).toBe("flagged");
    expect(records.de.reviewStatus).not.toBe("flagged");
    expect(records["en-GB"].reviewStatus).not.toBe("flagged");
    expect((await set({ fr: ["  "] })).isError).toBe(true);
    expect((await set({ fr: [] })).isError).toBeFalsy();
    expect(lookupMemory(root, { query: "Workspace", targetLocale: "fr" }).glossaryHits[0].prohibitedTerms).toBeUndefined();
  } finally {
    await client.close();
    await server.close();
  }
});

it("propagates a mixed update to the union of affected locales", () => {
  const result = recordGlossaryTerm(project(), {
    term: "Workspace", translations: { de: "Arbeitsbereich" }, prohibited: { fr: ["Bureau"] },
  });
  expect(result.affectedKeys[0].locales.sort()).toEqual(["de", "fr"]);
});

it.each(["xliff12", "xliff2"] as const)("preserves terminology across %s and TBX handoff", (format) => {
  const rootDir = project();
  const dest = project();
  const prohibited = { de: ["Büro & Co", "<Alt>"], fr: ["Bureau"], "en-GB": ["Office"] };
  recordGlossaryTerm(rootDir, { term: "Workspace", translations: { de: "Bereich" }, prohibited });
  runTmsExport({ rootDir, format, outDir: "bundle", includeGlossary: true });
  const read = (locale: string) => fs.readFileSync(path.join(rootDir, "bundle", locale + (format === "xliff2" ? ".xliff" : ".xlf")), "utf8");
  expect(read("de")).toContain("Büro &amp; Co");
  expect(read("de")).toContain("&lt;Alt&gt;");
  expect(read("fr")).not.toContain("Büro");
  if (format === "xliff12") expect(read("source")).not.toContain("Büro");
  fs.copyFileSync(path.join(rootDir, "bundle/glossary.tbx"), path.join(dest, "terms.tbx"));
  expect(importGlossaryTbx(dest, "terms.tbx").localesDetected).toEqual(["de", "en-GB", "fr"]);
  expect(new WraithStore(dest).readGlossary().entries[0]).toMatchObject({ prohibited, translations: { de: "Bereich" } });
  const issues = runCheck({ rootDir: dest }).issues.items.filter(i => i.message.includes("Prohibited term"));
  expect(issues).toHaveLength(2);
});

it("keeps a ban without a preferred translation distinct from a do-not-translate rule", () => {
  const rootDir = project();
  fs.writeFileSync(path.join(rootDir, "terms.csv"), "term,prohibited:fr\nWorkspace,Bureau\n");
  expect(importGlossaryCsv(rootDir, "terms.csv").localesDetected).toEqual(["fr"]);
  runTmsExport({ rootDir, includeGlossary: true, outDir: "bundle" });
  const dest = project();
  fs.copyFileSync(path.join(rootDir, "bundle/glossary.tbx"), path.join(dest, "terms.tbx"));
  importGlossaryTbx(dest, "terms.tbx");
  expect(new WraithStore(dest).readGlossary().entries[0]).toMatchObject({ doNotTranslate: false, prohibited: { fr: ["Bureau"] } });
  expect(runCheck({ rootDir: dest }).issues.items.some(i => i.code === "dnt_violation")).toBe(false);
});

it("reads TBX 3 language sections and preserves source-only brand rules", () => {
  const root = project();
  fs.writeFileSync(path.join(root, "terms.tbx"), `<tbx><text><body>
    <conceptEntry id="a">
      <langSec xml:lang="en"><termSec><term>Workspace</term></termSec></langSec>
      <langSec xml:lang="fr"><termSec><term>Bureau</term>
        <termNote type="administrativeStatus">deprecatedTerm-admn-sts</termNote>
      </termSec></langSec>
    </conceptEntry>
    <conceptEntry id="b"><langSec xml:lang="en"><termSec><term>Acme</term></termSec></langSec></conceptEntry>
  </body></text></tbx>`);
  expect(importGlossaryTbx(root, "terms.tbx").glossaryImported).toBe(2);
  expect(new WraithStore(root).readGlossary().entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ term: "Workspace", prohibited: { fr: ["Bureau"] }, doNotTranslate: false }),
    expect.objectContaining({ term: "Acme", doNotTranslate: true }),
  ]));
});

it("does not turn a cleared restriction into a brand lock after export", () => {
  const rootDir = project();
  recordGlossaryTerm(rootDir, { term: "Workspace", prohibited: { fr: ["Bureau"] } });
  recordGlossaryTerm(rootDir, { term: "Workspace", prohibited: { fr: [] } });
  recordGlossaryTerm(rootDir, { term: "Acme", doNotTranslate: true, notes: "Brand" });
  runTmsExport({ rootDir, includeGlossary: true, outDir: "bundle" });
  const dest = project();
  fs.copyFileSync(path.join(rootDir, "bundle/glossary.tbx"), path.join(dest, "terms.tbx"));
  importGlossaryTbx(dest, "terms.tbx");
  expect(new WraithStore(dest).readGlossary().entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ term: "Workspace", doNotTranslate: false }),
    expect.objectContaining({ term: "Acme", doNotTranslate: true, notes: "Brand" }),
  ]));
});
