import { expect, it } from "vitest";
import { extractPlaceholders, validateTranslationString } from "../src/core/placeholders.js";
import { pseudoLocalizeString } from "../src/core/pseudo.js";

it.each([
  ["android-printf", "Welcome %1$s", "Willkommen"],
  ["android-printf", "%1$s has %2$d", "%2$s hat %1$d"],
  ["android-printf", "%1$s %1$s", "%1$s"],
  ["android-printf", "%s %d", "%d %s"],
  ["apple-printf", "Hello %@", "Hallo"],
  ["apple-printf", "%lld results", "%d Ergebnisse"],
  ["apple-printf", "%1$@ paid %2$.2f", "%1$@ zahlt %2$f"],
  ["apple-printf", "%#@count@", "Anzahl"],
] as const)("rejects changed %s arguments in %s", (syntax, source, target) => {
  expect(validateTranslationString(source, target, "de", [syntax])[0]?.code).toBe("placeholder_mismatch");
});

it.each(["android-printf", "apple-printf"] as const)("handles numbering, escapes and prose with %s", syntax => {
  expect(validateTranslationString("%s has %d", "%2$d für %1$s", "de", [syntax])).toEqual([]);
  expect(extractPlaceholders("20% off, %%s, %%@", [syntax]).names).toEqual([]);
  expect(extractPlaceholders("%%%s", [syntax]).names).toHaveLength(1);
});

it("retains Java argument reuse", () => {
  expect(validateTranslationString("%1$s %<s", "%1$s %1$s", "de", ["android-printf"])).toEqual([]);
});

it.each(["expand", "rtl", "cjk", "format"] as const)("protects mobile tokens during %s pseudo-localization", mode => {
  const tokens = ["%1$s", "%2$d", "%@", "%lld", "%1$.2f", "%#@count@", "%1$tY"];
  const output = pseudoLocalizeString("Welcome " + tokens.join(" "), ["apple-printf"], { mode });
  for (const token of tokens) expect(output).toContain(token);
});
