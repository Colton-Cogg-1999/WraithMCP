import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runCheck } from "../../../src/index.js";
import { init, nextIntlPkg, project } from "../../audit/helpers.js";

const REPO = path.resolve(__dirname, "../../..");
const verdict = (dir: string) => {
  const r = runCheck({ rootDir: dir, limit: 50 });
  return { outcome: r.outcome, errors: r.errorCount, codes: r.countsByCode, reasons: r.inconclusiveReasons, files: (r as any).coverage?.filesScanned };
};
const cli = (dir: string, ...args: string[]) =>
  spawnSync(process.execPath, [path.join(REPO, "node_modules/tsx/dist/cli.mjs"), path.join(REPO, "src/bin.ts"), ...args], { cwd: dir, encoding: "utf8" });
const cliExit = (dir: string) => cli(dir, "check").status;

const cleanNext = {
  "package.json": nextIntlPkg,
  "messages/en.json": JSON.stringify({ home: { title: "Welcome", cta: "Get started" } }, null, 2) + "\n",
  "messages/de.json": JSON.stringify({ home: { title: "Willkommen", cta: "Los geht's" } }, null, 2) + "\n",
  "src/app/page.tsx": `import { useTranslations } from "next-intl";
export default function Page() { const t = useTranslations("home"); return <main><h1>{t("title")}</h1><a href="/start">{t("cta")}</a></main>; }`,
};

