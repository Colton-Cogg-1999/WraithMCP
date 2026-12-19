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
