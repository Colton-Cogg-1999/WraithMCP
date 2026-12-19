#!/usr/bin/env node
// An offline MCP client for the Wraith GitHub beta. All data is disposable.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

function findServer() {
  if (process.env.WRAITH_BIN) return fs.realpathSync(process.env.WRAITH_BIN);
  const built = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  if (fs.existsSync(built) && fs.existsSync(new URL("../src/mcp/server.ts", import.meta.url))) return built;
  const root = execFileSync("npm", ["root", "-g"], { encoding: "utf8", shell: process.platform === "win32" }).trim();
  const installed = path.join(root, "wraith-mcp/dist/bin.js");
  if (fs.existsSync(installed)) return fs.realpathSync(installed);
  throw new Error("Install the Wraith GitHub beta globally or run npm run build in the checkout first.");
}

const bin = findServer();
const require = createRequire(bin);
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const project = fs.mkdtempSync(path.join(os.tmpdir(), "wraith checkout "));
const file = name => path.join(project, name);
const write = (name, data) => fs.writeFileSync(file(name), typeof data === "string" ? data : JSON.stringify(data, null, 2));
const read = name => fs.readFileSync(file(name), "utf8");
let client;
async function connect() {
  await client?.close();
  client = new Client({ name: "wraith-demo", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin, "mcp"], cwd: project }));
}
async function call(name, args = {}, expectRejection = false) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError && !expectRejection) throw new Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
}
const key = "offer";
const apply = (value, reject) => call("apply", { targetLocale: "de", translations: [{ key, value }] }, reject);
const section = (n, title) => console.log(`\n${n}  ${title}`);
try {
  fs.mkdirSync(file("messages"));
  write("package.json", { private: true, dependencies: { next: "15", react: "19", "next-intl": "4" } });
  write("Checkout.tsx", `import {useTranslations} from "next-intl";
export function Checkout({name}: {name:string}) {
  const t = useTranslations();
  return <p>{t("offer", {name})}</p>;
}`);
  write("messages/en.json", { offer: "{name}, shipping is free today!" });
  write("messages/de.json", {});
  execFileSync(process.execPath, [bin, "init", "--targets", "de", "--no-agent-rule"], { cwd: project });
  await connect();
  const { items } = await call("prepare", { targetLocale: "de" });
  assert.equal(items[0].key, key);
  const site = items[0].usageSites[0];
  console.log(`WRAITH MCP    Checkout · English → German\n${site.file}:${site.line}    ${items[0].source}`);

  section(1, "Catch a broken suggestion before it reaches the app");
  const before = read("messages/de.json");
  const broken = "Heute ist der Versand kostenlos!";
  const rejected = await apply(broken, true);
  assert.equal(rejected.errors[0].code, "placeholder_mismatch");
  assert.equal(read("messages/de.json"), before);
  console.log(`   BLOCKED   ${broken}\n             ${rejected.errors[0].message}\n             German file unchanged.`);

  section(2, "Keep the customer’s name");
  const fixed = "{name}, heute ist der Versand kostenlos!";
  assert.equal((await apply(fixed)).ok, true);
  assert.equal((await call("check")).outcome, "PASS");
  console.log(`   PASS      ${fixed}`);

  section(3, "Start a fresh session after the offer changes");
  const changed = "{name}, shipping is free on orders over €50.";
  write("messages/en.json", { offer: changed });
  await connect();
  const stale = await call("check");
  assert.equal(stale.countsByCode.stale_source, 1);
  console.log(`   STALE     ${changed}\n             ${stale.issues.items.find(i => i.code === "stale_source").message}`);
  const updated = "{name}, für Bestellungen über 50 € ist der Versand kostenlos.";
  assert.equal((await apply(updated)).ok, true);
  assert.equal((await call("check")).outcome, "PASS");
  console.log(`   PASS      ${updated}`);

  section(4, "Simulate a Crowdin reviewer’s edit locally");
  await call("export", { format: "xliff12", outDir: "handoff" });
  const xlf = read("handoff/de.xlf");
  const reviewed = xlf.replace("für Bestellungen über 50 € ist der Versand kostenlos.", "bei Bestellungen über 50 € liefern wir kostenlos.").replace('state="translated"', 'state="final"');
  write("approved.xlf", reviewed);
  const imported = await call("import", { file: "approved.xlf", format: "xliff" });
  assert.equal(imported.applied, 1);
  const review = await call("qe_audit", { mode: "status" });
  assert.equal(review.summary.humanVerified, 1);
  const offer = JSON.parse(read("messages/de.json")).offer;
  assert.match(offer, /liefern wir kostenlos/);
  const final = await call("check");
  assert.equal(final.outcome, "PASS");
  console.log(`   APPROVED  ${offer}\n\n${final.outcome} · ${final.errorCount} errors · ${review.summary.humanVerified} approved translation`);
  console.log("Sample translations supplied by the demo. No model or Crowdin account used.");
} finally {
  await client?.close();
  if (process.argv.includes("--keep")) console.log(`Inspect the project and XLIFF files in ${project}`);
  else fs.rmSync(project, { recursive: true, force: true });
}
