import { resolveCount } from "../adapters/vue-count.js";
import { resolveReferences } from "./placeholders.js";
import { setContextNotes } from "./context.js";
import { appendRunEvents } from "./run-log.js";
import { jsonCatalogRoots } from "../adapters/utils.js";
import fs from "node:fs";
import path from "node:path";
import { detectProjectAdapter, loadLocaleCatalog, loadSourceCatalog } from "../adapters/registry.js";
import { FormatWriteUpdate } from "../formats/types.js";
import { checkGlossaryCompliance } from "./glossary.js";
import { PluralValidationContext, validateTranslationString } from "./placeholders.js";
import { atomicWriteFileSync, resolveConfinedPath, SecurityBoundaryError, validateLocaleTag, withWorkspaceLock } from "./security.js";
import { computeContextFingerprint, WraithStore, sha256Short } from "./store.js";
import { MemoryEntry, RecordOrigin, UsageFile } from "./types.js";

export interface ApplyTranslationInput {
  key: string;
  value: string;
  plurals?: Record<string, string>;
  notes?: string;
  /** Plain-language meaning of the source string (stored as its Context Note, pinned to the source). */
  contextNote?: string;
}

export interface ApplyOptions {
  rootDir: string;
  targetLocale: string;
  translations: ApplyTranslationInput[];
  origin?: RecordOrigin;
  /** If true, reject glossary DNT violations on apply (default true) */
  strictGlossary?: boolean;
  /** Allow writing pseudo-locale without source key glossary/DNT restrictions */
  isPseudo?: boolean;
}

export interface ApplyError {
  key: string;
  code: string;
  message: string;
}

export interface ApplyResult {
  ok: boolean;
  targetLocale: string;
  appliedCount: number;
  rejectedCount: number;
  filesWritten: string[];
  errors: ApplyError[];
  warnings: ApplyError[];
  /** Translated keys in this locale after the write, for progress updates ("de: 40/63"). */
  progress?: { locale: string; translated: number; total: number };
}

export function applyTranslations(options: ApplyOptions): ApplyResult {
  // Enforce locale tag safety BEFORE reading/mutating anything
  try {
    validateLocaleTag(options.targetLocale, "targetLocale");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      targetLocale: options.targetLocale,
      appliedCount: 0,
      rejectedCount: options.translations.length,
      filesWritten: [],
      errors: [{ key: "*", code: err instanceof SecurityBoundaryError ? err.code : "invalid_locale", message }],
      warnings: [],
    };
  }

  return withWorkspaceLock(options.rootDir, () => applyTranslationsUnlocked(options));
}

