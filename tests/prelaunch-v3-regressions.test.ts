import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkGlossaryCompliance,
  detectProjectAdapter,
  findAffectedKeysForTerm,
  importGlossaryCsv,
  importGlossaryTbx,
  importMemoryTmx,
  initProject,
  matchGlossaryTerms,
  prepareQeReview,
  recordGlossaryTerm,
  runCheck,
  scanProject,
  WraithStore,
} from "../src/index.js";

const tmpDirs: string[] = [];
function makeTmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Pre-Launch v3 Discovered Reliability Regressions (REL-014 through REL-018)", () => {
  it("REL-014: glossary matching and change propagation ignore placeholder variable names like {{workspace}}", () => {
    const entries = [
      {
        term: "Workspace",
        doNotTranslate: false,
        caseSensitive: false,
        translations: { "es-MX": "Espacio de trabajo", ar: "مساحة العمل" },
        origin: "user" as const,
        updatedAt: new Date().toISOString(),
      },
    ];

    // Placeholder-only source string must NOT match "Workspace"
    const hits = matchGlossaryTerms("Your export for {{workspace}} is ready.", entries, "es-MX");
    expect(hits).toHaveLength(0);

    // Must NOT raise false glossary_inconsistency when target only preserves {{workspace}}
    const violations = checkGlossaryCompliance(
      "Your export for {{workspace}} is ready.",
      "Tu exportación para {{workspace}} está lista.",
      "es-MX",
      entries
    );
    expect(violations).toHaveLength(0);

    // Real prose occurrence MUST still match and enforce
    const realHits = matchGlossaryTerms("Open your Workspace {{workspace}}.", entries, "es-MX");
    expect(realHits).toHaveLength(1);
    const realViolations = checkGlossaryCompliance(
      "Open your Workspace {{workspace}}.",
      "Abre tu proyecto {{workspace}}.",
      "es-MX",
      entries
    );
    expect(realViolations.some((v) => v.code === "glossary_inconsistency")).toBe(true);

    // findAffectedKeysForTerm must ONLY flag keys with real prose "Workspace", not placeholder-only keys
    const sourceMap = new Map([
      ["nav.workspace_title", { value: "Workspace Overview" }],
      ["notifications.export_ready", { value: "Export for {{workspace}} is ready." }],
      ["sync.fetch", { value: "Download Snapshot for %{workspace} ({workspace})." }],
    ]);
    const affected = findAffectedKeysForTerm("Workspace", false, sourceMap, ["es-MX", "ar"]);
    expect(affected.map((a) => a.key)).toEqual(["nav.workspace_title"]);
  });

  it("REL-015: mid-project recordGlossaryTerm preserves human-verified and human-approved keys from auto-flagging", () => {
    const dir = makeTmp("wraith-rel015-");
    fs.mkdirSync(path.join(dir, "src", "locales", "en"), { recursive: true });
    fs.mkdirSync(path.join(dir, "src", "locales", "es-MX"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "rel015", dependencies: { react: "^19.0.0", "react-i18next": "^15.0.0" } })
    );
    fs.writeFileSync(
      path.join(dir, "src", "locales", "en", "common.json"),
      JSON.stringify({
        workspace_title: "Workspace Overview",
        workspace_banner: "Manage your Workspace security.",
        export_ready: "Export for {{workspace}} is ready.",
      })
    );
    fs.writeFileSync(
      path.join(dir, "src", "locales", "es-MX", "common.json"),
      JSON.stringify({
        workspace_title: "Resumen del Espacio de trabajo",
        workspace_banner: "Administra la seguridad de tu Espacio de trabajo.",
        export_ready: "La exportación para {{workspace}} está lista.",
      })
    );

    initProject({ rootDir: dir, sourceLocale: "en", targetLocales: ["es-MX"], framework: "react", localesPath: "src/locales" });
    const store = new WraithStore(dir);
    recordGlossaryTerm(dir, { term: "Workspace", translations: { "es-MX": "Espacio de trabajo" } });

    // Mark workspace_banner as human-approved in records + human-verified in qe-verdicts.json
    const records = store.readRecords();
    records.records["workspace_banner"] = {
      "es-MX": {
        sourceHash: "h1",
        contextFingerprint: "",
        translation: "Administra la seguridad de tu Espacio de trabajo.",
        updatedAt: new Date().toISOString(),
        origin: "human",
        reviewStatus: "approved",
      },
    };
    records.records["workspace_title"] = {
      "es-MX": {
        sourceHash: "h2",
        contextFingerprint: "",
        translation: "Resumen del Espacio de trabajo",
        updatedAt: new Date().toISOString(),
        origin: "agent",
        reviewStatus: "reviewed",
      },
    };
    store.writeRecords(records);

    // Mid-project update: Workspace -> Entorno de trabajo
    const res = recordGlossaryTerm(dir, {
      term: "Workspace",
      translations: { "es-MX": "Entorno de trabajo" },
    });

    // Only workspace_title should be flagged; export_ready ignored (REL-014); workspace_banner preserved (REL-015)
    expect(res.affectedKeys.map((a) => a.key)).toEqual(["workspace_banner", "workspace_title"]);
    expect(res.flaggedRecords).toBe(1);
    expect(res.skippedHumanVerified).toEqual([{ key: "workspace_banner", locale: "es-MX" }]);

    const updatedRecs = store.readRecords();
    expect(updatedRecs.records["workspace_title"]["es-MX"].reviewStatus).toBe("flagged");
    expect(updatedRecs.records["workspace_banner"]["es-MX"].reviewStatus).toBe("approved");
  });

  it("REL-016: CSV and TBX importers preserve prohibited alternatives and check flags prohibited terms deterministically", () => {
    const dir = makeTmp("wraith-rel016-");
    fs.mkdirSync(path.join(dir, "src", "locales", "en"), { recursive: true });
    fs.mkdirSync(path.join(dir, "src", "locales", "es-MX"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "rel016", dependencies: { react: "^19.0.0", "react-i18next": "^15.0.0" } })
    );
    fs.writeFileSync(
      path.join(dir, "src", "locales", "en", "common.json"),
      JSON.stringify({
        ws_bad: "Open your Workspace",
        bc_bad: "Review your Billing cycle",
      })
    );
    fs.writeFileSync(
      path.join(dir, "src", "locales", "es-MX", "common.json"),
      JSON.stringify({
        ws_bad: "Abre tu Área de trabajo",
        bc_bad: "Revisa tu Periodo de cobro",
      })
    );
    fs.writeFileSync(
      path.join(dir, "glossary.csv"),
      `term,doNotTranslate,es-MX,prohibited:es-MX,notes\nWorkspace,false,Espacio de trabajo,"Área de trabajo;Zona laboral",Use Espacio de trabajo\n`
    );
    fs.writeFileSync(
      path.join(dir, "termbase.tbx"),
      `<?xml version="1.0" encoding="UTF-8"?>
<martif type="TBX-Basic" xml:lang="en"><text><body>
  <termEntry id="te1">
    <langSet xml:lang="en"><tig><term>Billing cycle</term></tig></langSet>
    <langSet xml:lang="es-MX">
      <tig><term>Ciclo de facturación</term><termNote type="administrativeStatus">preferredTerm-admn-sts</termNote></tig>
      <tig><term>Periodo de cobro</term><termNote type="administrativeStatus">deprecatedTerm-admn-sts</termNote></tig>
    </langSet>
  </termEntry>
</body></text></martif>`
    );

    initProject({ rootDir: dir, sourceLocale: "en", targetLocales: ["es-MX"], framework: "react", localesPath: "src/locales" });
    importGlossaryCsv(dir, "glossary.csv");
    importGlossaryTbx(dir, "termbase.tbx");

    const store = new WraithStore(dir);
    const gloss = store.readGlossary();
    const ws = gloss.entries.find((e) => e.term === "Workspace");
    const bc = gloss.entries.find((e) => e.term === "Billing cycle");
    expect(ws?.prohibited?.["es-MX"]).toEqual(["Área de trabajo", "Zona laboral"]);
    expect(bc?.translations["es-MX"]).toBe("Ciclo de facturación");
    expect(bc?.prohibited?.["es-MX"]).toEqual(["Periodo de cobro"]);

    const chk = runCheck({ rootDir: dir });
    const msgs = chk.issues.items.map((i) => i.message);
    expect(msgs.some((m) => m.includes('Prohibited term "Área de trabajo"'))).toBe(true);
    expect(msgs.some((m) => m.includes('Prohibited term "Periodo de cobro"'))).toBe(true);
  });

  it("REL-017: prepareQeReview surfaces high-similarity imported/human TM evidence and prohibited terms", () => {
    const dir = makeTmp("wraith-rel017-");
    fs.mkdirSync(path.join(dir, "src", "locales", "en"), { recursive: true });
    fs.mkdirSync(path.join(dir, "src", "locales", "es-MX"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "rel017", dependencies: { react: "^19.0.0", "react-i18next": "^15.0.0" } })
    );
    fs.writeFileSync(
      path.join(dir, "src", "locales", "en", "common.json"),
      JSON.stringify({ backup_off: "Disable automatic backups for your Workspace." })
    );
    fs.writeFileSync(
      path.join(dir, "src", "locales", "es-MX", "common.json"),
      JSON.stringify({ backup_off: "Activa las copias de seguridad automáticas para tu Espacio de trabajo." })
    );
    fs.writeFileSync(
      path.join(dir, "memory.tmx"),
      `<?xml version="1.0" encoding="UTF-8"?><tmx version="1.4"><header srclang="en"/><body>
        <tu><tuv xml:lang="en"><seg>Enable automatic backups for your Workspace.</seg></tuv>
            <tuv xml:lang="es-MX"><seg>Activa las copias de seguridad automáticas para tu Espacio de trabajo.</seg></tuv></tu>
      </body></tmx>`
    );

    initProject({ rootDir: dir, sourceLocale: "en", targetLocales: ["es-MX"], framework: "react", localesPath: "src/locales" });
    new WraithStore(dir).upsertGlossaryEntry({
      term: "Workspace",
      translations: { "es-MX": "Espacio de trabajo" },
      prohibited: { "es-MX": ["Área de trabajo"] },
      origin: "imported",
    });
    importMemoryTmx(dir, "memory.tmx");
    scanProject({ rootDir: dir });

    const qe = prepareQeReview({ rootDir: dir, scope: "all", locales: ["es-MX"], write: false });
    const item = qe.tasks.flatMap((t) => t.strings).find((s) => s.key === "backup_off");
    expect(item).toBeDefined();
    expect(item?.tmEvidence?.length).toBeGreaterThan(0);
    expect(item?.tmEvidence?.[0].source).toContain("Enable automatic backups");
    expect(item?.termBase?.[0].prohibited).toEqual(["Área de trabajo"]);
  });

  it("REL-018: SvelteKit adapter auto-discovers catalogs under src/lib/i18n/locales/", () => {
    const dir = makeTmp("wraith-rel018-");
    fs.mkdirSync(path.join(dir, "src", "lib", "i18n", "locales"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "crag-like", devDependencies: { "@sveltejs/kit": "^2.0.0", svelte: "^5.0.0" } })
    );
    fs.writeFileSync(path.join(dir, "src", "lib", "i18n", "locales", "en.json"), JSON.stringify({ title: "Logbook" }));
    fs.writeFileSync(path.join(dir, "src", "lib", "i18n", "locales", "es-MX.json"), JSON.stringify({ title: "Bitácora" }));

    const { detection } = detectProjectAdapter(dir);
    expect(detection.framework).toBe("sveltekit");
    expect(Object.keys(detection.localeFiles).sort()).toEqual(["en", "es-MX"]);
  });
});
