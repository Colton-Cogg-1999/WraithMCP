import { parseExpression } from "@babel/parser";
import * as t from "@babel/types";
import { countCall, type CountCall } from "./vue-count.js";
import { renderedLiterals } from "./template-literals.js";
import { scanHtml } from "./html.js";
import fs from "node:fs";
import path from "node:path";
import { parse as parseSfc } from "@vue/compiler-sfc";
import { HardcodedFormattingFinding } from "../core/formatting-scanner.js";
import { resolveConfinedPath, validateLocaleTag } from "../core/security.js";
import { UsageSite } from "../core/types.js";
import { JsonFormatAdapter } from "../formats/json.js";
import { scanJsTsFile } from "./react.js";
import {
  ConcatenationFinding,
  FrameworkDetection,
  HardcodedStringFinding,
  LayoutRiskFinding,
  ScannerAdapter,
  ScanSourceResult,
} from "./types.js";
import {
  discoverJsonLocaleFiles,
  getAllDependencies,
  inspectLayoutClasses,
  isLikelyUserFacingText,
  normalizeWhitespace,
  readSourceFile, readPackageJson,
  USER_FACING_ATTRIBUTES,
  walkFiles,
} from "./utils.js";

const VUE_EXTS = new Set([".html", ".vue", ".ts", ".js"]);

interface VueAstNode {
  type: number;
  tag?: string;
  content?: string | VueAstNode;
  children?: VueAstNode[];
  props?: VueAstNode[];
  name?: string;
  value?: { content?: string };
  exp?: { content?: string; loc?: { start: { line: number; column: number } } };
  arg?: { content?: string };
  loc?: { start: { line: number; column: number } };
}

function optionLabels(source: string): t.StringLiteral[] {
  let expr: t.Expression;
  try { expr = parseExpression(source); } catch { return []; }
  const labels: t.StringLiteral[] = [];
  const map = t.isObjectExpression(expr);
  for (const item of t.isArrayExpression(expr) ? expr.elements : [expr]) {
    if (!t.isObjectExpression(item)) continue;
    for (const prop of item.properties) {
      if (!t.isObjectProperty(prop) || prop.computed || !t.isStringLiteral(prop.value)) continue;
      if (map || t.isIdentifier(prop.key, { name: "label" }) || t.isStringLiteral(prop.key, { value: "label" })) {
        labels.push(prop.value);
      }
    }
  }
  return labels;
}

