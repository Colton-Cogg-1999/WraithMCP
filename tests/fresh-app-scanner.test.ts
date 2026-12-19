import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initProject, scanProject } from "../src/index.js";

const tmpDirs: string[] = [];
function mkProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-fresh-app-"));
  tmpDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

/**
 * Independent fresh app (clinical appointment scheduling portal — completely distinct
 * domain and patterns from both the audit fixture and the earlier SaaS held-out app).
 */
const FRESH_APP = {
  "package.json": JSON.stringify({
    name: "clinic-portal",
    dependencies: { next: "15.1.0", react: "19.0.0", "next-intl": "4.0.0" },
  }),
  "messages/en.json": JSON.stringify({ common: { back: "Back" } }, null, 2) + "\n",
  "src/app/appointments/BookingForm.tsx": `
import { useState } from "react";
import { useTranslations } from "next-intl";

const VISIT_TYPES = ["Annual physical", "Follow-up visit", "Lab draw"] as const;
const STATUS_COPY = { confirmed: "Appointment confirmed", rescheduled: "Time slot updated" };

export function BookingForm({ hasInsurance, slotsLeft }: { hasInsurance: boolean; slotsLeft: number }) {
  const t = useTranslations("common");
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedTab, setSelectedTab] = useState("calendar");
  const banner = hasInsurance ? "Covered by your current plan" : "Self-pay rates apply";

  return (
    <section>
      <button onClick={() => setSelectedTab("list")}>{t("back")}</button>
      <h1>Book a clinic visit</h1>
      <p>{banner}</p>
      <ul>{VISIT_TYPES.map((vt) => <li key={vt}>{vt}</li>)}</ul>
      <span>{STATUS_COPY.confirmed}</span>
      <Field label="Member ID" hint="Found on the back of your card" placeholder="e.g. MBR-90210" />
      {notice && <Banner>{notice}</Banner>}
      <button onClick={() => setNotice("Please select an available morning slot")}>
        {\`Reserve (\${slotsLeft} openings)\`}
      </button>
      <img src="/clinic-map.png" alt="Downtown clinic entrance" />
    </section>
  );
}
declare const Field: any, Banner: any;
`,
  "src/lib/ehrClient.ts": `
export async function fetchPatient(mrn: string) {
  const url = "/api/v2/patients/" + mrn;
  const resp = await fetch(url, {
    headers: {
      Authorization: "Bearer " + process.env.EHR_TOKEN,
      "Content-Type": "application/json",
      "X-Clinic-Region": "us-east",
    },
  });
  console.info(\`Loaded patient \${mrn} from EHR\`);
  if (!resp.ok) throw new Error("EHR lookup failed: " + resp.status);
  return resp.json();
}
export const SQL = "SELECT id, mrn FROM patients WHERE active = " + 1;
`,
};

const EXPECTED_UI_STRINGS = [
  "Annual physical",
  "Follow-up visit",
  "Lab draw",
  "Appointment confirmed",
  "Time slot updated",
  "Covered by your current plan",
  "Self-pay rates apply",
  "Book a clinic visit",
  "Member ID",
  "Found on the back of your card",
  "e.g. MBR-90210",
  "Please select an available morning slot",
  "Reserve",
  "Downtown clinic entrance",
];

const MUST_NOT_FLAG = [
  "/api/v2/patients/",
  "Bearer ",
  "application/json",
  "us-east",
  "Loaded patient",
  "EHR lookup failed",
  "SELECT id",
  "calendar",
  "list",
];

