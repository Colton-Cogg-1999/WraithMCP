import { spliceJsonUpdate } from "./json.js";
import fs from "node:fs";
import path from "node:path";
import { atomicWriteFileSync } from "../core/security.js";
import { FormatAdapter, FormatWriteUpdate, LocaleEntry, LocaleFileData } from "./types.js";

/**
 * Lossless Apple String Catalog (`.xcstrings`) format adapter for iOS / macOS / visionOS.
 *
 * `.xcstrings` stores all locales in a single JSON file:
 *   { sourceLanguage: "en", version: "1.0", strings: { [key]: { comment?, shouldTranslate?, localizations?: { [lang]: ... } } } }
 *
 * - Skips entries with `shouldTranslate: false`.
 * - Attaches `comment` as `entry.comment` for translators and QE reviewers.
 * - Supports both `stringUnit` and `variations.plural` entries.
 * - `applyUpdates` updates ONLY the requested locale inside `strings[key].localizations[locale]`,
 *   preserving all other locales, comments, `extractionState`, and `shouldTranslate` flags.
 */

interface XcStringUnit {
  state?: string;
  value?: string;
}

interface XcLocalization {
  stringUnit?: XcStringUnit;
  variations?: {
    plural?: Record<string, { stringUnit?: XcStringUnit }>;
  };
}

interface XcStringEntry {
  comment?: string;
  extractionState?: string;
  shouldTranslate?: boolean;
  localizations?: Record<string, XcLocalization>;
}

interface XcStringsCatalog {
  sourceLanguage?: string;
  version?: string;
  strings?: Record<string, XcStringEntry>;
}

export class XcstringsFormatAdapter implements FormatAdapter {
  readonly id = "xcstrings";
  readonly extensions = [".xcstrings"] as const;
  readonly placeholderSyntaxes = ["apple-printf", "single-brace"] as const;

  readFile(filePath: string, locale: string): LocaleFileData {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as XcStringsCatalog;
    const sourceLang = parsed.sourceLanguage ?? "en";
    const entries = new Map<string, LocaleEntry>();

    for (const [key, item] of Object.entries(parsed.strings ?? {})) {
      if (item.shouldTranslate === false) continue;
      const locObj = item.localizations?.[locale];

      if (locObj?.variations?.plural) {
        const plurals: Record<string, string> = {};
        for (const [qty, variant] of Object.entries(locObj.variations.plural)) {
          if (typeof variant?.stringUnit?.value === "string") {
            plurals[qty] = variant.stringUnit.value;
          }
        }
        if (Object.keys(plurals).length > 0) {
          entries.set(key, {
            key,
            value: plurals.other ?? Object.values(plurals)[0] ?? "",
            plurals,
            comment: item.comment,
            file: filePath,
          });
        }
        continue;
      }

      if (typeof locObj?.stringUnit?.value === "string") {
        entries.set(key, {
          key,
          value: locObj.stringUnit.value,
          comment: item.comment,
          file: filePath,
        });
      } else if (locale === sourceLang) {
        // In Apple String Catalogs, keys themselves are the source language text when no explicit source stringUnit exists
        entries.set(key, {
          key,
          value: key,
          comment: item.comment,
          file: filePath,
        });
      }
    }

    return { locale, filePath, entries };
  }

  applyUpdates(
    filePath: string,
    locale: string,
    updates: FormatWriteUpdate[],
    options?: { sourceFilePath?: string; write?: boolean }
  ): string {
    const sourceToRead = fs.existsSync(filePath)
      ? filePath
      : options?.sourceFilePath && fs.existsSync(options.sourceFilePath)
        ? options.sourceFilePath
        : null;

    let out = sourceToRead ? fs.readFileSync(sourceToRead, "utf8")
      : JSON.stringify({ sourceLanguage: "en", version: "1.0", strings: {} }, null, 2) + "\n";
    const catalog = JSON.parse(out) as XcStringsCatalog;
    const indent = out.match(/\n([ \t]+)"/)?.[1] ?? "  ";
    const eol = out.includes("\r\n") ? "\r\n" : "\n";
    for (const update of updates) {
      const entry = catalog.strings?.[update.key]?.localizations?.[locale];
      const base = ["strings", update.key, "localizations", locale];
      const setUnit = (parts: string[], existing: XcStringUnit | undefined, value: string) => {
        const unit = [...base, ...parts, "stringUnit"];
        if (!existing) out = spliceJsonUpdate(out, [...unit, "state"], "translated", indent, eol);
        out = spliceJsonUpdate(out, [...unit, "value"], value, indent, eol);
      };
      if (update.plurals && Object.keys(update.plurals).length) {
        for (const [qty, value] of Object.entries(update.plurals)) {
          setUnit(["variations", "plural", qty], entry?.variations?.plural?.[qty]?.stringUnit, value);
        }
      } else {
        setUnit([], entry?.stringUnit, update.value);
      }
    }
    if (options?.write !== false) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      atomicWriteFileSync(filePath, out);
    }
    return out;
  }
}
