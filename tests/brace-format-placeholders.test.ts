import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { runCheck } from "../src/core/check.js";
import { initProject } from "../src/core/init.js";
import { ConfigSchema } from "../src/core/types.js";
import { extractPlaceholders, validateTranslationString } from "../src/core/placeholders.js";
import { pseudoLocalizeString } from "../src/core/pseudo.js";

const BRACE = ["brace-format"] as const;
const GENDER = "forbid:unterminated-gender=\\$[gG](?![^$:;]*:[^$;]*;)" as const;

it.each([
  // AzerothCore deDE 175 dropped the flags field, so the flags value showed as the status.
  ["Liquid level: {}, ground: {}, type: {}, flags {}, status: {}.", "Wasserspiegel: {}, Boden: {}, Art: {}, Status: {}"],
  // A translation that adds a field the caller does not pass fails at runtime.
  ["Item not found", "Objeto {} no encontrado"],
  // printf leftovers print literally in a {} format.
  ["Object GUID is: {}", "Objekt GUID ist: lowpart {} highpart %X"],
  ["Security Level: {}", "安全等级： ％s"],
  // An explicit index past the source's last argument.
  ["{} sent {}", "{2} hat {0} gesendet"],
])("rejects changed brace-format arguments: %s", (source, target) => {
  const problems = validateTranslationString(source, target, "de", BRACE);
  expect(problems.map(p => p.code)).toContain("placeholder_mismatch");
  expect(problems.find(p => p.code === "placeholder_mismatch")?.blockingRule).toBe("placeholderNames");
});

it.each([
  ["Map: {}, Zone: {}", "Karte: {}, Zone: {}"],
  ["{} gave {} gold", "{1} Gold von {0}"],
  ["Ratio {:.2f} for {}", "Verhältnis {:.2f} für {}"],
  ["Use {{braces}} around {}", "Verwende {{Klammern}} um {}"],
  ["Hello {name}", "Hallo {name}"],
  ["100% sure about {}", "100% sicher bei {}"],
  ["Rate: {}%", "Quote: {} %"],
])("accepts matching brace-format arguments: %s", (source, target) => {
  expect(validateTranslationString(source, target, "de", BRACE)).toEqual([]);
});

it("numbers automatic fields from one and reports them in order", () => {
  expect(extractPlaceholders("{} and {:x} then {0}", BRACE).counts).toEqual({ "#1": 2, "#2": 1 });
  const [problem] = validateTranslationString("{} {} {}", "{} {}", "de", BRACE);
  expect(problem.message).toContain("missing {#3}");
});

it("does not treat {} as broken ICU when the project uses brace-format", () => {
  const codes = validateTranslationString("Player {} kicked.", "Spieler {} wurde gekickt.", "de", BRACE).map(p => p.code);
  expect(codes).not.toContain("icu_syntax_error");
});

it("keeps brace-format fields intact in pseudo-locales", () => {
  const pseudo = pseudoLocalizeString("Ratio {:.2f} for {} and {0}", BRACE);
  expect(pseudo).toContain("{:.2f}");
  expect(pseudo).toContain("{}");
  expect(pseudo).toContain("{0}");
});

it("counts project patterns that must match the source", () => {
  const syntaxes = ["pattern:name=\\$[nN]\\b"] as const;
  expect(validateTranslationString("Thanks, $N!", "Danke!", "de", syntaxes)[0]?.message).toContain("missing {name}");
  expect(validateTranslationString("Thanks, $N!", "Danke, $n!", "de", syntaxes)).toEqual([]);
});

it("rejects forbidden text the source does not have", () => {
  const [problem] = validateTranslationString("Hello, $gsir:madam;!", "你好，$g先生:女士！", "zh-CN", [GENDER]);
  expect(problem.code).toBe("placeholder_mismatch");
  expect(problem.blockingRule).toBe("placeholderNames");
  expect(problem.message).toContain("unterminated-gender");
  // A translation may add well-formed tokens, and may keep a defect the source already has.
  expect(validateTranslationString("You did it.", "Du hast es $gein Held:eine Heldin; geschafft.", "de", [GENDER])).toEqual([]);
  expect(validateTranslationString("fancy, $g sir:miss,", "想要, $g 先生:小姐。", "zh-CN", [GENDER])).toEqual([]);
});

it("validates placeholder configuration", () => {
  expect(ConfigSchema.parse({ placeholders: { syntaxes: ["brace-format"], forbidden: { leftover: "%[sd]" } } }).placeholders)
    .toEqual({ syntaxes: ["brace-format"], forbidden: { leftover: "%[sd]" } });
  expect(ConfigSchema.safeParse({ placeholders: { patterns: { bad: "(" } } }).success).toBe(false);
  expect(ConfigSchema.safeParse({ placeholders: { forbidden: { "1bad": "x" } } }).success).toBe(false);
  expect(ConfigSchema.safeParse({ placeholders: { syntaxes: ["fmt"] } }).success).toBe(false);
});

let dir: string | undefined;
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function project(config: Record<string, unknown>) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-brace-"));
  fs.mkdirSync(path.join(dir, "locales"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "game-strings", private: true }));
  fs.writeFileSync(path.join(dir, "locales", "en.json"), JSON.stringify({
    liquid: "Liquid level: {}, ground: {}, type: {}, flags {}, status: {}.",
    kick: "Player {} kicked.",
    greet: "Hello, $gsir:madam;!",
  }));
  fs.writeFileSync(path.join(dir, "locales", "de.json"), JSON.stringify({
    liquid: "Wasserspiegel: {}, Boden: {}, Art: {}, Status: {}",
    kick: "Spieler {} wurde gekickt.",
    greet: "Hallo, $gmein Herr:meine Dame!",
  }));
  initProject({ rootDir: dir, targetLocales: ["de"], framework: "react", localesPath: "locales", writeAgentRule: false });
  const file = path.join(dir, ".wraith", "config.json");
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), ...config }));
  return dir;
}

it("applies the project placeholder configuration in check", () => {
  const before = runCheck({ rootDir: project({}), skipScan: true });
  expect(before.errorCount).toBe(0);
  expect(before.countsByCode.icu_syntax_error ?? 0).toBeGreaterThan(0);

  const root = project({ placeholders: { syntaxes: ["brace-format"], forbidden: { "unterminated-gender": "\\$[gG](?![^$:;]*:[^$;]*;)" } } });
  const after = runCheck({ rootDir: root, skipScan: true });
  expect(after.outcome).toBe("FAIL");
  expect(after.countsByCode.icu_syntax_error ?? 0).toBe(0);
  const errors = after.issues.items.filter(i => i.severity === "error").map(i => i.key).sort();
  expect(errors).toEqual(["greet", "liquid"]);
});

it("keeps placeholder and other hand-written settings when init runs again", () => {
  const root = project({
    placeholders: { syntaxes: ["brace-format"] },
    charLimits: { kick: 40 },
    styleGuide: { instructions: "Use Sie." },
  });
  initProject({ rootDir: root, targetLocales: ["de", "fr"] });
  const config = JSON.parse(fs.readFileSync(path.join(root, ".wraith", "config.json"), "utf8"));
  expect(config.targetLocales).toEqual(["de", "fr"]);
  expect(config.placeholders).toEqual({ syntaxes: ["brace-format"] });
  expect(config.charLimits).toEqual({ kick: 40 });
  expect(config.styleGuide).toEqual({ instructions: "Use Sie." });
});
