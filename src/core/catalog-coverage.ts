import path from "node:path";
import { walkFiles } from "../adapters/utils.js";

// Independent of framework detection so a missed root or subtree cannot turn green.
export function catalogInventory(root: string, ignore: string[]): string[] {
  const extensions = new Set([".arb", ".xcstrings", ".po", ".xml", ".json", ".yaml", ".yml"]);
  return walkFiles(root, ["."], [...ignore, ".wraith", ".git", "node_modules"], extensions)
    .map(file => path.relative(root, file).split(path.sep).join("/"))
    .filter(file => {
      if (/\.(arb|xcstrings|po|i18n\.json)$/i.test(file)) return true;
      if (/(^|\/)values[^/]*\/strings\.xml$/.test(file)) return true;
      if (/(^|\/)config\/locales\/.+\.ya?ml$/.test(file)) return true;
      return /(^|\/)(locales?|messages|translations|i18n|langs|l10n)\/(?:.*\/)?[a-z]{2,3}(?:[-_][a-z0-9]+)*(?:\/.*)?\.json$/i.test(file);
    });
}

// Offer independent selections. Selecting one tree never clears coverage for another.
export function selectionCommands(
  systems: {framework: string; path: string}[],
  files: string[],
): string[] {
  const choices = new Map<string, string>();
  for (const system of systems) choices.set(system.path, system.framework);
  const sources = new Map<string, string>();
  for (const file of files) {
    const po = file.match(/^(.+)\/[^/]+\/LC_MESSAGES\/[^/]+\.po$/);
    if (po) choices.set(po[1], "django");
    const json = file.match(/^(.*?\b(?:locales?|translations|messages|i18n|langs))\/([a-z]{2,3}(?:[-_][a-z0-9]+)*)(?:\/.*|(?:\.i18n)?\.json)$/i);
    if (!json) continue;
    const [, dir, language] = json;
    if (/^en($|[-_])/i.test(language) && !choices.has(dir) && !systems.some(s => file.startsWith(s.path + "/"))) choices.set(dir, "react");
    const locale = language.replace("_", "-");
    if (/^en($|-)/i.test(locale) && (!sources.has(dir) || locale === "en" || locale === "en-US")) {
      if (sources.get(dir) !== "en") sources.set(dir, locale);
    }
  }
  const quote = (s: string) => /^[\w./-]+$/.test(s) ? s : "'" + s.replaceAll("'", "'\\''") + "'";
  return Array.from(choices, ([dir, framework]) => {
    const source = sources.get(dir);
    return "Select separately: wraith init --framework " + framework + " --locales-dir " + quote(dir) +
      (source && source !== "en" ? " --source " + source : "");
  });
}
