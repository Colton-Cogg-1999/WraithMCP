import fs from "node:fs";
import path from "node:path";
import { FrameworkName, PlaceholderConfig } from "../core/types.js";
import { LocaleEntry, PlaceholderSyntax } from "../formats/types.js";
import { AndroidAdapter } from "./android.js";
import { AngularAdapter } from "./angular.js";
import { canonicalizeLocaleTag, isRealPathWithinRoot } from "../core/security.js";
import { AstroAdapter } from "./astro.js";
import { DjangoAdapter } from "./django.js";
import { ElectronAdapter } from "./electron.js";
import { FlutterAdapter } from "./flutter.js";
import { IosAdapter } from "./ios.js";
import { RailsAdapter } from "./rails.js";
import { ReactNextAdapter } from "./react.js";
import { SvelteKitAdapter } from "./svelte.js";
import { FrameworkDetection, ScannerAdapter } from "./types.js";
import { VueNuxtAdapter } from "./vue.js";
import { GettextPoFormatAdapter } from "../formats/po.js";
import { discoverJsonLocaleFiles, jsonCatalogRoots, walkFiles, findCatalogDirs } from "./utils.js";

const adapters: ScannerAdapter[] = [
  new AngularAdapter(),
  new ReactNextAdapter(),
  new VueNuxtAdapter(),
  new SvelteKitAdapter(),
  new AstroAdapter(),
  new ElectronAdapter(),
  new FlutterAdapter(),
  new AndroidAdapter(),
  new IosAdapter(),
  new RailsAdapter(),
  new DjangoAdapter(),
];

export function registerAdapter(adapter: ScannerAdapter): void {
  if (!adapters.some((a) => a.id === adapter.id)) {
    adapters.push(adapter);
  }
}

export function listAdapters(): readonly ScannerAdapter[] {
  return adapters;
}

function findWorkspaceAppDirs(absRoot: string): string[] {
  const candidates: string[] = [];
  const pkgPath = path.join(absRoot, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        workspaces?: string[] | { packages?: string[] };
      };
      const patterns = Array.isArray(pkg.workspaces)
        ? pkg.workspaces
        : Array.isArray(pkg.workspaces?.packages)
          ? pkg.workspaces.packages
          : [];
      for (const pat of patterns) {
        const clean = pat.replace(/\/\*$/, "").replace(/\/$/, "");
        const baseDir = path.join(absRoot, clean);
        if (!isRealPathWithinRoot(absRoot, baseDir) || !fs.statSync(baseDir).isDirectory()) continue;
        if (pat.endsWith("*")) {
          for (const entry of fs.readdirSync(baseDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (entry.isDirectory() && !entry.name.startsWith(".")) {
              candidates.push(path.join(baseDir, entry.name));
            }
          }
        } else {
          candidates.push(baseDir);
        }
      }
    } catch {
      // ignore invalid package.json
    }
  }
  for (const fallback of ["apps", "packages"]) {
    const dir = path.join(absRoot, fallback);
    if (!isRealPathWithinRoot(absRoot, dir) || !fs.statSync(dir).isDirectory()) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory() && !entry.name.startsWith(".")) {
        candidates.push(path.join(dir, entry.name));
      }
    }
  }
  // Standalone clients are not necessarily declared as npm workspaces.
  for (const entry of fs.readdirSync(absRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || ["node_modules","vendor","dist","build"].includes(entry.name)) continue;
    const dir = path.join(absRoot, entry.name);
    if (fs.existsSync(path.join(dir, "package.json"))) candidates.push(dir);
    if (/^(ui|clients?|frontend)$/i.test(entry.name)) {
      for (const child of fs.readdirSync(dir, { withFileTypes: true })) {
        if (child.isDirectory() && fs.existsSync(path.join(dir, child.name, "package.json"))) {
          candidates.push(path.join(dir, child.name));
        }
      }
    }
  }
  return [...new Set(candidates.map(dir => path.resolve(dir)))]
    .filter(dir => dir !== absRoot && isRealPathWithinRoot(absRoot, dir) && !fs.lstatSync(dir).isSymbolicLink());
}

