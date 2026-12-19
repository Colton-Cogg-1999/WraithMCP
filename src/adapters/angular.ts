import { renderedLiterals } from "./template-literals.js";
import fs from "node:fs";
import path from "node:path";
import { parse as parseTs } from "@babel/parser";
import * as t from "@babel/types";
import { parse as parseHtml, NodeTypes, type TemplateChildNode } from "@vue/compiler-dom";
import { JsonFormatAdapter } from "../formats/json.js";
import { ReactNextAdapter } from "./react.js";
import type { FrameworkDetection, ScannerAdapter, ScanSourceResult } from "./types.js";
import {
  findCatalogDirs, discoverJsonLocaleFiles, getAllDependencies, isLikelyUserFacingText, normalizeWhitespace,
  readSourceFile, readPackageJson, USER_FACING_ATTRIBUTES, walkFiles,
} from "./utils.js";

// Treat Angular expressions as opaque text. Only static translation keys can
// establish a reference, and dynamic lookups suppress speculative orphan reports.
function scanTemplate(html: string, file: string, offset: number, out: ScanSourceResult) {
  const lines = html.split("\n");
  function reference(key: string, line: number) {
    if (!key || key.includes("{{")) return;
    (out.usageByKey[key] ??= []).push({ file, line: line + offset, surrounding: [] });
  }
  function expression(raw: string, line: number) {
    if (!/\|\s*(translate|transloco)\b/.test(raw)) return;
    const match = /^\s*['"]([^'"]+)['"]\s*\|\s*(?:translate|transloco)\b/.exec(raw);
    if (match) reference(match[1], line);
    else out.dynamicKeyNamespaces = ["*"];
  }
  function literal(raw: string, line: number, attribute?: string) {
    const text = normalizeWhitespace(raw);
    if (!isLikelyUserFacingText(text) || /^[@}]/.test(text)) return;
    out.hardcodedStrings.push({
      text, file, line: line + offset, column: 0, attribute,
      kind: attribute ? "attribute" : "template-text", snippet: lines[line - 1]?.trim().slice(0, 140) ?? "",
    });
  }
  function visit(node: TemplateChildNode) {
    const line = node.loc.start.line;
    if (node.type === NodeTypes.TEXT) literal(node.content, line);
    if (node.type === NodeTypes.INTERPOLATION) {
      const raw = node.content.loc.source;
      expression(raw, line);
      if (!/\|\s*(translate|transloco)\b/.test(raw)) {
        for (const text of renderedLiterals(raw)) literal(text, line);
      }
    }
    if (node.type !== NodeTypes.ELEMENT || ["script", "style", "code", "pre"].includes(node.tag)) return;
    let translated = false;
    for (const attr of node.props) {
      if (attr.type !== NodeTypes.ATTRIBUTE) continue;
      const value = attr.value?.content ?? "";
      const at = attr.loc.start.line;
      // Native i18n marks the element body for Angular extraction, including
      // ICU selectors. Other attributes still need their own marker.
      if (attr.name === "i18n") translated = true;
      if (attr.name === "translate" || attr.name === "[translate]") {
        translated = true;
        const key = attr.name === "translate" ? value : /^['"]([^'"]+)['"]$/.exec(value)?.[1];
        if (key) reference(key, at);
        else if (attr.name === "[translate]") out.dynamicKeyNamespaces = ["*"];
        else for (const child of node.children) {
          if (child.type === NodeTypes.TEXT) reference(child.content.trim(), child.loc.start.line);
        }
      } else if (attr.name.startsWith("[") || value.includes("{{")) {
        expression(value.replace(/^\s*{{/, ""), at);
      } else if (USER_FACING_ATTRIBUTES.has(attr.name)) literal(value, at, attr.name);
    }
    if (!translated) node.children.forEach(visit);
  }
  parseHtml(html, { comments: false }).children.forEach(visit);
}

export class AngularAdapter implements ScannerAdapter {
  readonly id = "angular";
  readonly frameworks = ["angular"] as const;
  readonly format = new JsonFormatAdapter("angular-json", ["double-mustache"]);
  readonly resolveTargetLocaleFile = ReactNextAdapter.prototype.resolveTargetLocaleFile;

  detect(rootDir: string, override?: string): FrameworkDetection | null {
    const deps = getAllDependencies(readPackageJson(rootDir));
    if (!("@angular/core" in deps) && !fs.existsSync(path.join(rootDir, "angular.json"))) return null;
    const i18nLibrary = "@ngx-translate/core" in deps ? "ngx-translate"
      : "@jsverse/transloco" in deps || "@ngneat/transloco" in deps ? "transloco" : null;
    return {
      framework: "angular", i18nLibrary, confidence: 0.98,
      ...discoverJsonLocaleFiles(rootDir, override ? [override] : ["public/i18n", "src/assets/i18n", "assets/i18n", "src/assets/langs", "src/i18n", "locales", ...findCatalogDirs(rootDir, /\/assets\/i18n$/)]),
      placeholderSyntaxes: ["double-mustache"],
      notes: i18nLibrary ? [] : ["Only JSON catalogs are supported. Angular native XLIFF is outside scanner coverage."],
    };
  }

  scanSource(root: string, options: { sourcePaths: string[]; ignore: string[] }): ScanSourceResult {
    const out: ScanSourceResult = { filesScanned: 0, hardcodedStrings: [], concatenations: [], usageByKey: Object.create(null), parseFailures: [] };
    const files = walkFiles(root, options.sourcePaths, [...options.ignore, ".angular"], new Set([".ts", ".html"]));
    for (const abs of files) {
      if (/\.(?:spec|test|d)\.ts$/.test(abs)) continue;
      const file = path.relative(root, abs).split(path.sep).join("/");
      const code = readSourceFile(abs);
      try {
        if (file.endsWith(".html")) {
          scanTemplate(code, file, 0, out);
          out.filesScanned++;
        } else if (code.includes("@Component")) {
          const ast = parseTs(code, { sourceType: "module", plugins: ["typescript", "decorators-legacy"] });
          t.traverseFast(ast, node => {
            if (!t.isDecorator(node) || !t.isCallExpression(node.expression) || !t.isIdentifier(node.expression.callee, { name: "Component" })) return;
            const obj = node.expression.arguments[0];
            if (!t.isObjectExpression(obj)) return;
            for (const prop of obj.properties) {
              if (!t.isObjectProperty(prop) || !t.isIdentifier(prop.key, { name: "template" })) continue;
              const value = prop.value;
              const html = t.isStringLiteral(value) ? value.value
                : t.isTemplateLiteral(value) && !value.expressions.length ? value.quasis[0].value.cooked : null;
              if (html == null) throw new Error("Dynamic Angular template cannot be checked");
              scanTemplate(html, file, (value.loc?.start.line ?? 1) - 1, out);
              out.filesScanned++;
            }
          });
        }
      } catch (err) {
        out.parseFailures!.push({ file, error: String(err) });
      }
    }
    return out;
  }
}
