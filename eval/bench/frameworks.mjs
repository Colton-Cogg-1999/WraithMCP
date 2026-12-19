import { checkCatalog } from "./framework-catalog.mjs";
// Scans only. Never install dependencies or execute code in the example repos.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const holdout = process.argv.includes("--holdout");
const manifest = holdout ? "./framework-holdout.json" : "./frameworks.json";
const cases = JSON.parse(fs.readFileSync(new URL(manifest, import.meta.url), "utf8"));
const otherBuild = process.argv.slice(2).find(arg => arg !== "--holdout");
const cache = fileURLToPath(new URL("../cache/frameworks/", import.meta.url));
const api = await import(otherBuild ? pathToFileURL(path.resolve(otherBuild)).href : "../../dist/index.js");
api.ensureBootstrapped();

function checkout({ repo, commit, app }) {
  const root = path.join(cache, repo, commit);
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
    git("init", "-q");
    git("fetch", "-q", "--depth=1", "https://github.com/" + repo + ".git", commit);
    git("checkout", "-q", "--detach", commit);
  }
  if (git("rev-parse", "HEAD") !== commit || git("status", "--porcelain")) {
    throw new Error("Unexpected checkout in " + root);
  }
  return path.join(root, app);
}

function matches(result, [kind, file, value]) {
  const relevant = item => file.endsWith("/") ? item.file.startsWith(file) : item.file === file;
  // The target substring is fingerprinted so the probe keeps its exact semantics without shipping copy.
  const exact = text => createHash("sha256").update(text).digest("hex") === value.sha256;
  function contains(text) {
    for (let i = 0; i <= text.length - value.length; i++) {
      if (exact(text.slice(i, i + value.length))) return true;
    }
    return false;
  }
  switch (kind) {
    case "text": return result.hardcodedStrings.some(i => relevant(i) && exact(i.text));
    case "contains": return result.hardcodedStrings.some(i => relevant(i) && contains(i.text));
    case "noText": return !result.hardcodedStrings.some(i => relevant(i) && contains(i.text));
    case "key": return !!result.usageByKey[value]?.some(relevant);
    case "concat": return result.concatenations.some(relevant);
    case "noConcat": return !result.concatenations.some(i => relevant(i) && (!value || contains(i.expression)));
    default: throw new Error("Unknown probe " + kind);
  }
}

let total = 0, failed = 0, catalogs = 0;
for (const example of cases) {
  const root = fs.realpathSync(checkout(example));
  const { adapter, detection } = api.detectProjectAdapter(root);
  if (!adapter || detection.framework !== example.framework) throw new Error("Detection failed for " + root);
  const config = new api.WraithStore(root).readConfig();
  const result = adapter.scanSource(root, {
    sourcePaths: config.paths.source, ignore: config.paths.ignore, i18nLibrary: detection.i18nLibrary,
  });
  if (!result.filesScanned || result.parseFailures?.length) {
    console.error("Incomplete scan", example.repo, result.parseFailures);
    process.exitCode = 1;
  }
  try {
    checkCatalog(api, example.framework, root);
    catalogs++;
  } catch (error) {
    console.error(example.repo, error.message);
    process.exitCode = 1;
  }
  const misses = example.probes.filter(probe => !matches(result, probe));
  total += example.probes.length;
  failed += misses.length;
  console.log([example.framework, example.repo, result.filesScanned, result.hardcodedStrings.length,
    result.concatenations.length, example.probes.length - misses.length, example.probes.length].join("\t"));
  for (const probe of misses) console.error(example.repo, probe);
}
console.log(`${total - failed}/${total} probes across ${cases.length} checkouts`);
console.log(`${catalogs}/${cases.length} seeded catalog checks`);
if (failed) process.exitCode = 1;