describe("V. PASS / FAIL / INCONCLUSIVE on previously unseen repositories", () => {
  it("V1 a genuinely clean, fully translated Next.js app is PASS (exit 0)", () => {
    const dir = project(cleanNext);
    init(dir, ["de"]);
    const v = verdict(dir);
    console.log(`[V1] ${JSON.stringify(v)}`);
    expect(v.outcome).toBe("PASS");
    expect(cliExit(dir)).toBe(0);
  });

  // aa89677 made hardcoded text advisory. 3f323de limited default errors to eight structural checks.
  const hardcoded = { ...cleanNext, "src/app/about/page.tsx": `export default function About(){ return <p>We are a small team in Lisbon.</p>; }` };
  it("V2 hardcoded text warns by default and fails strict checks and extraction", () => {
    const dir = project(hardcoded);
    init(dir, ["de"]);
    const result = cli(dir, "check");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('[warning] hardcoded_string: Hardcoded user-facing string "We are a small team in Lisbon."');
    expect(cli(dir, "check", "--strict-rules").status).toBe(1);
    expect(cli(dir, "check", "--strict").status).toBe(1);
    expect(cli(dir, "extract", "--fail-on-unextracted").status).toBe(1);
  });

  it("V2 parity across library, CLI and MCP for the same inputs", async () => {
    const dir = project(hardcoded);
    init(dir, ["de"]);
    const client = new Client({ name: "verdict-parity", version: "1" });
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, "node_modules/tsx/dist/cli.mjs"), path.join(REPO, "src/bin.ts"), "mcp"],
      cwd: dir,
    }));
    async function compare(expected: "PASS" | "FAIL" | "INCONCLUSIVE", mode?: "strict" | "strict-rules") {
      const options = mode === "strict-rules" ? { strictRules: true } : {};
      const lib = runCheck({ rootDir: dir, ...options, ...(mode === "strict" ? { gate: "strict" as const } : {}) });
      const cmd = cli(dir, "check", "--json", ...(mode ? ["--" + mode] : []));
      const mcp = await client.callTool({ name: "check", arguments: { ...options, strict: mode === "strict" } });
      expect(mcp.isError).not.toBe(true);
      const verdicts = [lib, JSON.parse(cmd.stdout), mcp.structuredContent];
      for (const result of verdicts) {
        expect(result).toMatchObject({ outcome: expected, errorCount: lib.errorCount, warningCount: lib.warningCount });
      }
      expect(cmd.status).toBe({ PASS: 0, FAIL: 1, INCONCLUSIVE: 2 }[expected]);
    }
    try {
      await compare("PASS");
      await compare("FAIL", "strict-rules");
      await compare("FAIL", "strict");
      fs.writeFileSync(path.join(dir, "messages/de.json"), JSON.stringify({ home: { title: "Hallo {name}", cta: "Los geht's" } }));
      await compare("FAIL");
      fs.writeFileSync(path.join(dir, "messages/de.json"), cleanNext["messages/de.json"]);
      const config = path.join(dir, ".wraith/config.json");
      const cfg = JSON.parse(fs.readFileSync(config, "utf8"));
      cfg.paths.source = ["frontend/src"];
      fs.writeFileSync(config, JSON.stringify(cfg));
      await compare("INCONCLUSIVE");
    } finally {
      await client.close();
    }
  });

  it("V3 paths.source pointing at a directory that does not exist is INCONCLUSIVE, not PASS", () => {
    const dir = project(cleanNext);
    init(dir, ["de"]);
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, ".wraith/config.json"), "utf8"));
    cfg.paths.source = ["frontend/src"];
    fs.writeFileSync(path.join(dir, ".wraith/config.json"), JSON.stringify(cfg));
    const v = verdict(dir);
    console.log(`[V3] ${JSON.stringify(v)}`);
    expect(v.outcome).toBe("INCONCLUSIVE");
  });

  it("V4 pnpm monorepo with TWO apps: unfinished work in a second app warns and fails strict", () => {
    const dir = project({
      "package.json": JSON.stringify({ name: "mono", private: true }),
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
      "apps/web/package.json": nextIntlPkg,
      "apps/web/messages/en.json": JSON.stringify({ a: "Hello" }),
      "apps/web/messages/de.json": JSON.stringify({ a: "Hallo" }),
      "apps/web/src/P.tsx": `import { useTranslations } from "next-intl"; export const P = () => { const t = useTranslations(); return <h1>{t("a")}</h1>; };`,
      "apps/admin/package.json": nextIntlPkg,
      "apps/admin/messages/en.json": JSON.stringify({ users: "Users", delete: "Delete user" }),
      "apps/admin/src/A.tsx": `export const A = () => <h1>Admin console</h1>;`,
    });
    init(dir, ["de"]);
    const v = verdict(dir);
    console.log(`[V4] ${JSON.stringify(v)}`);
    expect(v.outcome).toBe("PASS");
    const warnings = runCheck({ rootDir: dir }).issues.items.filter(i => i.code === "missing_key");
    expect(warnings).toHaveLength(2);
    expect(warnings.every(i => i.severity === "warning")).toBe(true);
    expect(runCheck({ rootDir: dir, gate: "strict" }).outcome).toBe("FAIL");
    expect(cli(dir, "check", "--strict").status).toBe(1);
  });

  it("V5 Flask/Jinja app (unsupported stack) is INCONCLUSIVE with exit 2", () => {
    const dir = project({ "app.py": "from flask import Flask\napp = Flask(__name__)\n", "requirements.txt": "flask==3.0\nFlask-Babel==4.0\n", "templates/index.html": "<h1>{{ _('Welcome') }}</h1><p>Hardcoded text</p>" });
    init(dir, ["de"]);
    expect(verdict(dir).outcome).toBe("INCONCLUSIVE");
    expect(cliExit(dir)).toBe(2);
  });

  it("V6 a Next.js app whose only UI copy lives in .mdx pages is not reported PASS", () => {
    const dir = project({
      "package.json": JSON.stringify({ dependencies: { next: "15", react: "19", "next-intl": "4", "@next/mdx": "15" } }),
      "messages/en.json": JSON.stringify({ a: "Hi" }),
      "messages/de.json": JSON.stringify({ a: "Hallo" }),
      "src/app/page.mdx": "# Pricing\n\nOur plans start at 9 dollars per month.\n",
      "src/app/layout.tsx": `import { useTranslations } from "next-intl"; export default function L({children}:{children:any}){ const t = useTranslations(); return <body><nav>{t("a")}</nav>{children}</body>; }`,
    });
    init(dir, ["de"]);
    const v = verdict(dir);
    console.log(`[V6] ${JSON.stringify(v)}`);
    expect(v.outcome).not.toBe("PASS");
  });

  it("V7 a missing target file warns and fails strict", () => {
    const dir = project(cleanNext);
    init(dir, ["de", "ja"]);
    const v = verdict(dir);
    console.log(`[V7] ${JSON.stringify({ outcome: v.outcome, codes: v.codes })}`);
    expect(v.outcome).toBe("PASS");
    const warnings = runCheck({ rootDir: dir }).issues.items.filter(i => i.code === "missing_key");
    expect(warnings).toHaveLength(2);
    expect(warnings.every(i => i.severity === "warning")).toBe(true);
    expect(runCheck({ rootDir: dir, gate: "strict" }).outcome).toBe("FAIL");
    expect(cli(dir, "check", "--strict").status).toBe(1);
  });

  it("V8 a Django project before makemessages (no locale dir) is not PASS", () => {
    const dir = project({ "manage.py": "", "requirements.txt": "Django==5.1\n", "shop/views.py": `from django.utils.translation import gettext as _\ndef v(r):\n    return _("Your cart is empty")\n`, "templates/x.html": "{% load i18n %}<h1>{% translate \"Checkout\" %}</h1>" });
    init(dir, ["fr"]);
    const v = verdict(dir);
    console.log(`[V8] ${JSON.stringify(v)}`);
    expect(v.outcome).not.toBe("PASS");
  });
});

describe("V9. Keys used in code but absent from the source catalog", () => {
  it("V9 t('home.subtitle') with no entry in en.json (renders the raw key at runtime) is not PASS", () => {
    const dir = project({
      ...cleanNext,
      "src/app/page.tsx": `import { useTranslations } from "next-intl";
export default function Page() { const t = useTranslations("home"); return <main><h1>{t("title")}</h1><p>{t("subtitle")}</p><a href="/s">{t("cta")}</a></main>; }`,
    });
    init(dir, ["de"]);
    const v = verdict(dir);
    console.log(`[V9] ${JSON.stringify(v)}`);
    expect(v.outcome).not.toBe("PASS");
  });
});
