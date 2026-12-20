import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, expect, afterEach } from "vitest";
import { initProject, runCheck } from "../src/index.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-history-"));
  dirs.push(dir);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
  const write = (file: string, obj: object) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify(obj));
  };
  write("package.json", { dependencies: { next: "16", "next-intl": "4" } });
  write("messages/en.json", { offer: "Free", ok: "Hello" });
  write("messages/de.json", { offer: "Gratis", ok: "Hallo" });
  const commit = () => {
    git("add", ".");
    git("commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  };
  const check = (strictRules = false, rootDir = dir) =>
    runCheck({ rootDir, strictRules, scope: "translations" });
  return { dir, git, write, commit, check };
}
it("explains existing errors without changing counts, baseline or strict behavior",()=>{
  const {git,write,commit,check,dir}=fixture();
  git("init","-q");
  const translation=commit();
  write("messages/en.json",{offer:"Free for {name}",ok:"Hello there"});
  const source=commit();
  const report=check();
  expect(report).toMatchObject({outcome:"FAIL", errorCount:1});
  expect(report.countsByCode.git_stale).toBeUndefined();
  expect(check(true).countsByCode.git_stale).toBeUndefined();
  const problem=report.issues.items.find(i=>i.code==="placeholder_mismatch")!;
  expect(problem.message).toMatch(/source changed in \w+ on \d{4}-\d\d-\d\d; translation last updated/);
  expect(problem.details).toMatchObject({history:{source:{commit:source},translation:{commit:translation}}});
  expect(report.issues.items.filter(i=>i.severity!=="error").every(i=>!i.details?.history)).toBe(true);
  initProject({rootDir:dir,targetLocales:["de"]});
  expect(runCheck({rootDir:dir,newOnly:true,scope:"translations"}).outcome).toBe("PASS");
  write("messages/de.json",{offer:"Gratis!",ok:"Hallo"});
  expect(check().issues.items.find(i=>i.code==="placeholder_mismatch")!.details?.history).toBeUndefined();
});
it("does not alter ordinary verdicts in a shallow checkout, absent repository or empty history",()=>{
 const {git,write,commit,check,dir}=fixture();
 expect(check().outcome).toBe("PASS");
 git("init","-q"); expect(check().outcome).toBe("PASS");
 commit();
 git("clone","-q","--depth=1","--no-local",dir,"copy");
 const rootDir=path.join(dir,"copy");
 expect(check(false,rootDir).outcome).toBe("PASS");
 write("copy/messages/en.json",{offer:"Free {name}",ok:"Hello"});
 expect(check(false,rootDir).outcome).toBe("FAIL");
});
