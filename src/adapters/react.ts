import { isRealPathWithinRoot } from "../core/security.js";
import { scanHtml } from "./html.js";
import fs from "node:fs";
import path from "node:path";
import { parse as babelParse } from "@babel/parser";
import _traverse, { type NodePath } from "@babel/traverse";
import * as t from "@babel/types";
import { HardcodedFormattingFinding, scanHardcodedFormattingInJs } from "../core/formatting-scanner.js";
import { resolveConfinedPath, validateLocaleTag } from "../core/security.js";
import {
  CssLayoutRuleInfo,
  cssRulesToFindings,
  indexProjectCssLayoutRules,
  inspectCssDeclarationBlock,
  inspectInlineStyleObject,
} from "../core/static-layout.js";
import { UsageSite } from "../core/types.js";
import { JsonFormatAdapter } from "../formats/json.js";
import { PlaceholderSyntax } from "../formats/types.js";
import {
  ConcatenationFinding,
  FrameworkDetection,
  HardcodedStringFinding,
  LayoutRiskFinding,
  ParseFailure,
  ScannerAdapter,
  ScanSourceResult,
} from "./types.js";
import {
  discoverJsonLocaleFiles,
  getAllDependencies,
  inspectLayoutClasses,
  isLikelyUserFacingText,
  isUserFacingPropName,
  normalizeWhitespace,
  readSourceFile, readPackageJson,
  walkFiles,
} from "./utils.js";

// Handle ESM/CJS interop for @babel/traverse under NodeNext
type TraverseFn = typeof _traverse.default;
const traverse: TraverseFn =
  typeof _traverse === "function"
    ? (_traverse as unknown as TraverseFn)
    : _traverse.default;

const REACT_EXTS = new Set([".html", ".tsx", ".jsx", ".ts", ".js", ".mjs"]);
const TOAST_CALLEES = new Set(["toast", "alert", "confirm", "notify"]);
const TOAST_METHODS = new Set(["success", "error", "info", "warning", "loading", "message", "custom", "alert", "confirm"]);
const LOGGER_CALLEES = new Set(["console", "logger", "log", "pino", "winston", "debug"]);
const ZOD_VALIDATION_METHODS = new Set(["email", "min", "max", "length", "regex", "url", "uuid", "nonempty", "refine", "superRefine"]);
const SQL_QUERY_RE = /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|WITH)\b/i;
const AUTH_HEADER_PREFIX_RE = /^(?:Bearer|Basic|Token|Digest|ApiKey)\s+$/i;
const CLASS_HELPER_CALLEES = new Set(["cn", "clsx", "classNames", "classnames", "twMerge", "cva"]);

// Match the direct message of throw Error(...) without hiding nested calls
// or props that happen to contain error text.
function isThrownErrorMessage(p: NodePath): boolean {
  const call = p.parentPath;
  return !!call && call.isCallExpression() &&
    call.node.arguments[0] === p.node &&
    t.isIdentifier(call.node.callee, { name: "Error" }) &&
    !call.scope.hasBinding("Error", true) &&
    t.isThrowStatement(call.parent);
}

function extractClassLiteralsFromExpr(expr: t.Expression | t.JSXEmptyExpression): string[] {
  const out: string[] = [];
  if (t.isStringLiteral(expr)) {
    out.push(expr.value);
  } else if (t.isTemplateLiteral(expr)) {
    for (const q of expr.quasis) {
      if (q.value.cooked) out.push(q.value.cooked);
    }
    for (const e of expr.expressions) {
      if (t.isExpression(e)) out.push(...extractClassLiteralsFromExpr(e));
    }
  } else if (t.isCallExpression(expr)) {
    const callee = expr.callee;
    const isHelper = t.isIdentifier(callee) && CLASS_HELPER_CALLEES.has(callee.name);
    if (isHelper) {
      for (const arg of expr.arguments) {
        if (t.isExpression(arg)) out.push(...extractClassLiteralsFromExpr(arg));
      }
    }
  } else if (t.isLogicalExpression(expr)) {
    out.push(...extractClassLiteralsFromExpr(expr.left), ...extractClassLiteralsFromExpr(expr.right));
  } else if (t.isConditionalExpression(expr)) {
    out.push(...extractClassLiteralsFromExpr(expr.consequent), ...extractClassLiteralsFromExpr(expr.alternate));
  } else if (t.isArrayExpression(expr)) {
    for (const el of expr.elements) {
      if (el && t.isExpression(el)) out.push(...extractClassLiteralsFromExpr(el));
    }
  } else if (t.isObjectExpression(expr)) {
    for (const prop of expr.properties) {
      if (t.isObjectProperty(prop) && t.isStringLiteral(prop.key)) {
        out.push(prop.key.value);
      }
    }
  }
  return out;
}

function unwrapTsExpression(expr: t.Expression): t.Expression {
  let curr: t.Expression = expr;
  while (
    t.isTSAsExpression(curr) ||
    t.isTSSatisfiesExpression(curr) ||
    t.isTSNonNullExpression(curr) ||
    t.isParenthesizedExpression(curr)
  ) {
    curr = curr.expression;
  }
  return curr;
}

function collectJsxExprStrings(
  expr: t.Expression | t.JSXEmptyExpression,
  out: Array<{ text: string; line: number; col: number }>
): void {
  if (t.isJSXEmptyExpression(expr)) return;
  const unwrapped = unwrapTsExpression(expr);
  if (t.isStringLiteral(unwrapped) || (t.isTemplateLiteral(unwrapped) && !unwrapped.expressions.length)) {
    const value = t.isStringLiteral(unwrapped) ? unwrapped.value : unwrapped.quasis[0]?.value.cooked;
    if (value && isLikelyUserFacingText(value)) {
      out.push({
        text: normalizeWhitespace(value),
        line: unwrapped.loc?.start.line ?? 1,
        col: unwrapped.loc?.start.column ?? 0,
      });
    }
  } else if (t.isConditionalExpression(unwrapped)) {
    collectJsxExprStrings(unwrapped.consequent, out);
    collectJsxExprStrings(unwrapped.alternate, out);
  } else if (t.isLogicalExpression(unwrapped)) {
    if (unwrapped.operator === "&&" || unwrapped.operator === "||" || unwrapped.operator === "??") {
      collectJsxExprStrings(unwrapped.right, out);
      if (unwrapped.operator !== "&&") collectJsxExprStrings(unwrapped.left, out);
    }
  }
}

function getJsxTagName(opening: t.JSXOpeningElement): string {
  if (t.isJSXIdentifier(opening.name)) return opening.name.name;
  if (t.isJSXMemberExpression(opening.name)) {
    return `${t.isJSXIdentifier(opening.name.object) ? opening.name.object.name : ""}.${opening.name.property.name}`;
  }
  return "element";
}

function findEnclosingComponent(nodePath: NodePath): string | undefined {
  let curr: NodePath | null = nodePath;
  while (curr) {
    const n = curr.node;
    if (t.isFunctionDeclaration(n) && n.id?.name) return n.id.name;
    if (t.isClassDeclaration(n) && n.id?.name) return n.id.name;
    if (
      (t.isArrowFunctionExpression(n) || t.isFunctionExpression(n)) &&
      curr.parentPath &&
      t.isVariableDeclarator(curr.parentPath.node) &&
      t.isIdentifier(curr.parentPath.node.id)
    ) {
      return curr.parentPath.node.id.name;
    }
    curr = curr.parentPath;
  }
  return undefined;
}

function findEnclosingJsxElement(nodePath: NodePath): string | undefined {
  let curr: NodePath | null = nodePath.parentPath;
  while (curr) {
    if (t.isJSXElement(curr.node)) {
      return getJsxTagName(curr.node.openingElement);
    }
    curr = curr.parentPath;
  }
  return undefined;
}

