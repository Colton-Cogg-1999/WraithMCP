import { spliceJsonUpdate } from "./json.js";
import fs from "node:fs";
import path from "node:path";
import { atomicWriteFileSync } from "../core/security.js";
import { FormatAdapter, FormatWriteUpdate, LocaleEntry, LocaleFileData } from "./types.js";

/**
 * Lossless Flutter Application Resource Bundle (.arb) format adapter.
 *
 * - Reads all non-`@` string keys into normalized `LocaleEntry` records, attaching
 *   `@<key>.description` as `entry.comment` so translators and QE reviewers see
 *   developer-authored ARB metadata automatically.
 * - Preserves `@@locale`, `@<key>` metadata blocks, indentation, and key ordering on write.
 */
export class ArbFormatAdapter implements FormatAdapter {
  readonly id = "arb";
  readonly extensions = [".arb"] as const;
  readonly placeholderSyntaxes = ["icu", "single-brace"] as const;

  readFile(filePath: string, locale: string): LocaleFileData {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const entries = new Map<string, LocaleEntry>();

    for (const [key, val] of Object.entries(parsed)) {
      if (key.startsWith("@")) continue;
      if (typeof val !== "string") continue;
      const meta = parsed[`@${key}`];
      const comment =
        meta && typeof meta === "object" && typeof (meta as { description?: unknown }).description === "string"
          ? ((meta as { description: string }).description)
          : undefined;
      entries.set(key, {
        key,
        value: val,
        comment,
        file: filePath,
      });
    }

    return {
      locale,
      filePath,
      entries,
    };
  }

  applyUpdates(
    filePath: string,
    locale: string,
    updates: FormatWriteUpdate[],
    options?: { sourceFilePath?: string; write?: boolean }
  ): string {
    let out = fs.existsSync(filePath)
      ? fs.readFileSync(filePath, "utf8")
      : JSON.stringify({ "@@locale": locale.replace(/-/g, "_") }, null, 2) + "\n";
    JSON.parse(out); // A malformed target must never be overwritten.
    const indent = out.match(/\n([ \t]+)"/)?.[1] ?? "  ";
    const eol = out.includes("\r\n") ? "\r\n" : "\n";
    for (const { key, value } of updates) {
      if (key.startsWith("@")) throw new Error("Cannot translate ARB metadata");
      out = spliceJsonUpdate(out, [key], value, indent, eol);
    }
    if (options?.write !== false) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      atomicWriteFileSync(filePath, out);
    }
    return out;
  }
}