function walkVueTemplate(
  node: VueAstNode,
  relFile: string,
  componentName: string,
  lines: string[],
  out: {
    templateModels: Map<string, "message" | "label">;
    hardcoded: HardcodedStringFinding[];
    concats: ConcatenationFinding[];
    usageByKey: Record<string, UsageSite[]>;
    layoutRisks: LayoutRiskFinding[];
  },
  parentTag?: string
): void {
  const line = node.loc?.start.line ?? 1;
  const col = node.loc?.start.column ?? 0;
  const snippet = (lines[line - 1] ?? "").trim().slice(0, 120);

  // NodeTypes.TEXT === 2
  if (node.type === 2 && typeof node.content === "string") {
    const text = normalizeWhitespace(node.content);
    if (isLikelyUserFacingText(text) && !["script", "style", "code", "pre"].includes(parentTag ?? "")) {
      out.hardcoded.push({
        file: relFile,
        line,
        column: col,
        text,
        kind: "template-text",
        component: componentName,
        snippet,
      });
    }
  }

  // NodeTypes.INTERPOLATION === 5
  if (node.type === 5 && node.content && typeof node.content !== "string") {
    const expr = typeof node.content.content === "string" ? node.content.content : "";
    for (const m of expr.matchAll(/(?:\$t|\bt)\(\s*(['"])([^'"]+)\1\s*(?=[,)])/g)) {
      const key = m[2];
      out.usageByKey[key] = out.usageByKey[key] ?? [];
      out.usageByKey[key].push({
        file: relFile,
        line,
        component: componentName,
        element: parentTag,
        surrounding: [],
      });
    }
    for (const text of renderedLiterals(expr)) {
      out.hardcoded.push({
        file: relFile,
        line,
        column: col,
        text,
        kind: "template-text",
        component: componentName,
        snippet,
      });
    }
    if (
      !/(?:\$t|\bt)\s*\(/.test(expr) &&
      /['"][^'"]*\p{L}{2,}[^'"]*['"]\s*\+|\+\s*['"][^'"]*\p{L}{2,}[^'"]*['"]/u.test(expr)
    ) {
      out.concats.push({
        file: relFile,
        line,
        column: col,
        expression: expr.trim(),
        reason: "String concatenation in Vue template breaks word order. Use a parameterized vue-i18n message.",
        component: componentName,
      });
    }
  }

  // Attributes & Directives
  if (Array.isArray(node.props)) {
    for (const prop of node.props) {
      // Attribute === 6
      if (prop.type === 6 && prop.name && prop.value?.content) {
        const pLine = prop.loc?.start.line ?? line;
        // vue-i18n <i18n-t keypath="terms">
        if (prop.name === "keypath" && (node.tag === "i18n-t" || node.tag === "i18n")) {
          const key = prop.value.content.trim();
          out.usageByKey[key] = out.usageByKey[key] ?? [];
          out.usageByKey[key].push({
            file: relFile,
            line: pLine,
            component: componentName,
            element: node.tag,
            surrounding: [],
          });
          continue;
        }
        if (prop.name === "class") {
          for (const risk of inspectLayoutClasses(prop.value.content)) {
            out.layoutRisks.push({
              file: relFile,
              line: pLine,
              kind: risk.kind,
              constraint: risk.constraint,
              component: componentName,
              suggestion: risk.suggestion,
              snippet: (lines[pLine - 1] ?? "").trim().slice(0, 120),
            });
          }
        } else if ((USER_FACING_ATTRIBUTES.has(prop.name) || prop.name === "help") && isLikelyUserFacingText(prop.value.content)) {
          out.hardcoded.push({
            file: relFile,
            line: pLine,
            column: prop.loc?.start.column ?? 0,
            text: normalizeWhitespace(prop.value.content),
            kind: "attribute",
            attribute: prop.name,
            component: componentName,
            snippet: (lines[pLine - 1] ?? "").trim().slice(0, 120),
          });
        }
      }
      // Directive === 7 (e.g. :placeholder="$t('search')", v-t="'save'")
      if (prop.type === 7 && prop.exp?.content) {
        const expText = prop.exp.content.trim();
        if (prop.name === "bind" && prop.arg?.content === "options") {
          for (const label of optionLabels(prop.exp.content)) {
            if (!label.loc || !isLikelyUserFacingText(label.value)) continue;
            const start = prop.exp.loc?.start ?? prop.loc?.start;
            const row = (start?.line ?? line) + label.loc.start.line - 1;
            out.hardcoded.push({
              file: relFile, line: row,
              column: label.loc.start.column + (label.loc.start.line === 1 ? start?.column ?? 1 : 1),
              text: normalizeWhitespace(label.value), kind: "attribute", attribute: "options",
              component: componentName, snippet: (lines[row - 1] ?? "").trim().slice(0, 120),
            });
          }
        }
        if (prop.name === "bind" && /^[a-zA-Z_$][\w$]*$/.test(expText)) {
          const binding = prop.arg?.content;
          if (binding === "rules") out.templateModels.set(expText, "message");
          if (binding === "columns" || binding === "items" || binding === "options") {
            out.templateModels.set(expText, "label");
          }
        }
        if (prop.name === "t") {
          const vtMatch = /^['"]([^'"]+)['"]$/.exec(expText) ?? /path\s*:\s*['"]([^'"]+)['"]/.exec(expText);
          if (vtMatch) {
            const key = vtMatch[1];
            out.usageByKey[key] = out.usageByKey[key] ?? [];
            out.usageByKey[key].push({
              file: relFile,
              line: prop.loc?.start.line ?? line,
              component: componentName,
              element: node.tag,
              surrounding: [],
            });
          }
        }
        for (const m of expText.matchAll(/(?:\$t|\bt)\(\s*(['"])([^'"]+)\1\s*(?=[,)])/g)) {
          const key = m[2];
          out.usageByKey[key] = out.usageByKey[key] ?? [];
          out.usageByKey[key].push({
            file: relFile,
            line: prop.loc?.start.line ?? line,
            component: componentName,
            element: node.tag,
            surrounding: [],
          });
        }
      }
    }
  }

  if (Array.isArray(node.children)) {
    // Detect mixed text + dynamic expression fragments inside same element
    const textKids = node.children.filter(
      (c) => c.type === 2 && typeof c.content === "string" && isLikelyUserFacingText(c.content)
    );
    const exprKids = node.children.filter(
      (c) =>
        c.type === 5 &&
        c.content &&
        typeof c.content !== "string" &&
        typeof c.content.content === "string" &&
        !/(?:\$t|\bt)\(/.test(c.content.content)
    );
    if (textKids.length >= 1 && exprKids.length >= 1) {
      out.concats.push({
        file: relFile,
        line,
        column: col,
        expression: snippet,
        reason: `Sentence split across Vue template text and interpolation inside <${node.tag ?? "element"}>.`,
        component: componentName,
      });
    }

    for (const child of node.children) {
      walkVueTemplate(child, relFile, componentName, lines, out, node.tag ?? parentTag);
    }
  }
}

export class VueNuxtAdapter implements ScannerAdapter {
  readonly id = "vue-nuxt";
  readonly frameworks = ["nuxt", "vue"] as const;
  readonly format = new JsonFormatAdapter("json-vue", ["single-brace"]);

  detect(rootDir: string, localesPathOverride?: string): FrameworkDetection | null {
    const pkg = readPackageJson(rootDir);
    const deps = getAllDependencies(pkg);

    const hasNuxt =
      Boolean(deps["nuxt"]) ||
      fs.existsSync(path.join(rootDir, "nuxt.config.ts")) ||
      fs.existsSync(path.join(rootDir, "nuxt.config.js"));
    const hasVue = Boolean(deps["vue"]);
    if (!hasNuxt && !hasVue) return null;

    const i18nLibrary = deps["@nuxtjs/i18n"]
      ? "@nuxtjs/i18n"
      : deps["vue-i18n"]
        ? "vue-i18n"
        : null;

    const candidates = [
      ...(localesPathOverride ? [localesPathOverride] : []),
      "locales",
      "i18n/locales",
      "src/locales",
      "messages",
      "lang",
    ];
    const { localesDir, localeFiles } = discoverJsonLocaleFiles(rootDir, candidates);

    return {
      framework: hasNuxt ? "nuxt" : "vue",
      i18nLibrary,
      confidence: hasNuxt ? 0.95 : 0.9,
      localesDir,
      localeFiles,
      placeholderSyntaxes: ["single-brace"],
      notes: i18nLibrary ? [] : ["No vue-i18n library detected in package.json."],
    };
  }

  scanSource(
    rootDir: string,
    options: { sourcePaths: string[]; ignore: string[] }
  ): ScanSourceResult {
    const files = walkFiles(rootDir, options.sourcePaths, options.ignore, VUE_EXTS).filter(
      (f) => {
        const rel = path.relative(rootDir, f).replace(/\\/g, "/");
        return !rel.endsWith(".d.ts") && !rel.includes(".test.") && !rel.includes(".spec.") && !rel.includes("nuxt.config.");
      }
    );

    const parseFailures: NonNullable<ScanSourceResult["parseFailures"]> = [];
    const hardcodedStrings: HardcodedStringFinding[] = [];
    const concatenations: ConcatenationFinding[] = [];
    const countCalls: CountCall[] = [];
    const onCall = (p: Parameters<typeof countCall>[0]) => {
      const call = countCall(p);
      if (call) countCalls.push(call);
    };
    const usageByKey: Record<string, UsageSite[]> = {};
    const layoutRisks: LayoutRiskFinding[] = [];
    const hardcodedFormatting: HardcodedFormattingFinding[] = [];

    for (const absFile of files) {
      const relFile = path.relative(rootDir, absFile).replace(/\\/g, "/");
      const source = readSourceFile(absFile);
      if (relFile.endsWith(".html")) {
        scanHtml(source, relFile, hardcodedStrings);
        continue;
      }

      if (absFile.endsWith(".vue")) {
        const componentName = path.basename(absFile, ".vue");
        const lines = source.split(/\r?\n/);
        const { descriptor, errors } = parseSfc(source, { filename: relFile });
        for (const error of errors) parseFailures.push({ file: relFile, error: String(error) });

        const templateModels = new Map<string, "message" | "label">();
        if (descriptor.template?.ast) {
          walkVueTemplate(descriptor.template.ast as unknown as VueAstNode, relFile, componentName, lines, {
            templateModels,
            hardcoded: hardcodedStrings,
            concats: concatenations,
            usageByKey,
            layoutRisks,
          });
        }

        for (const scriptBlock of [descriptor.scriptSetup, descriptor.script]) {
          if (!scriptBlock?.content) continue;
          const lineOffset = (scriptBlock.loc.start.line ?? 1) - 1;
          const res = scanJsTsFile(absFile, relFile, scriptBlock.content, { lineOffset, templateModels, onCall });
          parseFailures.push(...res.parseFailures);
          hardcodedStrings.push(...res.hardcodedStrings);
          concatenations.push(...res.concatenations);
          layoutRisks.push(...res.layoutRisks);
          hardcodedFormatting.push(...res.hardcodedFormatting);
          for (const [k, sites] of Object.entries(res.usageByKey)) {
            usageByKey[k] = [...(usageByKey[k] ?? []), ...sites];
          }
        }
      } else {
        const res = scanJsTsFile(absFile, relFile, source, { onCall });
        parseFailures.push(...res.parseFailures);
        hardcodedStrings.push(...res.hardcodedStrings);
        concatenations.push(...res.concatenations);
        layoutRisks.push(...res.layoutRisks);
        hardcodedFormatting.push(...res.hardcodedFormatting);
        for (const [k, sites] of Object.entries(res.usageByKey)) {
          usageByKey[k] = [...(usageByKey[k] ?? []), ...sites];
        }
      }
    }

    return {
      filesScanned: files.length,
      countCalls,
      hardcodedStrings,
      concatenations,
      usageByKey,
      layoutRisks,
      hardcodedFormatting,
      parseFailures,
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
    const candidate =
      path.basename(confinedSource) === `${sourceLocale}.json`
        ? path.join(dir, `${safeLocale}.json`)
        : path.join(path.dirname(dir), safeLocale, path.basename(confinedSource));
    return resolveConfinedPath(rootDir, candidate, { label: "targetLocaleFile" });
  }
}
