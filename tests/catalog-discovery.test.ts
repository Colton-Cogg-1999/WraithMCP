import {it,expect,afterEach} from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {detectProjectAdapter,loadSourceCatalog,runCheck} from "../src/index.js";
const dirs:string[]=[];
export function project(files:Record<string,unknown>){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"catalogs-"));
 dirs.push(root);
 for(const [name,value] of Object.entries(files)){
  const dest=path.join(root,name);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.writeFileSync(dest,typeof value==="string"?value:JSON.stringify(value));
 }
 return root;
}
afterEach(()=>{for(const dir of dirs.splice(0))fs.rmSync(dir,{recursive:true,force:true})});
it("loads source namespaces before generated Paraglide output",()=>{
 const rootDir=project({
 "package.json":{dependencies:{svelte:"5","@inlang/paraglide-js":"2"}},
 "project.inlang/settings.json":{"plugin.inlang.messageFormat":{pathPattern:"./custom/{locale}.json"}},
 "custom/en.json":{old:"stale"},"custom/pl.json":{old:"stale"},
 "custom/source/en/auth/login.json":{title:"Hello {name}"},
 "custom/source/pl/auth/login.json":{title:"Hej"},
 "custom/source/en/admin/login.json":{title:"Admin"},
 "custom/source/pl/admin/login.json":{title:"Admin"}
 });
 const {adapter,detection}=detectProjectAdapter(rootDir);
 expect([...loadSourceCatalog(adapter!,detection,"en").entries.keys()].sort()).toEqual(["admin.login.title","auth.login.title"]);
 expect(runCheck({rootDir,scope:"translations"}).countsByCode.placeholder_mismatch).toBe(1);
});
it("cannot pass with unexamined catalogs even when the selected messages match",()=>{
 const rootDir=project({"package.json":{dependencies:{react:"19"}},"locales/en.json":{title:"title"},"locales/de.json":{title:"Titel"},"public/locales/en/common.json":{x:"x"},"public/locales/de/common.json":{x:"y"}});
 const result=runCheck({rootDir,scope:"translations"});
 expect(result.outcome).toBe("INCONCLUSIVE");
 expect(result.inconclusiveReasons.join(" ")).toContain("public/locales/de/common.json");
});