function extractSurroundingLabels(nodePath: NodePath): string[] {
  const labels = new Set<string>();
  // Walk up to nearest component/function or enclosing JSX container
  let container: NodePath | null = nodePath.parentPath;
  let steps = 0;
  while (container && steps < 4) {
    if (t.isJSXElement(container.node) && container.node.children.length > 1) {
      break;
    }
    if (
      t.isFunctionDeclaration(container.node) ||
      t.isArrowFunctionExpression(container.node)
    ) {
      break;
    }
    container = container.parentPath;
    steps++;
  }
  if (!container) return [];

  container.traverse({
    JSXText(p) {
      const txt = normalizeWhitespace(p.node.value);
      if (txt && txt.length <= 40 && isLikelyUserFacingText(txt)) {
        labels.add(txt);
      }
    },
    CallExpression(p) {
      if (
        t.isIdentifier(p.node.callee) &&
        p.node.callee.name === "t" &&
        p.node.arguments[0] &&
        t.isStringLiteral(p.node.arguments[0])
      ) {
        labels.add(`key:${p.node.arguments[0].value}`);
      }
    },
  });

  return [...labels].sort().slice(0, 8);
}

function collectBinaryParts(expr: t.BinaryExpression): t.Expression[] {
  const parts: t.Expression[] = [];
  if (t.isBinaryExpression(expr.left) && expr.left.operator === "+") {
    parts.push(...collectBinaryParts(expr.left));
  } else if (t.isExpression(expr.left)) {
    parts.push(expr.left);
  }
  if (t.isBinaryExpression(expr.right) && expr.right.operator === "+") {
    parts.push(...collectBinaryParts(expr.right));
  } else if (t.isExpression(expr.right)) {
    parts.push(expr.right);
  }
  return parts;
}

