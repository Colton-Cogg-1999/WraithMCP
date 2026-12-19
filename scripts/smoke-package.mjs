import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "wraith packed "));
const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], { encoding: "utf8" });
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const client = new Client({ name: "wraith-install-test", version });
try {
  const tar = process.argv[2] ? path.resolve(process.argv[2])
    : path.join(temp, npm("pack", "--silent", "--pack-destination", temp).trim());
  npm("install", "--no-fund", "--no-audit", "--prefix", temp, tar);
  const bin = path.join(temp, "node_modules/wraith-mcp/dist/bin.js");
  const cwd = path.join(temp, "app");
  fs.cpSync("examples/quickstart", cwd, { recursive: true });
  function run(status, ...args) {
    const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8", timeout: 30000 });
    assert.equal(r.status, status, r.stderr + r.stdout);
    return r.stdout.trim();
  }
  assert.equal(run(0, "--version"), version);
  assert.equal(JSON.parse(run(1, "doctor", "--json")).initialized, false);
  assert(!fs.existsSync(path.join(cwd, ".wraith")));
  const config = path.join(cwd, ".mcp.json");
  fs.writeFileSync(config, JSON.stringify({ mcpServers: { other: { command: "keep" } } }));
  run(0, "init", "--targets", "de", "--mcp-config");
  run(0, "init", "--mcp-config");
  assert.deepEqual(JSON.parse(fs.readFileSync(config, "utf8")).mcpServers, {
    other: { command: "keep" }, wraith: { command: "wraith", args: ["mcp"] },
  });
  assert.match(run(1, "check"), /placeholder_mismatch/);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin, "mcp"], cwd }));
  assert.equal(client.getServerVersion().version, version);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 12);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return JSON.parse(r.content[0].text);
  };
  assert.equal((await call("check")).outcome, "FAIL");
  assert.equal((await call("apply", { targetLocale: "de", translations: [{ key: "welcome", value: "Hallo {name}!" }] })).ok, true);
  assert.equal((await call("check")).outcome, "PASS");
  assert.equal(JSON.parse(run(0, "doctor", "--json")).outcome, "PASS");
  console.log(`Wraith ${version} installed. CLI and MCP verified a broken React greeting and its repair.`);
} finally {
  await client.close();
  fs.rmSync(temp, { recursive: true, force: true });
}
