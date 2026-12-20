import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it } from "vitest";

const action = parse(readFileSync("action.yml", "utf8"));
const gate = action.runs.steps.find((s: {id?:string}) => s.id === "gate");
it("keeps extraction and strict checks opt-in without changing action outputs", () => {
  expect(Object.keys(action.outputs)).toEqual(["check","flagged","open-questions"]);
  expect(action.inputs.comment.default).toBe("true");
  for (const input of ["fail-on-unextracted","new-only","strict-rules","strict"]) {
    expect(action.inputs[input]?.default, input).toBe("false");
    expect(gate.env[input.replaceAll("-","_").toUpperCase()]).toBe("${{ inputs." + input + " }}");
    expect(gate.run).toContain("--"+input);
  }
});
