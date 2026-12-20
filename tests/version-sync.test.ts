import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createCli } from "../src/cli.js";
const read = (file: string) => readFileSync(file, "utf8");
const version = JSON.parse(read("package.json")).version;

it("keeps the CLI, server, bundle and TMX release identifiers aligned", () => {
  expect(createCli().version()).toBe(version);
  for (const file of ["server.json","mcpb/manifest.json","package-lock.json"]) {
    expect(JSON.parse(read(file)).version, file).toBe(version);
  }
  expect(read("src/mcp/server.ts")).toContain(`version: "${version}"`);
  expect(read("src/core/tms.ts")).toContain(`creationtoolversion="${version}"`);
});
