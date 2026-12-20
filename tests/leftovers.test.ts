import { it, expect } from "vitest";
import { encodeZeroWidthKeyId } from "../src/core/pseudo.js";
import { analyzeVisible, findLeftovers } from "../src/core/leftovers.js";
import { initProject } from "../src/core/init.js";
import { nextIntlPkg, project } from "../dev/audit/helpers.js";
import fs from "node:fs";
import path from "node:path";

it("finds mixed visible content, repeated labels and literal brackets, with a likely location", () => {
  const rootDir = project({"src/Nav.tsx": "export default () => (\n  <a>Forgot password</a>\n)"});
  const value = "[" + encodeZeroWidthKeyId("greeting") + "Ħëļļø] Forgot password";
  const result = analyzeVisible(rootDir, [{route:"/signin", texts:[value, "Forgot password", "[Help]", "  "]}]);
  expect(result.pages[0].traced).toBe(1);
  expect(result.pages[0].findings).toContainEqual({text:"Forgot password",count:2,file:"src/Nav.tsx",line:2});
  expect(result.pages[0].findings).toContainEqual({text:"[Help]",count:1});
  expect(result.outcome).toBe("FAIL");
});
it("cannot pass a route with no proof the pseudo-locale loaded", () => {
  const root = project({});
  const good = {route:"/",texts:["["+encodeZeroWidthKeyId("word")+"Ɓëé]"]};
  expect(analyzeVisible(root,[good]).outcome).toBe("PASS");
  expect(analyzeVisible(root,[good,{route:"/bad",texts:["Normal"]}]).outcome).toBe("INCONCLUSIVE");
  expect(analyzeVisible(root,[]).outcome).toBe("INCONCLUSIVE");
});
it("rejects remote origins before launching a browser", async () => {
  await expect(findLeftovers({rootDir:project({}),url:"https://example.org",routes:["/"]})).rejects.toThrow(/loopback/);
});
it("installs the final rendered review instruction", () => {
  const root=project({"package.json":nextIntlPkg,"messages/en.json":'{"a":"Text"}'});
  initProject({rootDir:root,sourceLocale:"en",targetLocales:["de"],writeAgentRule:true});
  expect(fs.readFileSync(path.join(root,"AGENTS.md"),"utf8")).toContain("wraith leftovers");
});

it("recognizes one traced sentence split by inline links and preserves trailing copy", () => {
  const page = {route:"/", texts:["["+encodeZeroWidthKeyId("terms")+"Ŕéàð", "Ţéŕɱš", "ñôŵ] Learn more"]};
  const report = analyzeVisible(project({}), [page]);
  expect(report.pages[0].traced).toBe(1);
  expect(report.pages[0].findings).toEqual([{text:"Learn more",count:1}]);
});

it("prefers the visible literal to imports, README text and substrings", () => {
  const root = project({"README.md":"Click here", "src/App.tsx":"import { Click } from './Click'",
    "src/Header.tsx":"export default () => <header className='ClickLabel'>Click</header>"});
  const [page] = analyzeVisible(root,[{route:"/",texts:["Click","here"]}]).pages;
  expect(page.findings).toEqual([{text:"Click",count:1,file:"src/Header.tsx",line:1},{text:"here",count:1}]);
});
