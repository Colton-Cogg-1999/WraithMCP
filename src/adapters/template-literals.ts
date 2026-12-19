import { parseExpression } from "@babel/parser";
import * as t from "@babel/types";
import { isLikelyUserFacingText, normalizeWhitespace } from "./utils.js";

// Only inspect values that reach the template. Conditions, translation keys,
// class switches and function arguments are not rendered strings.
export function renderedLiterals(source: string): string[] {
  if (!/['"]/.test(source)) return [];
  function read(expr: t.Expression): string[] {
    if (t.isConditionalExpression(expr)) return [...read(expr.consequent), ...read(expr.alternate)];
    if (t.isStringLiteral(expr) && isLikelyUserFacingText(expr.value)) return [normalizeWhitespace(expr.value)];
    return [];
  }
  try {
    return read(parseExpression(source, { plugins: ["typescript"] }));
  } catch {
    // Framework-specific syntax such as Angular pipes is handled by the caller.
    return [];
  }
}
