// Adapted from Polygo src/check/plurals.rs (count_optional and compare_forms).
// Copyright (c) 2026 Atanas Angelov. MIT license, see THIRD_PARTY_NOTICES.md.
import { singleton } from "./singletons.js";

const repeating = new Set(["ru", "uk", "be", "hr", "sr", "bs", "sh", "lt", "lv", "prg"]);
export const isCount = (name: string) => /^(?:count|num|number|n|%\d+\$(?:ll|l)?[diu])$/.test(name);

// Explicit ICU selectors identify a single value regardless of language.
export function optionalCount(locale: string, category: string, polygo?: boolean | "strict"): boolean {
  if (!polygo) return singleton(locale, category);
  // Strict checks keep the CLDR constraint in addition to the advisory policy.
  if (polygo === "strict" && !singleton(locale, category)) return false;
  if (/^=\d+$/.test(category)) return true;
  return ["zero", "one", "two"].includes(category) &&
    !repeating.has(locale.split(/[-_]/)[0].toLowerCase());
}