export function detectProjectAdapter(
  rootDir: string,
  frameworkOverride?: string,
  localesPathOverride?: string,
  placeholders?: PlaceholderConfig
): { adapter: ScannerAdapter | null; detection: FrameworkDetection } {
  const result = detectProjectAdapterByFiles(rootDir, frameworkOverride, localesPathOverride);
  if (!placeholders || (!placeholders.syntaxes && !Object.keys(placeholders.patterns ?? {}).length &&
      !Object.keys(placeholders.forbidden ?? {}).length)) return result;
  // An explicit list, even an empty one, replaces detection; patterns are added either way.
  const base = placeholders.syntaxes ?? result.detection.placeholderSyntaxes;
  const custom = [
    ...Object.entries(placeholders.patterns ?? {}).map(([name, source]) => `pattern:${name}=${source}` as PlaceholderSyntax),
    ...Object.entries(placeholders.forbidden ?? {}).map(([name, source]) => `forbid:${name}=${source}` as PlaceholderSyntax),
  ];
  return {
    adapter: result.adapter,
    detection: { ...result.detection, placeholderSyntaxes: [...base, ...custom] },
  };
}

function detectProjectAdapterByFiles(
  rootDir: string,
  frameworkOverride?: string,
  localesPathOverride?: string
): { adapter: ScannerAdapter | null; detection: FrameworkDetection } {
  const resolvedRoot = path.resolve(rootDir);
  let absRoot = resolvedRoot;
  try {
    absRoot = fs.realpathSync(resolvedRoot);
  } catch {
    absRoot = resolvedRoot;
  }

  if (frameworkOverride && frameworkOverride !== "auto" && frameworkOverride !== "unknown") {
    const forced = adapters.find((a) =>
      a.frameworks.includes(frameworkOverride as FrameworkName)
    );
    if (forced) {
      const det = forced.detect(absRoot, localesPathOverride);
      if (det) return { adapter: forced, detection: det };
      let fallbackLocalesDir: string | null = localesPathOverride ?? null;
      let fallbackLocaleFiles: Record<string, string[]> = {};
      if (localesPathOverride && forced.format.extensions.includes(".json")) {
        const discovered = discoverJsonLocaleFiles(absRoot, [localesPathOverride]);
        fallbackLocalesDir = discovered.localesDir ?? localesPathOverride;
        fallbackLocaleFiles = discovered.localeFiles;
      }
      return {
        adapter: forced,
        detection: {
          framework: frameworkOverride as FrameworkName,
          i18nLibrary: null,
          confidence: 1,
          localesDir: fallbackLocalesDir,
          localeFiles: fallbackLocaleFiles,
          placeholderSyntaxes: [...forced.format.placeholderSyntaxes],
          notes: [],
        },
      };
    }
  }

  type Match = { adapter: ScannerAdapter; detection: FrameworkDetection };
  const matches: Match[] = [];
  for (const adapter of adapters) {
    const detection = adapter.detect(absRoot, localesPathOverride);
    if (!detection) continue;
    matches.push({ adapter, detection });
    if (adapter.id === "android" && !localesPathOverride) {
      for (const dir of findCatalogDirs(absRoot, /\/(?:composeResources|src\/main\/res)$/)) {
        const candidate = adapter.detect(absRoot, dir);
        if (candidate?.localesDir === dir) matches.push({ adapter, detection: candidate });
      }
    }
    if (!localesPathOverride && (adapter.id === "angular" || adapter.id === "django")) {
      const pattern = adapter.id === "angular" ? /\/(?:src|lib|assets)\/i18n$/ : /\/locales?$/;
      for (const dir of findCatalogDirs(absRoot, pattern)) {
        const candidate = adapter.detect(absRoot, dir);
        if (candidate?.localesDir === dir) matches.push({ adapter, detection: candidate });
      }
    }
    if (adapter.id === "vue-nuxt" && !localesPathOverride) {
      const roots = new Set<string>();
      for (const file of walkFiles(absRoot, ["app/javascript"], ["node_modules"], new Set([".json"]))) {
        const rel = path.relative(absRoot, file).split(path.sep).join("/");
        const prefix = rel.match(/^(.+?\/i18n\/locales?)\//);
        if (prefix) roots.add(prefix[1]);
      }
      for (const dir of roots) {
        const candidate = adapter.detect(absRoot, dir);
        if (candidate) matches.push({ adapter, detection: candidate });
      }
    }
  }
  matches.sort((a, b) => b.detection.confidence - a.detection.confidence);
  const byRoot = new Map<string, Match>();
  for (const match of matches) {
    const { localesDir, localeFiles } = match.detection;
    if (localesDir && Object.keys(localeFiles).length && !byRoot.has(localesDir)) byRoot.set(localesDir, match);
  }
  // Monorepo fallback: inspect workspace sub-packages (e.g. apps/web)
  const subDirs = localesPathOverride ? [] : findWorkspaceAppDirs(absRoot);
  const subMatches: Array<{ subDir: string; adapter: ScannerAdapter; detection: FrameworkDetection }> = [];
  for (const subDir of subDirs) {
    let subBest: { adapter: ScannerAdapter; detection: FrameworkDetection } | null = null;
    for (const adapter of adapters) {
      const det = adapter.detect(subDir, localesPathOverride);
      if (det && (!subBest || det.confidence > subBest.detection.confidence)) {
        subBest = { adapter, detection: det };
      }
    }
    if (subBest?.detection.localesDir && Object.keys(subBest.detection.localeFiles).length) {
      const rel = path.relative(absRoot, subDir).split(path.sep).join("/");
      const dir = path.posix.join(rel, subBest.detection.localesDir);
      if (!byRoot.has(dir)) byRoot.set(dir, {
        adapter: subBest.adapter,
        detection: { ...subBest.detection, localesDir: dir, notes: [...subBest.detection.notes, "Workspace app " + rel] },
      });
    }
    if (subBest) {
      subMatches.push({ subDir, ...subBest });
    }
  }

  const shared = discoverJsonLocaleFiles(absRoot, ["packages/i18n/locales"]);
  const next = subMatches.find(m => m.detection.framework === "nextjs");
  if (shared.localesDir && next && !localesPathOverride) {
    byRoot.set(shared.localesDir, { adapter: next.adapter, detection: { ...next.detection, ...shared } });
  }
  if (byRoot.size > 1) {
    // Independent apps using the same framework and library can still be
    // checked together. Writes at the parent always require a selection.
    const kinds = new Set([...byRoot.values()].map(({ detection: d }) => d.framework + "/" + d.i18nLibrary));
    const workspaceApps = kinds.size === 1 && subMatches.length === byRoot.size &&
      subMatches.every(m => m.detection.localesDir && Object.keys(m.detection.localeFiles).length)
      ? subMatches.map(m => path.relative(absRoot, m.subDir).split(path.sep).join("/")) : undefined;
    const systems = [...byRoot].map(([dir, m]) => ({ framework: m.detection.framework, path: dir }));
    const scanner = kinds.size === 1 && !workspaceApps ? [...byRoot.values()][0] : undefined;
    return { adapter: scanner?.adapter ?? null, detection: {
      framework: scanner?.detection.framework ?? "unknown", i18nLibrary: scanner?.detection.i18nLibrary ?? null,
      confidence: scanner?.detection.confidence ?? 0, localesDir: null,
      localeFiles: {}, placeholderSyntaxes: [], systems, workspaceApps,
      notes: ["Multiple localization systems. Choose one with wraith init --framework <name> --locales-dir <path>. " +
        systems.map(s => s.framework + " " + s.path).join(", ")],
    }};
  }
  const best = [...byRoot.values()][0] ?? matches[0];
  if (best) return best;
  if (subMatches.length === 1) {
    const m = subMatches[0];
    const relSub = path.relative(absRoot, m.subDir).replace(/\\/g, "/");
    return {
      adapter: m.adapter,
      detection: {
        ...m.detection,
        localesDir: m.detection.localesDir
          ? path.posix.join(relSub, m.detection.localesDir)
          : null,
        notes: [
          ...m.detection.notes,
          `Detected workspace app in "${relSub}".`,
        ],
      },
    };
  }

  if (subMatches.length > 1) {
    const names = subMatches.map((m) => path.relative(absRoot, m.subDir).replace(/\\/g, "/"));
    return {
      adapter: null,
      detection: {
        framework: "unknown",
        i18nLibrary: null,
        confidence: 0,
        localesDir: null,
        localeFiles: {},
        placeholderSyntaxes: ["icu"],
        workspaceApps: names,
        notes: [
          `Monorepo with multiple apps detected (${names.join(", ")}). Run Wraith with --cwd <app-dir> or configure paths.source and paths.locales.`,
        ],
      },
    };
  }

  return {
    adapter: null,
    detection: {
      framework: "unknown",
      i18nLibrary: null,
      confidence: 0,
      localesDir: null,
      localeFiles: {},
      placeholderSyntaxes: ["icu"],
      notes: ["No supported web framework detected (checked React/Next.js, Vue/Nuxt, SvelteKit, Rails, Django)."],
    },
  };
}

export interface LoadedLocaleCatalog {
  entries: Map<string, LocaleEntry>;
  keyToFile: Map<string, string>;
  localKeys?: Map<string, string>;
  ambiguous?: Set<string>;
  files: string[];
  errors: Array<{ file: string; locale: string; error: string }>;
  unsupportedConstructs: Array<{ file: string; key?: string; description: string }>;
}

export function loadLocaleCatalog(
  adapter: ScannerAdapter,
  files: string[],
  locale: string
): LoadedLocaleCatalog {
  const localKeys = new Map<string, string>();
  const ambiguous = new Set<string>();
  const entries = new Map<string, LocaleEntry>();
  const keyToFile = new Map<string, string>();
  const errors: Array<{ file: string; locale: string; error: string }> = [];
  const unsupportedConstructs: Array<{ file: string; key?: string; description: string }> = [];

  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    try {
      const data = adapter.format.readFile(file, locale);
      const layout = jsonCatalogRoots.get(files);
      const parts = path.dirname(layout ? path.relative(layout.root, file) : file).split(path.sep);
      const index = layout ? (parts[0] === "." ? -1 : 0) : parts.map(canonicalizeLocaleTag).lastIndexOf(locale);
      const useNamespacePrefix = file.endsWith(".json") && index >= 0 &&
        ((layout?.namespaced ?? (files.length > 1)) || index < parts.length - 1);
      const ns = [...parts.slice(index + 1), path.basename(file, ".json")].join(".");

      for (const [key, entry] of data.entries) {
        const fullKey = useNamespacePrefix && !key.startsWith(`${ns}.`) ? `${ns}.${key}` : key;
        if (entries.has(fullKey)) ambiguous.add(fullKey);
        localKeys.set(fullKey, key);
        entries.set(fullKey, { ...entry, key: fullKey, file });
        keyToFile.set(fullKey, file);
      }
      if (data.unsupportedConstructs) {
        for (const u of data.unsupportedConstructs) {
          unsupportedConstructs.push({ file, ...u });
        }
      }
    } catch (err) {
      errors.push({
        file,
        locale,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { entries, keyToFile, localKeys, ambiguous, files, errors, unsupportedConstructs };
}

/**
 * Load the authoritative source catalog for a project.
 * For Django/gettext projects where `django-admin makemessages` generates target `.po`
 * files without an English `.po` (or with empty `msgstr`s), extracts source strings
 * directly from `msgid` / `msgid_plural`.
 */
export function loadSourceCatalog(
  adapter: ScannerAdapter,
  detection: FrameworkDetection,
  sourceLocale: string
): LoadedLocaleCatalog {
  const srcFiles = detection.localeFiles[sourceLocale] ?? [];

  if (adapter.format instanceof GettextPoFormatAdapter) {
    const poFormat = adapter.format;
    const candidateFiles =
      srcFiles.length > 0
        ? srcFiles
        : Object.values(detection.localeFiles).flat();
    const entries = new Map<string, LocaleEntry>();
    const keyToFile = new Map<string, string>();
    const errors: Array<{ file: string; locale: string; error: string }> = [];
    const unsupportedConstructs: Array<{ file: string; key?: string; description: string }> = [];

    for (const file of candidateFiles) {
      if (!fs.existsSync(file)) continue;
      try {
        const data = poFormat.readSourceFromMsgids(file, sourceLocale);
        for (const [k, entry] of data.entries) {
          if (!entries.has(k)) {
            entries.set(k, { ...entry, file });
            keyToFile.set(k, file);
          }
        }
      } catch (err) {
        errors.push({
          file,
          locale: sourceLocale,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { entries, keyToFile, files: candidateFiles, errors, unsupportedConstructs };
  }

  return loadLocaleCatalog(adapter, srcFiles, sourceLocale);
}
