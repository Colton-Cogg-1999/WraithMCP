import { scanHtml } from "./html.js";
import fs from "node:fs";
import path from "node:path";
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
  findCatalogDirs,
  getAllDependencies,
  inspectLayoutClasses,
  readSourceFile, readPackageJson,
  walkFiles,
} from "./utils.js";

const ASTRO_EXTS = new Set([".astro", ".ts", ".tsx", ".js", ".jsx"]);

function offsetToLine(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function scanAstroTemplate(
  template: string,
  baseLineOffset: number,
  relFile: string,
  componentName: string,
  out: {
    hardcoded: HardcodedStringFinding[];
    concats: ConcatenationFinding[];
    usageByKey: Record<string, UsageSite[]>;
    layoutRisks: LayoutRiskFinding[];
  }
): void {
  // Strip <script> and <style> blocks from template scanning
  const stripped = template
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (m) => m.replace(/[^\n]/g, " "))
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (m) => m.replace(/[^\n]/g, " "))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));

  const lines = stripped.split(/\r?\n/);

  // 1. Scan class attributes for layout risks
  for (const m of stripped.matchAll(/\bclass(?:Name)?\s*=\s*["']([^"']+)["']/g)) {
    const line = baseLineOffset + offsetToLine(stripped, m.index ?? 0);
    const snippet = (lines[line - baseLineOffset - 1] ?? "").trim().slice(0, 120);
    for (const r of inspectLayoutClasses(m[1])) {
      out.layoutRisks.push({ ...r, file: relFile, line, snippet });
    }
  }

  scanHtml(stripped, relFile, out.hardcoded, { offset: baseLineOffset, component: componentName, astro: true });

  // 3. Scan template expressions `{ ... }` for t('key'), m.key(), and string concatenations
  for (const m of stripped.matchAll(/\{([^{}]+)\}/g)) {
    const expr = m[1];
    const line = baseLineOffset + offsetToLine(stripped, m.index ?? 0);
    for (const km of expr.matchAll(/\b(?:t|useTranslations\(\)?)\(\s*['"]([^'"]+)['"]/g)) {
      const key = km[1];
      out.usageByKey[key] = out.usageByKey[key] ?? [];
      out.usageByKey[key].push({ file: relFile, line, component: componentName, surrounding: [] });
    }
    for (const pm of expr.matchAll(/\bm\.([a-zA-Z0-9_]+)\s*\(/g)) {
      const key = pm[1];
      out.usageByKey[key] = out.usageByKey[key] ?? [];
      out.usageByKey[key].push({ file: relFile, line, component: componentName, surrounding: [] });
    }
    if (/['"][^'"]*\p{L}{2,}[^'"]*['"]\s*\+|\+\s*['"][^'"]*\p{L}{2,}[^'"]*['"]/u.test(expr)) {
      out.concats.push({
        file: relFile,
        line,
        column: 0,
        expression: expr.trim().slice(0, 120),
        reason: "String concatenation inside Astro template expression breaks word order.",
        component: componentName,
      });
    }
  }
}

export class AstroAdapter implements ScannerAdapter {
  readonly id = "astro";
  readonly frameworks = ["astro"] as const;
  readonly format = new JsonFormatAdapter();

  detect(rootDir: string, localesPathOverride?: string): FrameworkDetection | null {
    const pkg = readPackageJson(rootDir);
    const deps = getAllDependencies(pkg);
    const hasAstroConfig = ["astro.config.mjs", "astro.config.ts", "astro.config.js", "astro.config.cjs"].some((f) =>
      fs.existsSync(path.join(rootDir, f))
    );
    if (!("astro" in deps) && !hasAstroConfig) return null;

    const i18nLibrary = "@inlang/paraglide-astro" in deps || "@inlang/paraglide-js" in deps
      ? "paraglide"
      : "astro-i18next" in deps || "i18next" in deps
        ? "i18next"
        : "astro-i18n";

    const discovered = discoverJsonLocaleFiles(
      rootDir,
      localesPathOverride ? [localesPathOverride] : ["src/i18n", "src/translations", ...findCatalogDirs(rootDir, /\/src\/translations$/), "src/content/i18n", "messages", "locales", "src/locales"]
    );
    return {
      framework: "astro",
      i18nLibrary,
      confidence: 0.95,
      localesDir: discovered.localesDir,
      localeFiles: discovered.localeFiles,
      placeholderSyntaxes: ["icu", "double-mustache", "single-brace"],
      notes: [],
    };
  }

  scanSource(
    rootDir: string,
    options: { sourcePaths: string[]; ignore: string[]; i18nLibrary?: string | null }
  ): ScanSourceResult {
    const files = walkFiles(rootDir, options.sourcePaths, options.ignore, ASTRO_EXTS);
    const parseFailures: NonNullable<ScanSourceResult["parseFailures"]> = [];
    const hardcodedStrings: HardcodedStringFinding[] = [];
    const concatenations: ConcatenationFinding[] = [];
    const hardcodedFormatting: HardcodedFormattingFinding[] = [];
    const layoutRisks: LayoutRiskFinding[] = [];
    const usageByKey: Record<string, UsageSite[]> = {};

    for (const filePath of files) {
      const relFile = path.relative(rootDir, filePath).replace(/\\/g, "/");
      const ext = path.extname(filePath);
      const source = readSourceFile(filePath);

      const scanScript = (code: string, lineOffset: number) => {
        const res = scanJsTsFile(filePath, relFile, code, { lineOffset });
        parseFailures.push(...res.parseFailures);
        hardcodedStrings.push(...res.hardcodedStrings);
        concatenations.push(...res.concatenations);
        hardcodedFormatting.push(...res.hardcodedFormatting);
        layoutRisks.push(...res.layoutRisks);
        for (const [k, sites] of Object.entries(res.usageByKey)) {
          usageByKey[k] = [...(usageByKey[k] ?? []), ...sites];
        }
      };

      if (ext === ".astro") {
        const componentName = path.basename(filePath, ".astro");
        const fmMatch = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
        let template = source;
        let baseLineOffset = 0;

        if (fmMatch) {
          scanScript(fmMatch[1], 1);
          baseLineOffset = fmMatch[0].split(/\r?\n/).length - 1;
          template = source.slice(fmMatch[0].length);
        }

        const markup = template.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, " "));
        for (const match of markup.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
          const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(match[1])?.[1];
          if (type && !/^(?:module|(?:text|application)\/(?:java|type)script)$/i.test(type)) continue;
          const start = match.index! + match[0].indexOf(">") + 1;
          scanScript(match[2], baseLineOffset + offsetToLine(markup, start) - 1);
        }

        scanAstroTemplate(template, baseLineOffset, relFile, componentName, {
          hardcoded: hardcodedStrings,
          concats: concatenations,
          usageByKey,
          layoutRisks,
        });
      } else {
        scanScript(source, 0);
      }
    }

    return {
      filesScanned: files.length,
      hardcodedStrings,
      concatenations,
      hardcodedFormatting,
      layoutRisks,
      usageByKey,
      parseFailures,
    };
  }

  resolveTargetLocaleFile(
    rootDir: string,
    _sourceLocale: string,
    targetLocale: string,
    sourceFile: string
  ): string {
    validateLocaleTag(targetLocale, "targetLocale");
    const dir = path.dirname(sourceFile);
    return resolveConfinedPath(rootDir, path.join(dir, `${targetLocale}.json`), {
      label: "target locale file",
    });
  }
}