export function scanJsTsFile(
  absFile: string,
  relFile: string,
  sourceCode: string,
  options?: {
    onCall?: (call: NodePath<t.CallExpression>) => void;
    lineOffset?: number;
    cssRulesByClass?: Map<string, CssLayoutRuleInfo[]>;
    svelteConfig?: boolean;
    templateModels?: ReadonlyMap<string, "message" | "label">;
  }
): {
  hardcodedStrings: HardcodedStringFinding[];
  concatenations: ConcatenationFinding[];
  usageByKey: Record<string, UsageSite[]>;
  layoutRisks: LayoutRiskFinding[];
  hardcodedFormatting: HardcodedFormattingFinding[];
  parseFailures: ParseFailure[];
  dynamicKeyNamespaces: string[];
} {
  const hardcodedStrings: HardcodedStringFinding[] = [];
  const concatenations: ConcatenationFinding[] = [];
  const usageByKey: Record<string, UsageSite[]> = {};
  const layoutRisks: LayoutRiskFinding[] = [];
  const hardcodedFormatting: HardcodedFormattingFinding[] = scanHardcodedFormattingInJs(
    relFile,
    sourceCode,
    options?.lineOffset ?? 0
  );
  const parseFailures: ParseFailure[] = [];
  const dynamicKeyNamespaces = new Set<string>();
  const lineOffset = options?.lineOffset ?? 0;
  const cssRulesByClass = options?.cssRulesByClass;

  let ast: t.File;
  try {
    ast = babelParse(sourceCode, {
      sourceType: "unambiguous",
      allowReturnOutsideFunction: relFile.endsWith(".astro"),
      plugins: [
        ...(/\.[cm]?ts$/i.test(relFile) ? [] : ["jsx" as const]),
        "typescript",
        "decorators-legacy",
        "classProperties",
        "objectRestSpread",
        "dynamicImport",
      ],
      errorRecovery: true,
    });
    const astErrors = (ast as unknown as { errors?: Array<{ message?: string }> }).errors;
    if (Array.isArray(astErrors) && astErrors.length > 0) {
      parseFailures.push({
        file: relFile,
        error: astErrors[0]?.message ?? "Syntax error during Babel parse",
      });
    }
  } catch (err) {
    parseFailures.push({
      file: relFile,
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      hardcodedStrings,
      concatenations,
      usageByKey,
      layoutRisks,
      hardcodedFormatting,
      parseFailures,
      dynamicKeyNamespaces: [],
    };
  }

  // Track translator variable -> { namespace, keyPrefix }
  // e.g. const t = useTranslations('nav') -> { namespace: 'nav', keyPrefix: '' }
  // e.g. const { t } = useTranslation('common', { keyPrefix: 'nav' }) -> { namespace: 'common', keyPrefix: 'nav' }
  const translatorNamespaces = new Map<string, string>();
  const translatorKeyPrefixes = new Map<string, string>();
  // Track react-intl defineMessages({ foo: { id: 'a.b', ... } }) and defineMessage({ id: 'a.b' })
  const definedMessageMaps = new Map<string, Map<string, string>>();
  const definedSingleMessages = new Map<string, string>();
  // Track useState setter -> state variable name (e.g. setErr -> err)
  const useStateSetters = new Map<string, string>();
  // Track variables whose values flow into JSX children or user-facing JSX props
  const jsxRenderedVars = new Set<string>();
  const renderedFields = new Map<t.ArrayExpression, Set<string>>();
  const lines = sourceCode.split(/\r?\n/);
  const getSnippet = (line: number) => (lines[line - 1] ?? "").trim().slice(0, 120);

  const readDescriptorId = (obj: t.ObjectExpression): string | null => {
    for (const prop of obj.properties) {
      if (
        t.isObjectProperty(prop) &&
        ((t.isIdentifier(prop.key) && prop.key.name === "id") ||
          (t.isStringLiteral(prop.key) && prop.key.value === "id")) &&
        t.isStringLiteral(prop.value)
      ) {
        return prop.value.value;
      }
    }
    return null;
  };

  // First pass: find translator bindings, react-intl message maps, useState pairs, and identifiers flowing into JSX
  traverse(ast, {
    VariableDeclarator(p) {
      const init = p.node.init;
      if (!init) return;

      if (options?.svelteConfig && p.parentPath.parentPath?.isExportNamedDeclaration() &&
          t.isIdentifier(p.node.id) && ["siteTitle", "siteDescription", "siteAuthor"].includes(p.node.id.name) &&
          t.isStringLiteral(init) && isLikelyUserFacingText(init.value)) {
        hardcodedStrings.push({
          file: relFile, line: (init.loc?.start.line ?? 1) + lineOffset,
          column: init.loc?.start.column ?? 0, text: normalizeWhitespace(init.value),
          kind: "attribute", attribute: p.node.id.name, snippet: getSnippet(init.loc?.start.line ?? 1),
        });
      }
      // const [err, setErr] = useState(...) or React.useState(...)
      if (t.isArrayPattern(p.node.id) && p.node.id.elements.length >= 2 && t.isCallExpression(init)) {
        const isUseState =
          (t.isIdentifier(init.callee) && init.callee.name === "useState") ||
          (t.isMemberExpression(init.callee) &&
            t.isIdentifier(init.callee.property) &&
            init.callee.property.name === "useState");
        if (isUseState) {
          const stateEl = p.node.id.elements[0];
          const setterEl = p.node.id.elements[1];
          if (t.isIdentifier(stateEl) && t.isIdentifier(setterEl)) {
            useStateSetters.set(setterEl.name, stateEl.name);
          }
        }
      }

      // const t = useTranslations("home") or await getTranslations("home")
      const call = t.isAwaitExpression(init) ? init.argument : init;
      if (!t.isCallExpression(call)) return;

      const calleeName = t.isIdentifier(call.callee) ? call.callee.name : "";
      if (calleeName === "defineMessages" && t.isIdentifier(p.node.id)) {
        const arg0 = call.arguments[0];
        if (arg0 && t.isObjectExpression(arg0)) {
          const map = new Map<string, string>();
          for (const prop of arg0.properties) {
            if (!t.isObjectProperty(prop) || !t.isObjectExpression(prop.value)) continue;
            const keyName = t.isIdentifier(prop.key)
              ? prop.key.name
              : t.isStringLiteral(prop.key)
                ? prop.key.value
                : null;
            const msgId = readDescriptorId(prop.value);
            if (keyName && msgId) map.set(keyName, msgId);
          }
          if (map.size > 0) definedMessageMaps.set(p.node.id.name, map);
        }
        return;
      }
      if (calleeName === "defineMessage" && t.isIdentifier(p.node.id)) {
        const arg0 = call.arguments[0];
        if (arg0 && t.isObjectExpression(arg0)) {
          const msgId = readDescriptorId(arg0);
          if (msgId) definedSingleMessages.set(p.node.id.name, msgId);
        }
        return;
      }
      if (calleeName === "useTranslations" || calleeName === "getTranslations") {
        let ns = "";
        const arg0 = call.arguments[0];
        if (arg0 && t.isStringLiteral(arg0)) {
          ns = arg0.value;
        } else if (arg0 && t.isObjectExpression(arg0)) {
          const nsProp = arg0.properties.find(
            (prop): prop is t.ObjectProperty =>
              t.isObjectProperty(prop) &&
              t.isIdentifier(prop.key, { name: "namespace" }) &&
              t.isStringLiteral(prop.value)
          );
          if (nsProp && t.isStringLiteral(nsProp.value)) ns = nsProp.value.value;
        }
        if (t.isIdentifier(p.node.id)) {
          translatorNamespaces.set(p.node.id.name, ns);
        }
      }

      // const { t } = useTranslation("common") or useTranslation(["common", "auth"], { keyPrefix: "nav" })
      if (calleeName === "useTranslation" && t.isObjectPattern(p.node.id)) {
        const arg0 = call.arguments[0];
        const arg1 = call.arguments[1];
        let ns = "";
        let keyPrefix = "";

        const readKeyPrefixFromObj = (obj: t.ObjectExpression): string => {
          const kpProp = obj.properties.find(
            (prop): prop is t.ObjectProperty =>
              t.isObjectProperty(prop) &&
              t.isIdentifier(prop.key, { name: "keyPrefix" }) &&
              t.isStringLiteral(prop.value)
          );
          return kpProp && t.isStringLiteral(kpProp.value) ? kpProp.value.value : "";
        };

        if (arg0 && t.isStringLiteral(arg0)) {
          ns = arg0.value;
        } else if (arg0 && t.isArrayExpression(arg0)) {
          const first = arg0.elements[0];
          if (first && t.isStringLiteral(first)) ns = first.value;
        } else if (arg0 && t.isObjectExpression(arg0)) {
          keyPrefix = readKeyPrefixFromObj(arg0);
        }
        if (arg1 && t.isObjectExpression(arg1)) {
          keyPrefix = readKeyPrefixFromObj(arg1) || keyPrefix;
        }

        for (const prop of p.node.id.properties) {
          if (
            t.isObjectProperty(prop) &&
            t.isIdentifier(prop.key, { name: "t" }) &&
            t.isIdentifier(prop.value)
          ) {
            translatorNamespaces.set(prop.value.name, ns);
            if (keyPrefix) translatorKeyPrefixes.set(prop.value.name, keyPrefix);
          }
        }
      }
    },

    JSXExpressionContainer(p) {
      // Only consider JSX child expressions or user-facing JSX props (skip className, variant, onClick, etc.)
      if (t.isJSXAttribute(p.parent)) {
        if (!t.isJSXIdentifier(p.parent.name) || !isUserFacingPropName(p.parent.name.name)) {
          return;
        }
      }
      const expr = p.node.expression;
      if (t.isJSXEmptyExpression(expr)) return;

      const collectRenderedIdentifiers = (node: t.Expression): void => {
        const u = unwrapTsExpression(node);
        if (t.isIdentifier(u)) {
          jsxRenderedVars.add(u.name);
        } else if (t.isMemberExpression(u) && !u.computed && t.isIdentifier(u.object) && t.isIdentifier(u.property)) {
          // Tie a rendered row.field to the actual callback parameter and array binding.
          const row = p.scope.getBinding(u.object.name);
          const callback = row?.path.parentPath;
          const call = callback?.parentPath;
          if (!row || !callback?.isFunction() || callback.node.params[0] !== row.identifier ||
              !call?.isCallExpression() || call.node.arguments[0] !== callback.node) return;
          const method = call.node.callee;
          if (!t.isMemberExpression(method) || method.computed || !t.isIdentifier(method.property) ||
              !["map", "flatMap"].includes(method.property.name) || !t.isIdentifier(method.object)) return;
          const list = call.scope.getBinding(method.object.name);
          if (!list?.constant || !list.path.isVariableDeclarator() || !list.path.node.init) return;
          const array = unwrapTsExpression(list.path.node.init);
          if (!t.isArrayExpression(array)) return;
          const fields = renderedFields.get(array) ?? new Set<string>();
          fields.add(u.property.name);
          renderedFields.set(array, fields);
        } else if (t.isLogicalExpression(u)) {
          if (u.operator === "&&") {
            collectRenderedIdentifiers(u.right);
          } else {
            collectRenderedIdentifiers(u.left);
            collectRenderedIdentifiers(u.right);
          }
        } else if (t.isConditionalExpression(u)) {
          collectRenderedIdentifiers(u.consequent);
          collectRenderedIdentifiers(u.alternate);
        } else if (t.isCallExpression(u)) {
          // Array.prototype.map/filter rendering items in JSX: `STEPS.map((s) => <li>{s}</li>)`
          if (
            t.isMemberExpression(u.callee) &&
            t.isIdentifier(u.callee.property) &&
            (u.callee.property.name === "map" || u.callee.property.name === "flatMap")
          ) {
            let rootObj: t.Expression = u.callee.object;
            while (
              t.isCallExpression(rootObj) &&
              t.isMemberExpression(rootObj.callee) &&
              t.isExpression(rootObj.callee.object)
            ) {
              rootObj = rootObj.callee.object;
            }
            if (t.isIdentifier(rootObj)) {
              jsxRenderedVars.add(rootObj.name);
            }
          }
        }
      };

      collectRenderedIdentifiers(expr);
    },
  });

  // Second pass: scan strings, concatenations, and key usages
  traverse(ast, {
    JSXElement(p) {
      const tagName = getJsxTagName(p.node.openingElement);
      // Skip <script>, <style>, <code>, <pre>
      if (["script", "style", "code", "pre"].includes(tagName.toLowerCase())) {
        return;
      }

      // Detect <Trans i18nKey="...">
      if (tagName === "Trans") {
        const keyAttr = p.node.openingElement.attributes.find(
          (a): a is t.JSXAttribute =>
            t.isJSXAttribute(a) && t.isJSXIdentifier(a.name, { name: "i18nKey" })
        );
        if (keyAttr && t.isStringLiteral(keyAttr.value)) {
          const key = keyAttr.value.value;
          const line = (p.node.loc?.start.line ?? 1) + lineOffset;
          usageByKey[key] = usageByKey[key] ?? [];
          usageByKey[key].push({
            file: relFile,
            line,
            component: findEnclosingComponent(p),
            element: "Trans",
            surrounding: extractSurroundingLabels(p),
          });
        }
        return;
      }

      // Detect react-intl <FormattedMessage id="..." /> / <FormattedMessage {...messages.foo} />
      if (tagName === "FormattedMessage" || tagName === "FormattedHTMLMessage") {
        let resolvedId: string | null = null;
        for (const attr of p.node.openingElement.attributes) {
          if (t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name, { name: "id" })) {
            if (t.isStringLiteral(attr.value)) {
              resolvedId = attr.value.value;
            } else if (t.isJSXExpressionContainer(attr.value)) {
              const expr = attr.value.expression;
              if (t.isStringLiteral(expr)) {
                resolvedId = expr.value;
              } else if (
                t.isMemberExpression(expr) &&
                t.isIdentifier(expr.property, { name: "id" }) &&
                t.isMemberExpression(expr.object) &&
                t.isIdentifier(expr.object.object) &&
                t.isIdentifier(expr.object.property)
              ) {
                resolvedId =
                  definedMessageMaps.get(expr.object.object.name)?.get(expr.object.property.name) ?? null;
              }
            }
          } else if (t.isJSXSpreadAttribute(attr)) {
            const arg = attr.argument;
            if (t.isMemberExpression(arg) && t.isIdentifier(arg.object) && t.isIdentifier(arg.property)) {
              resolvedId = definedMessageMaps.get(arg.object.name)?.get(arg.property.name) ?? null;
            } else if (t.isIdentifier(arg)) {
              resolvedId = definedSingleMessages.get(arg.name) ?? null;
            }
          }
        }
        if (resolvedId) {
          const line = (p.node.loc?.start.line ?? 1) + lineOffset;
          usageByKey[resolvedId] = usageByKey[resolvedId] ?? [];
          usageByKey[resolvedId].push({
            file: relFile,
            line,
            component: findEnclosingComponent(p),
            element: findEnclosingJsxElement(p) ?? tagName,
            surrounding: extractSurroundingLabels(p),
          });
        }
        return;
      }

      // Detect sentence-fragment JSX children like <p>You have {count} items</p>
      const meaningfulChildren = p.node.children.filter((c) => {
        if (t.isJSXText(c)) return normalizeWhitespace(c.value).length > 0;
        if (t.isJSXExpressionContainer(c) && !t.isJSXEmptyExpression(c.expression)) return true;
        return false;
      });
      const textChildren = meaningfulChildren.filter((c): c is t.JSXText => t.isJSXText(c));
      const exprChildren = meaningfulChildren.filter((c): c is t.JSXExpressionContainer =>
        t.isJSXExpressionContainer(c)
      );

      if (textChildren.length >= 1 && exprChildren.length >= 1) {
        const combinedText = textChildren.map((c) => normalizeWhitespace(c.value)).join(" ");
        const hasDynamicExpr = exprChildren.some(
          (e) =>
            !t.isCallExpression(e.expression) ||
            !(
              t.isIdentifier(e.expression.callee) &&
              (e.expression.callee.name === "t" ||
                translatorNamespaces.has(e.expression.callee.name))
            )
        );
        if (hasDynamicExpr && isLikelyUserFacingText(combinedText)) {
          const line = (p.node.loc?.start.line ?? 1) + lineOffset;
          concatenations.push({
            file: relFile,
            line,
            column: p.node.loc?.start.column ?? 0,
            expression: getSnippet(p.node.loc?.start.line ?? 1),
            reason: `Sentence split across JSX text and expression inside <${tagName}>. Extract as a single parameterized translation key.`,
            component: findEnclosingComponent(p),
          });
        }
      }
    },

    JSXText(p) {
      const parentEl = p.parentPath?.node;
      if (t.isJSXElement(parentEl)) {
        const tag = getJsxTagName(parentEl.openingElement);
        if (["script", "style", "code", "pre", "Trans"].includes(tag)) return;
      }
      const text = normalizeWhitespace(p.node.value);
      if (!isLikelyUserFacingText(text)) return;

      const line = (p.node.loc?.start.line ?? 1) + lineOffset;
      hardcodedStrings.push({
        file: relFile,
        line,
        column: p.node.loc?.start.column ?? 0,
        text,
        kind: "jsx-text",
        component: findEnclosingComponent(p),
        snippet: getSnippet(p.node.loc?.start.line ?? 1),
      });
    },

    JSXExpressionContainer(p) {
      // Only inspect JSX child expressions (not JSXAttribute values, which JSXAttribute handles)
      if (t.isJSXAttribute(p.parent)) return;
      const found: Array<{ text: string; line: number; col: number }> = [];
      collectJsxExprStrings(p.node.expression, found);
      const comp = findEnclosingComponent(p);
      for (const f of found) {
        hardcodedStrings.push({
          file: relFile,
          line: f.line + lineOffset,
          column: f.col,
          text: f.text,
          kind: "jsx-text",
          component: comp,
          snippet: getSnippet(f.line),
        });
      }
    },

    AssignmentExpression(p) {
      const { left, right } = p.node;
      if (!t.isMemberExpression(left) || left.computed || !t.isIdentifier(left.property)) return;
      if (!["textContent", "innerText"].includes(left.property.name)) return;
      const found: Array<{ text: string; line: number; col: number }> = [];
      const binding = t.isIdentifier(right) ? p.scope.getBinding(right.name) : undefined;
      const value = binding?.constant && binding.path.isVariableDeclarator() ? binding.path.node.init : right;
      if (!value || (t.isIdentifier(right) && jsxRenderedVars.has(right.name))) return;
      collectJsxExprStrings(value, found);
      for (const item of found) {
        if (hardcodedStrings.some(entry => entry.line === item.line + lineOffset && entry.column === item.col)) continue;
        hardcodedStrings.push({
          file: relFile, line: item.line + lineOffset, column: item.col, text: item.text,
          kind: "template-text", component: findEnclosingComponent(p), snippet: getSnippet(item.line),
        });
      }
    },

    AssignmentPattern(p) {
      // Component default props: { heading = "No projects yet", description = "..." }
      if (t.isIdentifier(p.node.left) && t.isStringLiteral(p.node.right)) {
        if (!/^h[1-6]$/.test(p.node.right.value) && isUserFacingPropName(p.node.left.name) && isLikelyUserFacingText(p.node.right.value)) {
          const line = (p.node.right.loc?.start.line ?? 1) + lineOffset;
          hardcodedStrings.push({
            file: relFile,
            line,
            column: p.node.right.loc?.start.column ?? 0,
            text: normalizeWhitespace(p.node.right.value),
            kind: "attribute",
            attribute: p.node.left.name,
            component: findEnclosingComponent(p),
            snippet: getSnippet(p.node.right.loc?.start.line ?? 1),
          });
        }
      }
    },

    VariableDeclarator(p) {
      if (!t.isIdentifier(p.node.id) || !p.node.init) return;
      const varName = p.node.id.name;
      const unwrappedInit = unwrapTsExpression(p.node.init);

      // 1. String literals / conditionals / logical fallbacks in variable initializers flowing into JSX
      if (
        jsxRenderedVars.has(varName) &&
        (t.isStringLiteral(unwrappedInit) ||
          t.isConditionalExpression(unwrappedInit) ||
          t.isLogicalExpression(unwrappedInit))
      ) {
        const found: Array<{ text: string; line: number; col: number }> = [];
        collectJsxExprStrings(unwrappedInit, found);
        const comp = findEnclosingComponent(p);
        for (const f of found) {
          hardcodedStrings.push({
            file: relFile,
            line: f.line + lineOffset,
            column: f.col,
            text: f.text,
            kind: "jsx-text",
            component: comp,
            snippet: getSnippet(f.line),
          });
        }
        return;
      }

      // 2. `as const` / string arrays rendered in JSX (e.g. `const STEPS = ["Shipping", ...] as const`)
      if (jsxRenderedVars.has(varName) && t.isArrayExpression(unwrappedInit)) {
        const comp = findEnclosingComponent(p) ?? varName;
        for (const el of unwrappedInit.elements) {
          if (el && t.isStringLiteral(el) && isLikelyUserFacingText(el.value)) {
            const line = (el.loc?.start.line ?? 1) + lineOffset;
            hardcodedStrings.push({
              file: relFile,
              line,
              column: el.loc?.start.column ?? 0,
              text: normalizeWhitespace(el.value),
              kind: "jsx-text",
              component: comp,
              snippet: getSnippet(el.loc?.start.line ?? 1),
            });
          }
        }
        return;
      }

      // 3. Next.js `export const metadata = { title: "...", description: "..." }`
      // and module-level user message maps like `ERROR_MESSAGES = { network: "Check your internet..." }`
      if (!t.isObjectExpression(unwrappedInit)) return;
      const isMetadata = varName === "metadata";
      const isMessageMap = /(?:MESSAGE|ERROR|LABEL|COPY|TEXT|TITLE|PROMPT|ALERT)/i.test(varName);
      if (!isMetadata && !isMessageMap) return;

      for (const prop of unwrappedInit.properties) {
        if (!t.isObjectProperty(prop) || !t.isStringLiteral(prop.value)) continue;
        const propName = t.isIdentifier(prop.key)
          ? prop.key.name
          : t.isStringLiteral(prop.key)
            ? prop.key.value
            : "";
        if (isMetadata && !["title", "description", "applicationName"].includes(propName)) continue;
        if (!isLikelyUserFacingText(prop.value.value)) continue;
        if (/^textSizes?$/i.test(varName) && /^text-[a-z0-9]+$/i.test(prop.value.value)) continue;
        const line = (prop.value.loc?.start.line ?? 1) + lineOffset;
        hardcodedStrings.push({
          file: relFile,
          line,
          column: prop.value.loc?.start.column ?? 0,
          text: normalizeWhitespace(prop.value.value),
          kind: "attribute",
          attribute: propName || varName,
          component: varName,
          snippet: getSnippet(prop.value.loc?.start.line ?? 1),
        });
      }
    },

    ReturnStatement(p) {
      const value = p.node.argument;
      if (!t.isStringLiteral(value) || !isLikelyUserFacingText(value.value)) return;
      const fn = p.getFunctionParent()?.node;
      if (!t.isFunctionDeclaration(fn) || !/(?:message|label|title|caption|heading|tooltip|text)$/i.test(fn.id?.name ?? "")) return;
      hardcodedStrings.push({
        file: relFile, line: (value.loc?.start.line ?? 1) + lineOffset,
        column: value.loc?.start.column ?? 0, text: normalizeWhitespace(value.value),
        kind: "jsx-text", component: fn.id?.name, snippet: getSnippet(value.loc?.start.line ?? 1),
      });
    },

    ObjectProperty(p) {
      const { key, value } = p.node;
      if (!t.isStringLiteral(value) || !isLikelyUserFacingText(value.value)) return;
      const name = t.isIdentifier(key) ? key.name : t.isStringLiteral(key) ? key.value : "";
      const array = p.parentPath.parentPath;
      const rendered = !p.node.computed && array?.isArrayExpression() && renderedFields.get(array.node)?.has(name);
      if (!rendered && !isUserFacingPropName(name) && name !== "message") return;
      // Navigation model labels and toast actions are also rendered outside JSX.
      const menuItem = name === "label" && array?.isArrayExpression() && (
        (array.parentPath.isObjectProperty() && t.isIdentifier(array.parentPath.node.key, { name: "menu" })) ||
        (p.parentPath.isObjectExpression() && p.parentPath.node.properties.some(prop =>
          t.isObjectProperty(prop) && !prop.computed && (
            (t.isIdentifier(prop.key, { name: "menu" }) && t.isArrayExpression(prop.value)) ||
            (t.isIdentifier(prop.key, { name: "isLogout" }) && t.isBooleanLiteral(prop.value, { value: true }))
          )))
      );
      const link = (name === "label" || (options?.svelteConfig && name === "title")) && p.parentPath.isObjectExpression() &&
        p.parentPath.node.properties.some(prop => t.isObjectProperty(prop) &&
          t.isIdentifier(prop.key) && (["href", "to"].includes(prop.key.name) || (options?.svelteConfig && prop.key.name === "route")));
      let parent = p.parentPath.parentPath;
      while (parent?.isArrayExpression() || parent?.isObjectProperty() || parent?.isObjectExpression()) parent = parent.parentPath;
      const toast = parent?.isCallExpression() && t.isMemberExpression(parent.node.callee) &&
        t.isIdentifier(parent.node.callee.object, { name: "toast" }) &&
        t.isIdentifier(parent.node.callee.property, { name: "add" });
      const bound = parent?.isVariableDeclarator() && t.isIdentifier(parent.node.id) &&
        options?.templateModels?.get(parent.node.id.name) === name;
      if (!rendered && !bound && !menuItem && !link && !toast && !(parent?.isJSXExpressionContainer() && parent.parentPath.isJSXAttribute())) return;
      hardcodedStrings.push({
        file: relFile, line: (value.loc?.start.line ?? 1) + lineOffset,
        column: value.loc?.start.column ?? 0, text: normalizeWhitespace(value.value),
        kind: "attribute", attribute: name, component: findEnclosingComponent(p),
        snippet: getSnippet(value.loc?.start.line ?? 1),
      });
    },

    LogicalExpression(p) {
      // Fallback user message in helper functions: `ERROR_MESSAGES[code] ?? "Unknown error"`
      if (p.node.operator !== "??" && p.node.operator !== "||") return;
      if (p.findParent((anc) => t.isJSXExpressionContainer(anc.node))) return;
      if (!t.isStringLiteral(p.node.right)) return;
      const txt = normalizeWhitespace(p.node.right.value);
      if (!isLikelyUserFacingText(txt) || !txt.includes(" ")) return;
      if (t.isMemberExpression(p.node.left)) {
        const line = (p.node.right.loc?.start.line ?? 1) + lineOffset;
        hardcodedStrings.push({
          file: relFile,
          line,
          column: p.node.right.loc?.start.column ?? 0,
          text: txt,
          kind: "jsx-text",
          component: findEnclosingComponent(p),
          snippet: getSnippet(p.node.right.loc?.start.line ?? 1),
        });
      }
    },

    JSXAttribute(p) {
      if (!t.isJSXIdentifier(p.node.name)) return;
      const attrName = p.node.name.name;

      // Inspect inline style={{ width: 96, whiteSpace: "nowrap", overflow: "hidden" }}
      if (
        attrName === "style" &&
        t.isJSXExpressionContainer(p.node.value) &&
        t.isObjectExpression(p.node.value.expression)
      ) {
        const line = (p.node.loc?.start.line ?? 1) + lineOffset;
        const comp = findEnclosingComponent(p);
        const snippet = getSnippet(p.node.loc?.start.line ?? 1);
        for (const risk of inspectInlineStyleObject(p.node.value.expression)) {
          layoutRisks.push({
            file: relFile,
            line,
            kind: risk.kind,
            constraint: risk.constraint,
            component: comp,
            suggestion: risk.suggestion,
            snippet,
          });
        }
        return;
      }

      // Inspect className / class (static strings, template literals, cn()/clsx(), CSS modules styles.foo, and plain CSS classes)
      if (attrName === "className" || attrName === "class") {
        const classStrings: string[] = [];
        const cssModuleProps: string[] = [];
        if (t.isStringLiteral(p.node.value)) {
          classStrings.push(p.node.value.value);
        } else if (t.isJSXExpressionContainer(p.node.value)) {
          classStrings.push(...extractClassLiteralsFromExpr(p.node.value.expression));
          const expr = p.node.value.expression;
          if (t.isMemberExpression(expr) && t.isIdentifier(expr.property)) {
            cssModuleProps.push(expr.property.name);
          }
        }
        const combined = classStrings.join(" ").trim();
        const line = (p.node.loc?.start.line ?? 1) + lineOffset;
        const comp = findEnclosingComponent(p);
        const snippet = getSnippet(p.node.loc?.start.line ?? 1);
        if (combined) {
          for (const risk of inspectLayoutClasses(combined)) {
            layoutRisks.push({
              file: relFile,
              line,
              kind: risk.kind,
              constraint: risk.constraint,
              component: comp,
              suggestion: risk.suggestion,
              snippet,
            });
          }
        }
        // Match CSS Modules (styles.foo) & plain CSS classes against indexed .css/.module.css rules
        if (cssRulesByClass && cssRulesByClass.size > 0) {
          const allClassTokens = [...new Set([...cssModuleProps, ...combined.split(/\s+/).filter(Boolean)])];
          for (const tok of allClassTokens) {
            const matchedRules = cssRulesByClass.get(tok);
            if (matchedRules) {
              layoutRisks.push(...cssRulesToFindings(matchedRules, undefined, comp));
            }
          }
        }
        return;
      }

      const tooltip = attrName === "content" && t.isJSXOpeningElement(p.parent) && /Tooltip$/.test(getJsxTagName(p.parent));
      if (!tooltip && !isUserFacingPropName(attrName)) return;

      // Skip react-intl <FormattedMessage defaultMessage="..." description="..." />
      if (t.isJSXOpeningElement(p.parent)) {
        const parentTag = getJsxTagName(p.parent);
        if (
          (parentTag === "FormattedMessage" || parentTag === "FormattedHTMLMessage") &&
          (attrName === "defaultMessage" || attrName === "description")
        ) {
          return;
        }
      }

      let literalText: string | null = null;
      if (t.isStringLiteral(p.node.value)) {
        literalText = p.node.value.value;
      } else if (
        t.isJSXExpressionContainer(p.node.value) &&
        t.isStringLiteral(p.node.value.expression)
      ) {
        literalText = p.node.value.expression.value;
      }

      if (literalText && isLikelyUserFacingText(literalText)) {
        const line = (p.node.loc?.start.line ?? 1) + lineOffset;
        hardcodedStrings.push({
          file: relFile,
          line,
          column: p.node.loc?.start.column ?? 0,
          text: normalizeWhitespace(literalText),
          kind: "attribute",
          attribute: attrName,
          component: findEnclosingComponent(p),
          snippet: getSnippet(p.node.loc?.start.line ?? 1),
        });
      }
    },

    CallExpression(p) {
      options?.onCall?.(p);
      const callee = p.node.callee;
      const line = (p.node.loc?.start.line ?? 1) + lineOffset;

      // Inline catalogs supplied to createTranslator bypass the project's locale files.
      if (p.get("callee").referencesImport("next-intl", "createTranslator")) {
        const options = p.node.arguments[0];
        if (t.isObjectExpression(options)) {
          const pending: t.ObjectExpression[] = [];
          for (const prop of options.properties) {
            if (!t.isObjectProperty(prop) || prop.computed || !t.isObjectExpression(prop.value)) continue;
            if (t.isIdentifier(prop.key, { name: "messages" }) || t.isStringLiteral(prop.key, { value: "messages" })) {
              pending.push(prop.value);
            }
          }
          for (const group of pending) {
            for (const prop of group.properties) {
              if (!t.isObjectProperty(prop)) continue;
              const value = prop.value;
              if (t.isObjectExpression(value)) pending.push(value);
              if (!t.isStringLiteral(value) || !isLikelyUserFacingText(value.value)) continue;
              const row = value.loc?.start.line ?? 1;
              hardcodedStrings.push({
                file: relFile, line: row + lineOffset, column: value.loc?.start.column ?? 0,
                text: normalizeWhitespace(value.value), kind: "attribute", attribute: "messages",
                component: findEnclosingComponent(p), snippet: getSnippet(row),
              });
            }
          }
        }
      }

      if (t.isMemberExpression(callee) && t.isIdentifier(callee.property, { name: "setAttribute" })) {
        const [attr, value] = p.node.arguments;
        if (t.isStringLiteral(attr) && isUserFacingPropName(attr.value) && t.isExpression(value)) {
          const found: Array<{ text: string; line: number; col: number }> = [];
          collectJsxExprStrings(value, found);
          for (const item of found) {
            hardcodedStrings.push({
              file: relFile, line: item.line + lineOffset, column: item.col, text: item.text,
              kind: "attribute", attribute: attr.value, component: findEnclosingComponent(p),
              snippet: getSnippet(item.line),
            });
          }
        }
      }

      // 0a. react-intl defineMessages({ k: { id: "foo.bar", defaultMessage: "..." } }) / defineMessage({ id: "..." })
      if (t.isIdentifier(callee) && (callee.name === "defineMessages" || callee.name === "defineMessage")) {
        const arg0 = p.node.arguments[0];
        if (arg0 && t.isObjectExpression(arg0)) {
          if (callee.name === "defineMessage") {
            const msgId = readDescriptorId(arg0);
            if (msgId) {
              usageByKey[msgId] = usageByKey[msgId] ?? [];
              usageByKey[msgId].push({
                file: relFile,
                line: (arg0.loc?.start.line ?? line) + lineOffset,
                component: findEnclosingComponent(p),
                element: "defineMessage",
                surrounding: [],
              });
            }
          } else {
            for (const prop of arg0.properties) {
              if (!t.isObjectProperty(prop) || !t.isObjectExpression(prop.value)) continue;
              const msgId = readDescriptorId(prop.value);
              if (msgId) {
                usageByKey[msgId] = usageByKey[msgId] ?? [];
                usageByKey[msgId].push({
                  file: relFile,
                  line: (prop.loc?.start.line ?? line) + lineOffset,
                  component: findEnclosingComponent(p),
                  element: "defineMessages",
                  surrounding: [],
                });
              }
            }
          }
        }
        return;
      }

      // 0b. react-intl intl.formatMessage(descriptor, values) / formatMessage(descriptor, values)
      const isFormatMessage =
        (t.isIdentifier(callee) && callee.name === "formatMessage") ||
        (t.isMemberExpression(callee) && t.isIdentifier(callee.property, { name: "formatMessage" }));
      if (isFormatMessage && p.node.arguments[0]) {
        const arg0 = p.node.arguments[0];
        let resolvedId: string | null = null;
        if (t.isObjectExpression(arg0)) {
          resolvedId = readDescriptorId(arg0);
        } else if (t.isMemberExpression(arg0) && t.isIdentifier(arg0.object) && t.isIdentifier(arg0.property)) {
          resolvedId = definedMessageMaps.get(arg0.object.name)?.get(arg0.property.name) ?? null;
        } else if (t.isIdentifier(arg0)) {
          resolvedId = definedSingleMessages.get(arg0.name) ?? null;
        }
        if (resolvedId) {
          usageByKey[resolvedId] = usageByKey[resolvedId] ?? [];
          usageByKey[resolvedId].push({
            file: relFile,
            line,
            component: findEnclosingComponent(p),
            element: findEnclosingJsxElement(p),
            surrounding: extractSurroundingLabels(p),
          });
        }
        return;
      }

      // 1. i18n key usage: t("key"), i18n.t("key"), or custom translator variable
      let matchedTranslator: string | null = null;
      if (t.isIdentifier(callee)) {
        if (callee.name === "t" || callee.name === "$t" || translatorNamespaces.has(callee.name)) {
          matchedTranslator = callee.name;
        }
      } else if (
        t.isMemberExpression(callee) &&
        t.isIdentifier(callee.property) &&
        (callee.property.name === "t" || callee.property.name === "rich" || callee.property.name === "raw")
      ) {
        if (t.isIdentifier(callee.object)) {
          if (
            callee.object.name === "i18n" ||
            callee.object.name === "i18next" ||
            callee.object.name === "t" ||
            translatorNamespaces.has(callee.object.name)
          ) {
            matchedTranslator = callee.object.name;
          }
        }
      }

      if (matchedTranslator && p.node.arguments[0]) {
        const arg0 = p.node.arguments[0];
        const ns = translatorNamespaces.get(matchedTranslator) ?? "";
        let keyPrefix = translatorKeyPrefixes.get(matchedTranslator) ?? "";
        const arg1 = p.node.arguments[1];
        if (arg1 && t.isObjectExpression(arg1)) {
          const kpProp = arg1.properties.find(
            (prop): prop is t.ObjectProperty =>
              t.isObjectProperty(prop) &&
              t.isIdentifier(prop.key, { name: "keyPrefix" }) &&
              t.isStringLiteral(prop.value)
          );
          if (kpProp && t.isStringLiteral(kpProp.value)) {
            keyPrefix = kpProp.value.value;
          }
        }
        if (t.isStringLiteral(arg0)) {
          // Guarded optional lookup: e.g. `t.has("subtitle") && t("subtitle")` or `if (t.has("subtitle")) { t("subtitle") }`
          const rawLiteral = arg0.value;
          const isGuardedByHas = Boolean(
            p.findParent((anc) => {
              const checkTest = (test: t.Expression | null | undefined): boolean => {
                if (!test) return false;
                if (
                  t.isCallExpression(test) &&
                  t.isMemberExpression(test.callee) &&
                  t.isIdentifier(test.callee.property, { name: "has" }) &&
                  test.arguments[0] &&
                  t.isStringLiteral(test.arguments[0]) &&
                  test.arguments[0].value === rawLiteral
                ) {
                  return true;
                }
                if (t.isLogicalExpression(test)) {
                  return checkTest(test.left) || checkTest(test.right);
                }
                return false;
              };
              if (t.isLogicalExpression(anc.node) && anc.node.operator === "&&") {
                return checkTest(anc.node.left);
              }
              if (t.isConditionalExpression(anc.node)) {
                return checkTest(anc.node.test);
              }
              if (t.isIfStatement(anc.node)) {
                return checkTest(anc.node.test);
              }
              return false;
            })
          );
          if (isGuardedByHas) return;

          // Support react-i18next namespace separator `t("common:save")` -> `common.save`
          let fullKey: string;
          if (rawLiteral.includes(":")) {
            const [explicitNs, rest] = rawLiteral.split(":", 2);
            const parts = [explicitNs, keyPrefix, rest].filter(Boolean);
            fullKey = parts.join(".");
          } else {
            const prefixed =
              keyPrefix && !rawLiteral.startsWith(`${keyPrefix}.`)
                ? `${keyPrefix}.${rawLiteral}`
                : rawLiteral;
            fullKey =
              ns && !prefixed.startsWith(`${ns}.`)
                ? `${ns}.${prefixed}`
                : prefixed;
          }
          usageByKey[fullKey] = usageByKey[fullKey] ?? [];
          usageByKey[fullKey].push({
            file: relFile,
            line,
            component: findEnclosingComponent(p),
            element: findEnclosingJsxElement(p),
            surrounding: extractSurroundingLabels(p),
          });
        } else {
          // Dynamic key usage (e.g. t(item.labelKey), t(code)) -> record namespace uncertainty
          dynamicKeyNamespaces.add(ns || "*");
        }
        return;
      }

      // 2. Toast / alert / window.alert / notification hardcoded strings
      let isToastCall = false;
      if (t.isIdentifier(callee) && TOAST_CALLEES.has(callee.name)) {
        isToastCall = true;
      } else if (
        t.isMemberExpression(callee) &&
        t.isIdentifier(callee.object) &&
        (TOAST_CALLEES.has(callee.object.name) || callee.object.name === "window") &&
        t.isIdentifier(callee.property) &&
        TOAST_METHODS.has(callee.property.name)
      ) {
        isToastCall = true;
      }

      if (isToastCall && p.node.arguments[0]) {
        const arg0 = p.node.arguments[0];
        if (t.isStringLiteral(arg0) && isLikelyUserFacingText(arg0.value)) {
          hardcodedStrings.push({
            file: relFile,
            line,
            column: p.node.loc?.start.column ?? 0,
            text: normalizeWhitespace(arg0.value),
            kind: "toast",
            component: findEnclosingComponent(p),
            snippet: getSnippet(p.node.loc?.start.line ?? 1),
          });
        }
        return;
      }

      // 3. Schema validation messages (e.g. z.string().email("Please enter a valid email address"))
      if (
        t.isMemberExpression(callee) &&
        t.isIdentifier(callee.property) &&
        ZOD_VALIDATION_METHODS.has(callee.property.name)
      ) {
        for (const arg of p.node.arguments) {
          if (t.isStringLiteral(arg) && isLikelyUserFacingText(arg.value) && arg.value.includes(" ")) {
            hardcodedStrings.push({
              file: relFile,
              line,
              column: arg.loc?.start.column ?? 0,
              text: normalizeWhitespace(arg.value),
              kind: "toast",
              component: findEnclosingComponent(p),
              snippet: getSnippet(p.node.loc?.start.line ?? 1),
            });
          }
        }
      }
      // 4. String arguments passed to React useState setters whose state variable is rendered in JSX
      if (t.isIdentifier(callee) && useStateSetters.has(callee.name) && p.node.arguments[0]) {
        const stateVar = useStateSetters.get(callee.name)!;
        const arg0 = p.node.arguments[0];
        if (jsxRenderedVars.has(stateVar) && t.isExpression(arg0)) {
          const found: Array<{ text: string; line: number; col: number }> = [];
          collectJsxExprStrings(arg0, found);
          const comp = findEnclosingComponent(p);
          for (const f of found) {
            hardcodedStrings.push({
              file: relFile,
              line: f.line + lineOffset,
              column: f.col,
              text: f.text,
              kind: "jsx-text",
              component: comp,
              snippet: getSnippet(f.line),
            });
          }
        }
      }
    },

    BinaryExpression(p) {
      if (p.node.operator !== "+") return;
      if (t.isBinaryExpression(p.parent) && p.parent.operator === "+") return;

      if (isThrownErrorMessage(p)) return;
      const parts = collectBinaryParts(p.node);
      const stringParts = parts.filter((part): part is t.StringLiteral => t.isStringLiteral(part));
      const dynamicParts = parts.filter((part) => !t.isStringLiteral(part));

      if (stringParts.length === 0 || dynamicParts.length === 0) return;

      // Suppress HTTP auth headers ("Bearer " + token) and header objects
      if (stringParts.some((s) => AUTH_HEADER_PREFIX_RE.test(s.value))) return;
      const parentObjProp = p.findParent((anc) => t.isObjectProperty(anc.node));
      if (
        parentObjProp &&
        t.isObjectProperty(parentObjProp.node) &&
        t.isIdentifier(parentObjProp.node.key) &&
        /^(?:authorization|cookie|accept|content-type|x-)/i.test(parentObjProp.node.key.name)
      ) {
        return;
      }

      const joined = stringParts.map((s) => s.value).join(" ");
      if (SQL_QUERY_RE.test(joined)) return;

      if (
        isLikelyUserFacingText(joined) &&
        /[a-zA-Z\p{L}]{2,}/u.test(joined) &&
        !joined.startsWith("/") &&
        !joined.startsWith("http") &&
        stringParts.some((s) => /\s/.test(s.value) || /^[A-Z]/.test(s.value.trim()))
      ) {
        const parentCall = p.findParent((anc) => t.isCallExpression(anc.node));
        if (parentCall && t.isCallExpression(parentCall.node)) {
          const c = parentCall.node.callee;
          if (
            t.isMemberExpression(c) &&
            t.isIdentifier(c.object) &&
            LOGGER_CALLEES.has(c.object.name)
          ) {
            return;
          }
        }
        const parentNew = p.findParent((anc) => t.isNewExpression(anc.node));
        if (parentNew && t.isNewExpression(parentNew.node)) {
          return;
        }

        const line = (p.node.loc?.start.line ?? 1) + lineOffset;
        concatenations.push({
          file: relFile,
          line,
          column: p.node.loc?.start.column ?? 0,
          expression: getSnippet(p.node.loc?.start.line ?? 1),
          reason: "String concatenation with '+' breaks word order in other languages. Use a parameterized translation string.",
          component: findEnclosingComponent(p),
        });
      }
    },

    TaggedTemplateExpression(p) {
      // Inspect styled-components / emotion template literals: styled.button`width: 96px; overflow: hidden;`, css`...`
      const tag = p.node.tag;
      const isStyled =
        (t.isMemberExpression(tag) && t.isIdentifier(tag.object, { name: "styled" })) ||
        (t.isCallExpression(tag) && t.isIdentifier(tag.callee, { name: "styled" })) ||
        t.isIdentifier(tag, { name: "css" });
      if (!isStyled) return;
      const cssBody = p.node.quasi.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" ");
      const line = (p.node.loc?.start.line ?? 1) + lineOffset;
      const comp = findEnclosingComponent(p);
      const snippet = getSnippet(p.node.loc?.start.line ?? 1);
      for (const risk of inspectCssDeclarationBlock(cssBody)) {
        layoutRisks.push({
          file: relFile,
          line,
          kind: risk.kind,
          constraint: `styled/css (${risk.constraint})`,
          component: comp,
          suggestion: risk.suggestion,
          snippet,
        });
      }
    },

    TemplateLiteral(p) {
      if (p.node.expressions.length === 0) return;
      if (t.isTaggedTemplateExpression(p.parent)) return;
      if (isThrownErrorMessage(p)) return;
      if (p.node.leadingComments?.some(comment => comment.value.trim().toLowerCase() === "graphql")) return;
      const parent = p.parent;
      const memberCall = t.isCallExpression(parent) && t.isMemberExpression(parent.callee) &&
        !parent.callee.computed && t.isIdentifier(parent.callee.property) ? parent.callee.property.name : undefined;
      if (memberCall && ["querySelector", "querySelectorAll", "closest", "matches"].includes(memberCall)) return;
      if (/^\s*user-agent:\s*/i.test(p.node.quasis[0].value.raw) && /robots\.txt\.[jt]s$/.test(relFile)) return;

      const target = t.isAssignmentExpression(parent) && t.isMemberExpression(parent.left) ? parent.left : undefined;
      if (target && !target.computed && t.isIdentifier(target.property, { name: "className" })) return;
      if (target && t.isMemberExpression(target.object) && t.isIdentifier(target.object.property, { name: "style" })) return;

      const header = memberCall === "set" && t.isCallExpression(parent) && parent.arguments[1] === p.node
        ? parent.arguments[0] : target?.property;
      if (
        ((t.isStringLiteral(header) && /^authorization$/i.test(header.value)) ||
          (target && !target.computed && t.isIdentifier(header) && /^authorization$/i.test(header.name))) &&
        p.node.expressions.length === 1 &&
        AUTH_HEADER_PREFIX_RE.test(p.node.quasis[0].value.raw) &&
        p.node.quasis[1]?.value.raw === ""
      ) return;

      // Skip non-user-facing JSX attributes (className, href, src, etc.)
      const parentAttr = p.findParent((anc) => t.isJSXAttribute(anc.node));
      if (
        parentAttr &&
        t.isJSXAttribute(parentAttr.node) &&
        t.isJSXIdentifier(parentAttr.node.name) &&
        !isUserFacingPropName(parentAttr.node.name.name)
      ) {
        return;
      }
      // Skip logger/console calls (logger.info(`User ${u} signed in`))
      const parentCall = p.findParent((anc) => t.isCallExpression(anc.node));
      if (parentCall && t.isCallExpression(parentCall.node)) {
        const c = parentCall.node.callee;
        if (
          (t.isMemberExpression(c) && t.isIdentifier(c.object) && LOGGER_CALLEES.has(c.object.name)) ||
          (t.isIdentifier(c) && LOGGER_CALLEES.has(c.name))
        ) {
          return;
        }
      }
      if (p.findParent((anc) => t.isNewExpression(anc.node))) return;

      const quasiText = p.node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" ");
      // Skip SQL queries & URL paths
      if (SQL_QUERY_RE.test(quasiText)) return;
      if (p.node.quasis[0]?.value.raw.trimStart().startsWith("/")) return;

      if (
        isLikelyUserFacingText(quasiText) &&
        p.node.quasis.some((q) => /\p{L}{2,}\s|\s\p{L}{2,}/u.test(q.value.raw))
      ) {
        const line = (p.node.loc?.start.line ?? 1) + lineOffset;
        concatenations.push({
          file: relFile,
          line,
          column: p.node.loc?.start.column ?? 0,
          expression: getSnippet(p.node.loc?.start.line ?? 1),
          reason: "Template literal sentence fragment breaks translation grammar/plurals. Use a parameterized translation key.",
          component: findEnclosingComponent(p),
        });
      }
    },
  });

  // Bind layoutRisks to translation keys — prefer exact same line first, then adjacent lines (±1)
  const exactLineToKey = new Map<number, string>();
  const nearLineToKey = new Map<number, string>();
  for (const [k, sites] of Object.entries(usageByKey)) {
    for (const s of sites) {
      if (s.file !== relFile) continue;
      if (!exactLineToKey.has(s.line)) exactLineToKey.set(s.line, k);
      for (const ln of [s.line - 1, s.line + 1]) {
        if (!nearLineToKey.has(ln)) nearLineToKey.set(ln, k);
      }
    }
  }
  for (const risk of layoutRisks) {
    if (!risk.key && risk.file === relFile) {
      risk.key = exactLineToKey.get(risk.line) ?? nearLineToKey.get(risk.line);
    }
  }

  return {
    hardcodedStrings,
    concatenations,
    usageByKey,
    layoutRisks,
    hardcodedFormatting,
    parseFailures,
    dynamicKeyNamespaces: [...dynamicKeyNamespaces],
  };
}

