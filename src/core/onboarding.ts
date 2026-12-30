import fs from "node:fs";
import path from "node:path";
import { detectProjectAdapter } from "../adapters/registry.js";
import { runCheck } from "./check.js";
import { atomicWriteFileSync, resolveConfinedPath } from "./security.js";
import { WraithStore } from "./store.js";

export function doctor(rootDir: string) {
  const store = new WraithStore(rootDir);
  const config = store.readConfig();
  const { detection } = detectProjectAdapter(rootDir, config.framework, config.paths.locales, config.placeholders);
  const check = runCheck({ rootDir, gate: "broken", limit: 3 });
  const advice: string[] = [];
  if (!store.exists()) advice.push("Run wraith init --interactive to choose languages.");
  if (detection.workspaceApps) advice.push(`Use --cwd for edits in each app: ${detection.workspaceApps.join(", ")}.`);
  if (!check.totalSourceKeys && !check.coverage.documentsChecked) advice.push("Check the source locale and catalog path with wraith scan.");
  if (!check.targetLocales.length) advice.push("Choose translation targets with wraith init --targets de,fr.");
  if (check.countsByCode.missing_baseline) advice.push("Verify manually added translations, then run wraith import --format locales.");
  return {
    node: process.version, initialized: store.exists(), framework: check.framework,
    library: detection.i18nLibrary, catalogs: detection.localesDir, source: check.sourceLocale,
    targets: check.targetLocales, keys: check.totalSourceKeys, files: check.coverage.filesScanned,
    outcome: check.outcome, errors: check.errorCount, warnings: check.warningCount,
    advice: [...advice, ...check.inconclusiveReasons], findings: check.issues.items,
  };
}

// Preserve other servers and avoid replacing an existing custom launch command.
export function planMcpConfig(root: string): () => void {
  const file = path.join(fs.realpathSync(root), ".mcp.json");
  if (resolveConfinedPath(root, ".mcp.json") !== file) throw new Error("Refusing a linked .mcp.json");
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Expected a JSON object in .mcp.json");
  if (!Object.hasOwn(config, "mcpServers")) config.mcpServers = {};
  const servers = config.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) throw new Error("Invalid mcpServers in .mcp.json");
  if (Object.hasOwn(servers, "wraith")) {
    if (servers.wraith?.command === "wraith" && JSON.stringify(servers.wraith.args) === '["mcp"]') return () => {};
    throw new Error("Existing Wraith configuration in .mcp.json. Review it before replacing it.");
  }
  servers.wraith = { command: "wraith", args: ["mcp"] };
  return () => atomicWriteFileSync(file, JSON.stringify(config, null, 2) + "\n", 0o600);
}
