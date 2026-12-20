import { expect, it } from "vitest";
import { ConfigSchema, ConfigPathsSchema } from "../src/core/types.js";

it("applies nested path defaults when the configuration omits paths", () => {
  const defaults = ConfigSchema.parse({}).paths;
  expect(defaults).toEqual(ConfigPathsSchema.parse({}));
  expect(defaults.ignore).toContain("node_modules");
});