function applyTranslationsUnlocked(options: ApplyOptions): ApplyResult {
  const store = new WraithStore(options.rootDir);
  const config = store.readConfig();
  const glossary = store.readGlossary();
  const usage = store.readUsage();
  const records = store.readRecords();

  const { adapter, detection } = detectProjectAdapter(
    store.rootDir,
    config.framework,
    config.paths.locales
  );

  if (!adapter || detection.systems) {
    return {
      ok: false,
      targetLocale: options.targetLocale,
      appliedCount: 0,
      rejectedCount: options.translations.length,
      filesWritten: [],
      errors: [
        {
          key: "*",
          code: "no_adapter",
          message: detection.notes[0] ?? "No supported framework/locale setup detected. Set up locale files first.",
        },
      ],
      warnings: [],
    };
  }

  const srcCatalog = loadSourceCatalog(adapter, detection, config.sourceLocale);
  const srcFiles = srcCatalog.files;
  if (srcFiles.length === 0) {
    return {
      ok: false,
      targetLocale: options.targetLocale,
      appliedCount: 0,
      rejectedCount: options.translations.length,
      filesWritten: [],
      errors: [
        {
          key: "*",
          code: "no_source_locale",
          message: `No source locale files found for "${config.sourceLocale}".`,
        },
      ],
      warnings: [],
    };
  }

  // Load target catalog metadata (e.g. PO Plural-Forms header nplurals) so validation matches runtime!
  const tgtFiles = detection.localeFiles[options.targetLocale] ?? [];
  const tgtCatalog = loadLocaleCatalog(adapter, tgtFiles, options.targetLocale);
  const pluralModel: PluralValidationContext["pluralModel"] =
    adapter.id === "django"
      ? "gettext"
      : adapter.id === "rails"
        ? "rails"
        : adapter.id === "vue-nuxt"
          ? "vue"
          : detection.i18nLibrary === "react-i18next"
            ? "i18next"
            : "icu";

  const calls = adapter.id === "vue-nuxt" && options.translations.some(t => t.value.includes("{"))
    ? adapter.scanSource(store.rootDir, {sourcePaths: config.paths.source, ignore: config.paths.ignore}).countCalls
    : undefined;
  const errors: ApplyError[] = [];
  const warnings: ApplyError[] = [];
  const validItems: { input: ApplyTranslationInput; sourceFile: string; sourceValue: string; sourcePlurals?: Record<string, string> }[] = [];

  for (const item of options.translations) {
    const srcEntry = srcCatalog.entries.get(item.key);
    if (!srcEntry) {
      errors.push({
        key: item.key,
        code: "unknown_key",
        message: `Key "${item.key}" does not exist in source locale "${config.sourceLocale}".`,
      });
      continue;
    }

    const existingTgtEntry = tgtCatalog.entries.get(item.key);
    const problems = validateTranslationString(
      resolveReferences(detection.i18nLibrary, srcEntry.value, srcCatalog.entries),
      resolveCount(calls, item.key, srcEntry.value, resolveReferences(detection.i18nLibrary, item.value, tgtCatalog.entries, srcCatalog.entries)),
      options.targetLocale,
      detection.placeholderSyntaxes,
      {
        suffixCategory: detection.placeholderSyntaxes.includes("double-mustache") &&
              srcCatalog.entries.has(item.key.replace(/_(zero|one|two|few|many|other)$/, "_other"))
              ? /_(zero|one|two|few|many|other)$/.exec(item.key)?.[1] : undefined,
        sourcePlurals: srcEntry.plurals,
        targetPlurals: item.plurals,
        pluralModel,
        gettextNplurals: existingTgtEntry?.pluralForms?.nplurals,
      }
    );

    for (const p of problems) {
      const destination = p.code === "implicit_plural_count" ? warnings : errors;
      destination.push({ key: item.key, code: p.code, message: p.message });
    }
    if (problems.some(p => p.code !== "implicit_plural_count")) continue;

    if (!options.isPseudo) {
      const glossaryViolations = checkGlossaryCompliance(
        srcEntry.value,
        item.value,
        options.targetLocale,
        glossary.entries
      );
      let blocked = false;
      for (const v of glossaryViolations) {
        if (v.code === "dnt_violation" && options.strictGlossary !== false) {
          errors.push({ key: item.key, code: v.code, message: v.message });
          blocked = true;
        } else {
          warnings.push({ key: item.key, code: v.code, message: v.message });
        }
      }
      if (blocked) continue;
    }

    validItems.push({
      input: item,
      sourceFile: srcCatalog.keyToFile.get(item.key) ?? srcFiles[0],
      sourceValue: srcEntry.value,
      sourcePlurals: srcEntry.plurals,
    });
  }

  // Group valid updates by target locale file
  const updatesByTargetFile = new Map<
    string,
    { sourceFile: string; updates: FormatWriteUpdate[] }
  >();

  const refuse = (key: string, code: string, message: string): ApplyResult => ({
    ok: false, appliedCount: 0, rejectedCount: options.translations.length,
    targetLocale: options.targetLocale, filesWritten: [], warnings,
    errors: [...errors, { key, code, message }],
  });
  for (const v of validItems) {
    const key = v.input.key;
    const existing = tgtCatalog.keyToFile.get(key);
    if (srcCatalog.ambiguous?.has(key) || tgtCatalog.ambiguous?.has(key) ||
        (!existing && tgtFiles.length > 1 && srcFiles.length === 1 && adapter.format.extensions.includes(".json"))) {
      return refuse(key, "ambiguous_target", "Multiple catalog locations for " + key + ". Select a unique namespace.");
    }
    const layout = jsonCatalogRoots.get(srcFiles);
    const segments = layout ? path.relative(layout.root, v.sourceFile).split(path.sep) : [];
    const targetDirs = new Set(layout ? tgtFiles.map(f => path.relative(layout.root, f).split(path.sep)[0]) : []);
    if (!existing && targetDirs.size > 1) {
      return refuse(key, "ambiguous_target", "Multiple locale directories for " + options.targetLocale);
    }
    const mirrored = layout && segments.length > 1
      ? path.join(layout.root, [...targetDirs][0] ?? options.targetLocale, ...segments.slice(1))
      : undefined;
    const targetFile = resolveConfinedPath(store.rootDir, existing ?? mirrored ??
      adapter.resolveTargetLocaleFile(store.rootDir, config.sourceLocale, options.targetLocale, v.sourceFile),
      { label: "targetLocaleFile" });
    const localKey = tgtCatalog.localKeys?.get(key) ?? srcCatalog.localKeys?.get(key) ?? key;
    if (tgtCatalog.errors.some(e => e.file === targetFile)) {
      return refuse(key, "locale_parse_error", "Cannot safely update malformed catalog " + targetFile);
    }
    const bucket = updatesByTargetFile.get(targetFile) ?? {
      sourceFile: v.sourceFile,
      updates: [],
    };
    bucket.updates.push({
      key: localKey,
      value: v.input.value,
      plurals: v.input.plurals,
    });
    updatesByTargetFile.set(targetFile, bucket);
  }

  const filesWritten: string[] = [];
  // Serialize the entire batch first. Never record a translation until the file
  // that owns the key has yielded the requested value through its own reader.
  const staged = Array.from(updatesByTargetFile, ([file, bucket]) => ({
    file, updates: bucket.updates,
    before: fs.existsSync(file) ? fs.readFileSync(file) : null,
    content: adapter.format.applyUpdates(file, options.targetLocale, bucket.updates, {
      sourceFilePath: bucket.sourceFile, write: false,
    }),
  }));
  const touched: typeof staged = [];
  try {
    for (const entry of staged) {
      atomicWriteFileSync(entry.file, entry.content);
      touched.push(entry);
      const actual = adapter.format.readFile(entry.file, options.targetLocale).entries;
      for (const update of entry.updates) {
        const read = actual.get(update.key);
        const matches = update.plurals && Object.keys(update.plurals).length
          ? Object.entries(update.plurals).every(([form, text]) => read?.plurals?.[form] === text)
          : read?.value === update.value;
        if (!matches) throw new Error("Readback mismatch for " + update.key + " in " + entry.file);
      }
      filesWritten.push(path.relative(store.rootDir, entry.file).split(path.sep).join("/"));
    }
    const fresh = detectProjectAdapter(store.rootDir, config.framework, config.paths.locales).detection;
    const current = loadLocaleCatalog(adapter, fresh.localeFiles[options.targetLocale] ?? [], options.targetLocale);
    for (const { input } of validItems) {
      if (current.ambiguous?.has(input.key) || !current.entries.has(input.key)) {
        throw new Error("Cannot uniquely rediscover " + input.key + " after writing");
      }
    }
  } catch (error) {
    for (const entry of touched.reverse()) {
      if (entry.before === null) fs.unlinkSync(entry.file);
      else atomicWriteFileSync(entry.file, entry.before);
    }
    return refuse("*", "write_integrity_error", String(error));
  }

  // Record provenance & memory automatically (unless pseudo)
  const now = new Date().toISOString();
  if (!options.isPseudo && validItems.length > 0) {
    // Compute live usage sites so contextFingerprint is ALWAYS recorded even if apply() runs before scan() (M1)
    let liveUsage: UsageFile = usage;
    const scanRes = adapter.scanSource(store.rootDir, {
      sourcePaths: config.paths.source,
      ignore: config.paths.ignore,
      i18nLibrary: config.i18nLibrary ?? detection.i18nLibrary,
    });
    if (Object.keys(scanRes.usageByKey).length > 0) {
      liveUsage = { version: 1, keys: {} };
      for (const [k, sites] of Object.entries(scanRes.usageByKey)) {
        liveUsage.keys[k] = {
          fingerprint: computeContextFingerprint(sites),
          sites,
        };
      }
    }

    const memoryAdditions: MemoryEntry[] = [];
    for (const v of validItems) {
      const sourceHash = sha256Short(
        v.sourcePlurals ? JSON.stringify(v.sourcePlurals) : v.sourceValue
      );
      const contextFingerprint = liveUsage.keys[v.input.key]?.fingerprint ?? "";
      if (!records.records[v.input.key]) {
        records.records[v.input.key] = {};
      }
      if (!records.sourceBaselines) {
        records.sourceBaselines = {};
      }
      records.sourceBaselines[v.input.key] = sourceHash;
      records.records[v.input.key][options.targetLocale] = {
        sourceHash,
        contextFingerprint,
        translation: v.input.plurals ? JSON.stringify(v.input.plurals) : v.input.value,
        updatedAt: now,
        origin: options.origin ?? "agent",
        reviewStatus: "unreviewed",
        notes: v.input.notes,
      };

      const site = liveUsage.keys[v.input.key]?.sites[0];
      memoryAdditions.push({
        sourceLocale: config.sourceLocale,
        targetLocale: options.targetLocale,
        source: v.sourceValue,
        target: v.input.value,
        context: site
          ? `${site.component ?? site.file}${site.element ? ` <${site.element}>` : ""}`
          : undefined,
        origin: options.origin ?? "apply",
        updatedAt: now,
      });
    }
    store.writeRecords(records);
    store.appendMemory(memoryAdditions);
    const notes = validItems
      .filter((v) => v.input.contextNote && v.input.contextNote.trim())
      .map((v) => ({ key: v.input.key, source: v.sourceValue, note: v.input.contextNote! }));
    if (notes.length > 0) setContextNotes(store.rootDir, notes);

    // Ensure targetLocale is tracked in config if config exists
    if (store.exists() && !config.targetLocales.includes(options.targetLocale)) {
      config.targetLocales = [...config.targetLocales, options.targetLocale];
      store.writeConfig(config);
    }
  }

  let progress: ApplyResult["progress"];
  if (!options.isPseudo) {
    const now = new Date().toISOString();
    appendRunEvents(store.rootDir, [
      ...errors
        .filter((e) => e.key !== "*")
        .map((e) => ({ type: "caught" as const, by: "apply" as const, locale: options.targetLocale, key: e.key, code: e.code, message: e.message, at: now })),
      ...validItems.map((v) => ({ type: "applied" as const, locale: options.targetLocale, key: v.input.key, at: now })),
    ]);
    const fresh = detectProjectAdapter(store.rootDir, config.framework, config.paths.locales).detection;
    const tgt = loadLocaleCatalog(adapter, fresh.localeFiles[options.targetLocale] ?? [], options.targetLocale);
    // Post-write integrity verification: ensure every applied key actually survived serialization on disk
    for (const v of validItems) {
      const writtenEntry = tgt.entries.get(v.input.key);
      if (!writtenEntry || (v.input.value.trim() !== "" && writtenEntry.value.trim() === "")) {
        errors.push({
          key: v.input.key,
          code: "write_integrity_error",
          message: `Key "${v.input.key}" did not survive serialization to target locale "${options.targetLocale}". Check for flat/nested key collisions or format serialization issues.`,
        });
      }
    }
    let translated = 0;
    for (const key of srcCatalog.entries.keys()) {
      const e = tgt.entries.get(key);
      if (e && e.value.trim() !== "" && !e.fuzzy) translated++;
    }
    progress = { locale: options.targetLocale, translated, total: srcCatalog.entries.size };
  }

  return {
    ok: errors.length === 0,
    targetLocale: options.targetLocale,
    ...(progress ? { progress } : {}),
    appliedCount: validItems.length,
    rejectedCount: errors.length,
    filesWritten: filesWritten.sort(),
    errors,
    warnings,
  };
}