export class ReactNextAdapter implements ScannerAdapter {
  readonly id = "react-nextjs";
  readonly frameworks = ["nextjs", "react"] as const;
  readonly format = new JsonFormatAdapter("json-react", ["icu", "double-mustache"]);

  detect(rootDir: string, localesPathOverride?: string): FrameworkDetection | null {
    const pkg = readPackageJson(rootDir);
    const deps = getAllDependencies(pkg);

    const hasNext =
      Boolean(deps["next"]) ||
      fs.existsSync(path.join(rootDir, "next.config.js")) ||
      fs.existsSync(path.join(rootDir, "next.config.mjs")) ||
      fs.existsSync(path.join(rootDir, "next.config.ts"));
    const hasReact = Boolean(deps["react"]) || Boolean(deps["react-dom"]);

    const shared = ["packages/i18n/src/locales", "src/locales", "locales"].find(dir => {
      const candidate = path.resolve(rootDir, dir);
      return isRealPathWithinRoot(rootDir, candidate) && fs.statSync(candidate).isDirectory() &&
        fs.readdirSync(candidate).some(f => f.endsWith(".i18n.json"));
    });
    if (!hasNext && !hasReact && !shared) return null;

    let i18nLibrary: string | null = null;
    let placeholderSyntaxes: PlaceholderSyntax[] = ["icu", "double-mustache"];
    if (deps["next-intl"]) {
      i18nLibrary = "next-intl";
      placeholderSyntaxes = ["icu"];
    } else if (deps["react-intl"] || deps["@formatjs/intl"]) {
      i18nLibrary = "react-intl";
      placeholderSyntaxes = ["icu"];
    } else if (deps["react-i18next"] || deps["i18next"]) {
      i18nLibrary = "react-i18next";
      placeholderSyntaxes = ["double-mustache", "icu"];
    }

    const candidates = [
      ...(localesPathOverride ? [localesPathOverride] : []),
      ...(shared ? [shared] : []),
      "messages",
      "src/messages",
      "locales",
      "src/locales",
      "public/locales",
      "lib/i18n/locales",
      "i18n",
      "src/i18n",
      "app/javascript/mastodon/locales",
      "app/javascript/locales",
      "app/frontend/locales",
    ];
    const { localesDir, localeFiles } = discoverJsonLocaleFiles(rootDir, candidates);

    const notes: string[] = [];
    if (!i18nLibrary) {
      notes.push("No i18n library detected in package.json (recommended: next-intl for Next.js, react-i18next for React).");
    }

    return {
      framework: hasNext ? "nextjs" : "react",
      i18nLibrary,
      confidence: hasNext ? 0.95 : 0.9,
      localesDir,
      localeFiles,
      placeholderSyntaxes,
      notes,
    };
  }

