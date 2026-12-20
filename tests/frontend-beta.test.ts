import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { init, nextIntlPkg, project } from "../dev/audit/helpers.js";
import { applyTranslations, importExistingLocales, runCheck, scanProject } from "../src/index.js";

it.each(["@ngx-translate/core", "@jsverse/transloco"])("Angular JSON workflow with %s", lib => {
  const pipe = lib === "@ngx-translate/core" ? "translate" : "transloco";
  const rootDir = project({
    "package.json": JSON.stringify({ dependencies: { "@angular/core": "*", [lib]: "*" } }),
    "public/i18n/en.json": JSON.stringify({ welcome: "Hello {{name}}", action: "Save" }),
    "src/home.html": `<!-- Hidden --><h1>{{ 'welcome' | ${pipe} }}</h1><input placeholder="Your email">`,
    "src/button.ts": `@Component({template: "<button>{{ 'action' | ${pipe} }}</button>"}) export class Save {}`,
  });
  init(rootDir, ["de"]);
  const scan = scanProject({ rootDir });
  expect(scan.framework).toBe("angular");
  expect(scan.filesScanned).toBe(2);
  expect(scan.counts.trackedKeys).toBe(2);
  expect(scan.hardcodedStrings.items.map(i => i.text)).toEqual(["Your email"]);
  const apply = (value: string) => applyTranslations({ rootDir, targetLocale: "de", translations: [{ key: "welcome", value }] });
  expect(apply("Hallo").errors[0]?.code).toBe("placeholder_mismatch");
  expect(apply("Hallo {{name}}").ok).toBe(true);
  expect(applyTranslations({ rootDir, targetLocale: "de", translations: [{ key: "action", value: "Speichern" }] }).ok).toBe(true);
  expect(JSON.parse(fs.readFileSync(path.join(rootDir, "public/i18n/de.json"), "utf8")).action).toBe("Speichern");
  fs.writeFileSync(path.join(rootDir, "src/home.html"), `<h1>{{ 'welcome' | ${pipe} }}</h1>`);
  expect(runCheck({ rootDir }).outcome).toBe("PASS");
});

it("refuses a clean verdict on Angular native XLIFF without JSON", () => {
  const rootDir = project({ "angular.json": "{}", "src/home.html": "<p>{{message}}</p>", "src/messages.xlf": "<xliff/>" });
  init(rootDir, ["fr"]);
  expect(runCheck({ rootDir }).outcome).toBe("INCONCLUSIVE");
});

it("aggregates both apps and paginates only after combining results", () => {
  const files: Record<string,string> = {};
  for (const app of ["docs", "admin"]) {
    const base = "apps/" + app;
    files[base + "/package.json"] = nextIntlPkg;
    files[base + "/src/Home.tsx"] = "export default function Home(){return <h1>{t('title')}</h1>}";
    files[base + "/messages/en.json"] = '{"title":"Home"}';
    files[base + "/messages/de.json"] = '{"title":"Startseite"}';
  }
  const rootDir = project(files);
  init(rootDir, ["de"]);
  expect(runCheck({ rootDir })).toMatchObject({ outcome: "PASS", totalSourceKeys: 2, coverage: { filesScanned: 2 } });
  fs.writeFileSync(path.join(rootDir, "apps/docs/messages/de.json"), "{}");
  expect(runCheck({ rootDir, limit: 1 }).issues.items).toEqual(expect.arrayContaining([expect.objectContaining({ code: "missing_key", severity: "warning" })]));
  expect(runCheck({ gate: "strict", rootDir, limit: 1 }).outcome).toBe("FAIL");
  const check = runCheck({ gate: "strict", rootDir, limit: 1 });
  expect(check.outcome).toBe("FAIL");
  expect(check.issues.items[0].message).toContain("apps/docs");
  expect(fs.existsSync(path.join(rootDir, "apps/docs/.wraith"))).toBe(false);
});

it("warns before a manual key has a baseline and detects subsequent changes after import", () => {
  const rootDir = project({ "package.json": nextIntlPkg, "messages/en.json": "{}", "messages/de.json": "{}", "src/Home.tsx": "export const Home = () => <p>{t('title')}</p>" });
  init(rootDir, ["de"]);
  const write = (locale: string, title: string) => fs.writeFileSync(path.join(rootDir, "messages", locale + ".json"), JSON.stringify({ title }));
  write("en", "Home");
  write("de", "Startseite");
  expect(runCheck({ rootDir }).countsByCode.missing_baseline).toBe(1);
  importExistingLocales(rootDir);
  expect(runCheck({ rootDir }).countsByCode.missing_baseline).toBeUndefined();
  write("en", "Account");
  expect(runCheck({ rootDir }).countsByCode.stale_source).toBe(1);
});

it("preserves custom MCP launch settings and rejects malformed project configurations", async () => {
  const { planMcpConfig } = await import("../src/core/onboarding.js");
  for (const data of ['{"mcpServers":{"wraith":{"command":"custom"}}}', '{"mcpServers":[]}', 'invalid']) {
    const dir = project({ ".mcp.json": data });
    expect(() => planMcpConfig(dir)).toThrow();
    expect(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8")).toBe(data);
  }
});

it("uses strict plural selection inside each workspace app", () => {
  const files: Record<string,string> = {};
  for (const app of ["docs", "admin"]) {
    const base = "apps/" + app;
    files[base + "/package.json"] = nextIntlPkg;
    files[base + "/src/Home.tsx"] = "export default function Home(){return <h1>{t('days')}</h1>}";
    files[base + "/messages/en.json"] = '{"days":"{n, plural, one {one day} other {# days}}"}';
    files[base + "/messages/fr.json"] = '{"days":"{n, plural, one {un jour} other {# jours}}"}';
  }
  const rootDir = project(files);
  init(rootDir, ["fr"]);
  expect(runCheck({rootDir}).outcome).toBe("PASS");
  expect(runCheck({rootDir,strictRules:true})).toMatchObject({outcome:"FAIL",countsByCode:{placeholder_mismatch:2}});
});