describe("Fresh unseen app scanner recall & precision (N7)", () => {
  it("achieves high recall and zero technical false positives on an independent clinic booking app", () => {
    const dir = mkProject(FRESH_APP);
    initProject({ rootDir: dir, sourceLocale: "en", targetLocales: ["es-MX"], writeAgentRule: false });
    const res = scanProject({ rootDir: dir, limit: 100 });

    const allFound = [
      ...res.hardcodedStrings.items.map((h) => h.text),
      ...res.concatenations.items.map((c) => c.expression),
    ];
    const joined = allFound.join("\n");

    const hits = EXPECTED_UI_STRINGS.filter((s) => joined.includes(s));
    const missed = EXPECTED_UI_STRINGS.filter((s) => !joined.includes(s));
    const fps = allFound.filter((text) => MUST_NOT_FLAG.some((bad) => text.includes(bad)));

    console.log(
      `[FRESH-APP] recall=${hits.length}/${EXPECTED_UI_STRINGS.length} (${Math.round((hits.length / EXPECTED_UI_STRINGS.length) * 100)}%) missed=${JSON.stringify(missed)} FPs=${JSON.stringify(fps)}`
    );

    expect(hits.length / EXPECTED_UI_STRINGS.length).toBeGreaterThanOrEqual(0.85);
    expect(fps).toEqual([]);
  });
});

it("finds static template text on both sides of an inline link", () => {
  const dir = mkProject({
    "package.json": JSON.stringify({ dependencies: { react: "19" } }),
    "src/Home.tsx": 'export const Home = () => <p className={`grow`}>{`Visit `}<a href="/">Acme</a>{` for more options.`}</p>;',
  });
  const found = scanProject({ rootDir: dir }).hardcodedStrings.items.map(h => h.text);
  expect(found).toContain("Visit");
  expect(found).toContain("for more options.");
  expect(found).not.toContain("grow");
});

it("reports embedded next-intl messages separately from identifiers and options", () => {
  const dir = mkProject({
    "package.json": JSON.stringify({ dependencies: { react: "19", "next-intl": "4" } }),
    "src/Date.tsx": `
      import {createTranslator as translate} from 'next-intl';
      const t = translate({locale: 'en', messages: {Time: {label: 'Time remaining'}}});
      export const Clock = () => <span>{t('Time.label')}</span>;
      function unrelated(translate) { translate({messages: {label: 'Unrelated text'}}) }
    `,
  });
  const found = scanProject({ rootDir: dir }).hardcodedStrings.items.map(h => h.text);
  expect(found).toEqual(["Time remaining"]);
});

it("finds copy rendered from mapped cards without collecting unused fields or shadowed names", () => {
  const rootDir = mkProject({
    "package.json": JSON.stringify({ dependencies: { react: "19" } }),
    "src/Home.tsx": `
      const cards = [{ content: "A very helpful guide", slug: "hidden route", note: "Hidden metadata" }];
      function Other() { const cards = [{content: "Unused copy"}]; return null; }
      export default () => <>{cards.map(card => <p key={card.slug}>{card.content}</p>)}</>;
    `,
  });
  expect(scanProject({ rootDir }).hardcodedStrings.items.map(h => h.text)).toEqual(["A very helpful guide"]);
});

it("finds SvelteKit Markdown page copy without treating code or repository notes as page text", () => {
  const rootDir = mkProject({
    "package.json": JSON.stringify({ devDependencies: { "@sveltejs/kit": "2", mdsvex: "0.12" } }),
    "src/routes/learn/+page.md": "# Our courses\n\nExplore **new** courses.\n\n```\nexample code\n```\n",
    "README.md": "Repository notes",
  });
  const hits = scanProject({ rootDir }).hardcodedStrings.items;
  expect(hits.some(h => h.text === "Our courses" && h.line === 1)).toBe(true);
  expect(hits.some(h => h.text.includes("Explore") && h.line === 3)).toBe(true);
  expect(hits.some(h => /example code|Repository notes/.test(h.text))).toBe(false);
});

it("includes mdsvex post titles and excerpts but ignores script text and translated expressions", () => {
  const rootDir = mkProject({
    "package.json": JSON.stringify({ devDependencies: { "@sveltejs/kit": "2", mdsvex: "0.12" } }),
    "src/lib/posts/start.md": "---\ntitle: First steps\nexcerpt: Learn about maps\n---\n<script>const token = 'internal data'</script>\n\n{$messages.title}\n",
  });
  const hits = scanProject({ rootDir }).hardcodedStrings.items;
  expect(hits.map(h => h.text)).toEqual(["First steps", "Learn about maps"]);
});