  scanSource(
    rootDir: string,
    options: { sourcePaths: string[]; ignore: string[]; i18nLibrary?: string | null }
  ): ScanSourceResult {
    const files = walkFiles(rootDir, options.sourcePaths, options.ignore, REACT_EXTS).filter(
      (f) => {
        const rel = path.relative(rootDir, f).replace(/\\/g, "/");
        return (
          !rel.endsWith(".d.ts") &&
          !rel.includes(".test.") &&
          !rel.includes(".spec.") &&
          !rel.includes("next.config.") &&
          !rel.startsWith("audit/")
        );
      }
    );

    const hardcodedStrings: HardcodedStringFinding[] = [];
    const concatenations: ConcatenationFinding[] = [];
    const usageByKey: Record<string, UsageSite[]> = {};
    const layoutRisks: LayoutRiskFinding[] = [];
    const hardcodedFormatting: HardcodedFormattingFinding[] = [];
    const parseFailures: ParseFailure[] = [];
    const dynamicKeyNamespaces = new Set<string>();
    const cssRulesByClass = indexProjectCssLayoutRules(rootDir, options.sourcePaths, options.ignore);

    for (const absFile of files) {
      const relFile = path.relative(rootDir, absFile).replace(/\\/g, "/");
      const code = readSourceFile(absFile);
      if (relFile.endsWith(".html")) {
        scanHtml(code, relFile, hardcodedStrings);
        continue;
      }
      const res = scanJsTsFile(absFile, relFile, code, { cssRulesByClass });
      hardcodedStrings.push(...res.hardcodedStrings);
      concatenations.push(...res.concatenations);
      layoutRisks.push(...res.layoutRisks);
      hardcodedFormatting.push(...res.hardcodedFormatting);
      parseFailures.push(...res.parseFailures);
      for (const ns of res.dynamicKeyNamespaces) dynamicKeyNamespaces.add(ns);
      for (const [k, sites] of Object.entries(res.usageByKey)) {
        usageByKey[k] = [...(usageByKey[k] ?? []), ...sites];
      }
    }

    return {
      filesScanned: files.length,
      hardcodedStrings,
      concatenations,
      usageByKey,
      layoutRisks,
      hardcodedFormatting,
      parseFailures,
      dynamicKeyNamespaces: [...dynamicKeyNamespaces],
    };
  }

  resolveTargetLocaleFile(
    rootDir: string,
    sourceLocale: string,
    targetLocale: string,
    sourceFile: string
  ): string {
    const safeLocale = validateLocaleTag(targetLocale, "targetLocale");
    const confinedSource = resolveConfinedPath(rootDir, sourceFile, { label: "sourceFile" });
    const dir = path.dirname(confinedSource);
    const base = path.basename(confinedSource);
    let candidate: string;
    if (base.endsWith(".i18n.json")) {
      candidate = path.join(dir, `${safeLocale}.i18n.json`);
    } else if (base === `${sourceLocale}.json`) {
      candidate = path.join(dir, `${safeLocale}.json`);
    } else if (path.basename(dir) === sourceLocale) {
      candidate = path.join(path.dirname(dir), safeLocale, base);
    } else {
      candidate = path.join(dir, `${safeLocale}.json`);
    }
    return resolveConfinedPath(rootDir, candidate, { label: "targetLocaleFile" });
  }
}
