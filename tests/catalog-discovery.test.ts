import {it,expect,afterEach} from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {detectProjectAdapter,loadSourceCatalog,runCheck} from "../src/index.js";
const dirs:string[]=[];
export function project(files:Record<string,unknown>){
 // macOS exposes its temp directory through a symlink. Use the same physical root as discovery.
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"catalogs-")));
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
import {applyTranslations,initProject} from "../src/index.js";
it("refuses ambiguous locale aliases before changing either file",()=>{
 const rootDir=project({"package.json":{dependencies:{react:"19"}},"locales/en.json":{a:"A"},"locales/de-DE.json":{a:"B"},"locales/de_DE.json":{a:"C"}});
 const r=applyTranslations({rootDir,targetLocale:"de-DE",translations:[{key:"a",value:"D"}]});
 expect(r.errors[0]?.code).toBe("ambiguous_target");
 expect(r.filesWritten).toEqual([]);
});
it("checks readback before recording an edit and restores the target on mismatch",()=>{
 const rootDir=project({"package.json":{dependencies:{react:"19"}},"locales/en.json":{a:"A"},"locales/de.json":{a:"B"}});
 const format=detectProjectAdapter(rootDir).adapter!.format;
 const save=format.applyUpdates;
 try {
  format.applyUpdates=()=> "wrong";
  const result=applyTranslations({rootDir,targetLocale:"de",translations:[{key:"a",value:"C"}]});
  expect(result.errors[0]?.code).toBe("write_integrity_error");
  expect(result.appliedCount).toBe(0);
  expect(fs.readFileSync(path.join(rootDir,"locales/de.json"),"utf8")).toBe('{"a":"B"}');
 } finally { format.applyUpdates=save; }
});
it("changes only the requested ARB token, even with metadata, escapes and CRLF",()=>{
 const raw='{\r\n\t"b": "a\\u0062", "@a": {"description":"Keep"}, "a": "Old"\r\n}';
 const rootDir=project({"pubspec.yaml":"dependencies:\n  flutter:\n    sdk: flutter","lib/l10n/app_en.arb":{a:"Title",b:"Other"},"lib/l10n/app_de.arb":raw});
 const result=applyTranslations({rootDir,targetLocale:"de",translations:[{key:"a",value:"Neu"}]});
 expect(result.ok).toBe(true);
 expect(fs.readFileSync(path.join(rootDir,"lib/l10n/app_de.arb"),"utf8")).toBe(raw.replace("Old","Neu"));
});
it("routes newly translated nested namespaces into the matching locale tree",()=>{
 const rootDir=project({"package.json":{dependencies:{svelte:"5","@inlang/paraglide-js":"2"}},"messages/source/en/auth/login.json":{title:"Log in"},"messages/source/en/common.json":{hello:"Hello"}});
 const r=applyTranslations({rootDir,targetLocale:"pl",translations:[{key:"auth.login.title",value:"Zaloguj"}]});
 expect(r.filesWritten).toEqual(["messages/source/pl/auth/login.json"]);
 expect(r.ok).toBe(true);
});
it("keeps namespace identity while a target only has one of two files",()=>{
 const rootDir=project({"package.json":{dependencies:{electron:"33","react-i18next":"1"}},"locales/en/game.json":{a:"A"},"locales/en/page.json":{b:"B"},"locales/de/game.json":{a:"A"}});
 const r=applyTranslations({rootDir,targetLocale:"de",translations:[{key:"game.a",value:"Spiel"}]});
 expect(r.filesWritten).toEqual(["locales/de/game.json"]);
 expect(r.ok).toBe(true);
});
it("finds i18n suffixes in shared packages and retains them for new locales",()=>{
 const rootDir=project({"packages/i18n/src/locales/en.i18n.json":{save:"Save"},"packages/i18n/src/locales/de.i18n.json":{save:"Speichern"}});
 expect(runCheck({rootDir,scope:"translations"}).totalSourceKeys).toBe(1);
 expect(applyTranslations({rootDir,targetLocale:"fr",translations:[{key:"save",value:"Enregistrer"}]}).filesWritten).toEqual(["packages/i18n/src/locales/fr.i18n.json"]);
});
it("requires a choice for Flutter with an iOS catalog",()=>{
 const rootDir=project({"pubspec.yaml":"dependencies:\n  flutter:\n    sdk: flutter","lib/l10n/intl_en.arb":{title:"Hi"},"ios/App.xcstrings":{sourceLanguage:"en",strings:{hi:{}}}});
 const r=runCheck({rootDir,scope:"translations"});
 expect(r.outcome).toBe("INCONCLUSIVE");
 expect(r.inconclusiveReasons.join(" ")).toMatch(/flutter.*lib\/l10n/i);
 expect(r.inconclusiveReasons.join(" ")).toMatch(/ios.*ios/);
 expect(detectProjectAdapter(rootDir).adapter).toBeNull();
 expect(detectProjectAdapter(rootDir,"flutter").detection.localesDir).toBe("lib/l10n");
});
it("enumerates Rails and separate Vue roots",()=>{
 const rootDir=project({"Gemfile":"gem 'rails'","config/locales/en.yml":"en:\n  title: Hi","package.json":{dependencies:{vue:"3","vue-i18n":"9"}},"app/javascript/widget/i18n/locale/en/ui.json":{title:"Hi"},"app/javascript/dashboard/i18n/locale/en/ui.json":{title:"Hi"}});
 expect(detectProjectAdapter(rootDir).adapter).toBeNull();
 const r=runCheck({rootDir,scope:"translations"});
 for(const name of ["rails","config/locales","vue","dashboard/i18n/locale","widget/i18n/locale"]) expect(r.inconclusiveReasons.join(" ")).toContain(name);
});
it.each([
 ["next","apps/web/lib/i18n/locales/en/translation.json","apps/web"],
 ["next","packages/i18n/locales/en/common.json","apps/web"],
 ["@angular/core","UI/Web/src/assets/langs/en.json","UI/Web"],
 ["@angular/core","packages/ui-core/i18n/assets/i18n/en.json","."],
 ["electron","public/locales/en/gamepage.json","."],
 ["astro","packages/starlight/src/translations/en.json","."],
 ["vue","vue3/src/locales/en.json","vue3"],
])("discovers %s catalogs at %s", (dep,file,app)=>{
 const root=project({[app+"/package.json"]:{dependencies:{[dep]:"1"}},[file]:{save:"Save"}});
 expect(detectProjectAdapter(root).detection.localeFiles.en).toContain(path.join(root,file));
});
it("finds nested Django domains",()=>{
 const root=project({"manage.py":"","src/project/locale/de/LC_MESSAGES/django.po":"msgid \"A\"\nmsgstr \"B\""});
 expect(detectProjectAdapter(root).detection.localeFiles.de).toHaveLength(1);
});
it("finds Android resource modules outside app",()=>{
 const root=project({"ui/i18n/src/main/res/values/strings.xml":"<resources/>"});
 expect(detectProjectAdapter(root).detection.localeFiles.en).toHaveLength(1);
});
it("uses an available regional source for react-i18next",()=>{
 const rootDir=project({"package.json":{dependencies:{react:"19","react-i18next":"1"}},"locales/en-US/ui.json":{title:"Ready"},"locales/de-DE/ui.json":{title:"Fertig"}});
 expect(runCheck({rootDir,scope:"translations"}).sourceLocale).toBe("en-US");
 expect(initProject({rootDir,writeAgentRule:false}).config.sourceLocale).toBe("en-US");
});
it("selects the sole catalog-bearing app without guessing between two apps",()=>{
 const rootDir=project({"apps/docs/package.json":{dependencies:{react:"19"}},"apps/web/package.json":{dependencies:{next:"14"}},"apps/web/public/locales/en/common.json":{a:"A"}});
 expect(detectProjectAdapter(rootDir).detection.localesDir).toBe("apps/web/public/locales");
 fs.mkdirSync(path.join(rootDir,"apps/docs/locales"));
 fs.writeFileSync(path.join(rootDir,"apps/docs/locales/en.json"),'{"a":"A"}');
 expect(detectProjectAdapter(rootDir).detection.systems).toHaveLength(2);
});
it("includes the legacy zhtw folder without discarding language variants",()=>{
 const rootDir=project({"package.json":{dependencies:{next:"14"}},"locales/en/page.json":{a:"A"},"locales/zhtw/page.json":{a:"甲"}});
 expect(detectProjectAdapter(rootDir).detection.localeFiles["zh-TW"]).toHaveLength(1);
});
it("lists backend domain roots and a nested Vue client together",()=>{
 const rootDir=project({"manage.py":"","cookbook/locale/de/LC_MESSAGES/django.po":"","recipes/locale/de/LC_MESSAGES/django.po":"","vue3/package.json":{dependencies:{vue:"3"}},"vue3/src/locales/en.json":{x:"X"}});
 const d=detectProjectAdapter(rootDir).detection;
 expect(d.systems?.map(x=>x.path).sort()).toEqual(["cookbook/locale","recipes/locale","vue3/src/locales"]);
});
it("reports all Angular feature catalog roots",()=>{
 const rootDir=project({"package.json":{dependencies:{"@angular/core":"20"}},"packages/ui/assets/i18n/en.json":{a:"A"},"packages/core/src/lib/i18n/en/info.json":{a:"A"}});
 expect(detectProjectAdapter(rootDir).detection.systems).toHaveLength(2);
});
it("retains known errors but reports incomplete coverage with their paths",()=>{
 const rootDir=project({"package.json":{dependencies:{react:"19"}},"locales/en.json":{a:"A"},"locales/de.json":{},"translations/fr.json":{a:"A"}});
 const result=runCheck({rootDir,scope:"translations"});
 expect(result.outcome).toBe("INCONCLUSIVE");
 expect(result.countsByCode.missing_key).toBe(1);
 expect(result.coverage.skippedFiles.map(f=>f.file)).toContain("translations/fr.json");
});
it("discovers Compose resources separately from Android XML",()=>{
 const rootDir=project({"app/src/main/res/values/strings.xml":"<resources/>","shared/src/commonMain/composeResources/values/strings.xml":"<resources/>"});
 expect(detectProjectAdapter(rootDir).detection.systems).toHaveLength(2);
});
it("does not reinterpret one namespace as many when iw and he coexist",()=>{
 const root=project({"package.json":{dependencies:{next:"14"}},"locales/en/common.json":{save:"Save"},"locales/he/common.json":{save:"שמור"},"locales/iw/common.json":{}});
 const {adapter,detection}=detectProjectAdapter(root);
 expect(loadSourceCatalog(adapter!,detection,"en").entries.has("save")).toBe(true);
});
it("retains a Django scanner across multiple gettext domains but requires a choice for edits",()=>{
 const rootDir=project({"manage.py":"","locale/de/LC_MESSAGES/django.po":"msgid \"Hi\"\nmsgstr \"Hallo\"","docs/locale/de/LC_MESSAGES/django.po":"msgid \"Hi\"\nmsgstr \"Hallo\""});
 const found=detectProjectAdapter(rootDir);
 expect(found.detection.framework).toBe("django");
 expect(found.adapter?.id).toBe("django");
 expect(runCheck({rootDir,scope:"translations"}).outcome).toBe("INCONCLUSIVE");
 expect(applyTranslations({rootDir,targetLocale:"de",translations:[{key:"Hi",value:"Guten Tag"}]}).ok).toBe(false);
});
it("verifies generated Paraglide files against the editable tree including after build",()=>{
 const rootDir=project({
 "package.json":{dependencies:{svelte:"5","@inlang/paraglide-js":"2"}},
 "messages/source/en/auth/login.json":{title:"Hello {name}"},
 "messages/source/de/auth/login.json":{title:"Hallo {name}"},
 "messages/en.json":{auth:{login:{title:"Hello {name}"}}},
 "messages/de.json":{auth:{login:{title:"Hallo {name}"}}}
 });
 const check=()=>runCheck({rootDir,scope:"translations",gate:"broken"});
 expect(check().outcome).toBe("PASS");
 fs.writeFileSync(path.join(rootDir,"messages/de.json"),'{"auth":{"login":{"title":"Hallo"}}}');
 expect(check().outcome).toBe("INCONCLUSIVE");
});
