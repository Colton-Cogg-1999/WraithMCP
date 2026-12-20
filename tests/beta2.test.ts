import { afterEach, expect, it } from "vitest";
import { applyTranslations, initProject, runCheck } from "../src/index.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dirs: string[] = [];
function app() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-beta2-"));
  dirs.push(rootDir);
  const write = (file: string, data: unknown) => {
    fs.mkdirSync(path.dirname(path.join(rootDir, file)), {recursive:true});
    fs.writeFileSync(path.join(rootDir,file), typeof data === "string" ? data : JSON.stringify(data));
  };
  write("package.json",{dependencies:{next:"16","next-intl":"4"}});
  write("src/Home.tsx","export default () => <div>Hello world</div>");
  write("messages/en.json",{hello:"Hello {name}",bye:"See you soon"});
  write("messages/de.json",{hello:"Hallo {name}"});
  return {rootDir,write};
}
afterEach(()=>{for(const dir of dirs.splice(0))fs.rmSync(dir,{recursive:true,force:true})});
it("reports incomplete work without hiding it, keeps strict mode and blocks corrupt text",()=>{
  const {rootDir,write}=app();
  const check=()=>runCheck({rootDir,gate:"broken"});
  expect(check()).toMatchObject({outcome:"PASS",unfinishedCount:1,countsByCode:{missing_key:1,hardcoded_string:1}});
  expect(runCheck({rootDir,gate:"strict"}).outcome).toBe("FAIL");
  write("messages/de.json",{hello:"Hallo"});
  expect(check()).toMatchObject({outcome:"FAIL",countsByCode:{placeholder_mismatch:1}});
  write("messages/de.json","{");
  expect(check()).toMatchObject({outcome:"INCONCLUSIVE",errorCount:0,countsByCode:{locale_parse_error:1}});
  expect(runCheck({rootDir,gate:"broken",strictRules:true}).outcome).toBe("FAIL");
});
it("compares with first init only and never excuses missing coverage",()=>{
 const {rootDir,write}=app();
 const check=()=>runCheck({rootDir,gate:"strict",newOnly:true});
 expect(check().outcome).toBe("INCONCLUSIVE");
 initProject({rootDir,targetLocales:["de"]});
 expect(check().outcome).toBe("PASS");
 write("messages/de.json",{hello:"Hallo"});
 initProject({rootDir});
 expect(check().outcome).toBe("FAIL");
 write("messages/de.json",{hello:"Hallo {name}"});
 write("locales/fr.json",{hello:"Bonjour"});
 expect(check().outcome).toBe("INCONCLUSIVE");
});
it("never passes scanned source when only regional catalogs exist",()=>{
 const {rootDir}=app();
 fs.renameSync(path.join(rootDir,"messages/en.json"),path.join(rootDir,"messages/en-US.json"));
 expect(runCheck({rootDir,gate:"broken"}).outcome).toBe("INCONCLUSIVE");
});
it("prints runnable selections for uncovered JSON and nested gettext trees",()=>{
 const {rootDir,write}=app();
 write("Server/I18N/en.json",{x:"Name"});
 write("cookbook/locale/tr/id/LC_MESSAGES/django.po",'msgid "Name"\nmsgstr "Nama"\n');
 const r=runCheck({rootDir,gate:"broken"});
 expect(r.outcome).toBe("INCONCLUSIVE");
 expect(r.inconclusiveReasons.join("\n")).toContain("wraith init --framework react --locales-dir Server/I18N");
 expect(r.inconclusiveReasons.join("\n")).toContain("wraith init --framework django --locales-dir cookbook/locale/tr");
});
it("distinguishes unfinished plural families and unrelated _other keys from partial plurals",()=>{
 const {rootDir,write}=app();
 write("package.json",{dependencies:{react:"18","react-i18next":"15"}});
 write("messages/en.json",{reason_other:"Other reason",files_one:"One file",files_other:"{{count}} files"});
 write("messages/de.json",{reason_other:"Sonstiger Grund"});
 expect(runCheck({rootDir,gate:"broken"})).toMatchObject({outcome:"PASS",unfinishedCount:2});
 write("messages/de.json",{reason_other:"Sonstiger Grund",files_other:"{{count}} Dateien"});
 expect(runCheck({rootDir,gate:"broken"})).toMatchObject({outcome:"FAIL",countsByCode:{missing_plural_category:1}});
});
import { validateTranslationString } from "../src/index.js";
it("matches a zero branch against its actual source branch, retaining named arguments",()=>{
 const validate=(zero:string)=>validateTranslationString("%{count} files","%{count} Dateien","de",["percent-brace"],{
   pluralModel:"rails",sourcePlurals:{zero:"None for %{user}",one:"One",other:"%{count} files"},
   targetPlurals:{zero,one:"Eine",other:"%{count} Dateien"}
 });
 expect(validate("Keine für %{user}")).toEqual([]);
 expect(validate("Keine").some(p=>p.code==="placeholder_mismatch")).toBe(true);
});
it("checks numeric React Trans tags as markup rather than ICU arguments",()=>{
 const source="Please <3>sign in</3>.<br />Continue";
 const validate=(value:string)=>validateTranslationString(source,value,"de",["double-mustache","icu"],{pluralModel:"i18next"});
 expect(validate("Bitte <3>anmelden</3>.<br />Weiter")).toEqual([]);
 expect(validate("Bitte <4>anmelden</4>.<br />Weiter").some(p=>p.code==="inline_tag_mismatch")).toBe(true);
});
it("does not fall back to English rules for underscore locale IDs",()=>{
 expect(validateTranslationString("files","檔案","zh_TW",["percent-brace"],{
  sourcePlurals:{one:"file",other:"files"},targetPlurals:{other:"檔案"},pluralModel:"rails"
 })).toEqual([]);
});
it("accepts exact integer selectors only when all everyday values of the category are handled",()=>{
 const check=(locale:string)=>validateTranslationString("{n, plural, one{one} other{#}}","{n, plural, =1{eins} other{#}}",locale,["icu"]);
 expect(check("de")).toEqual([]);
 expect(check("ru").some(p=>p.details?.missing instanceof Array && p.details.missing.includes("one"))).toBe(true);
});
it("resolves Transloco message references before comparing runtime parameters",()=>{
 const {rootDir,write}=app();
 write("package.json",{dependencies:{"@angular/core":"19","@jsverse/transloco":"7"}});
 write("messages/en.json",{common:{title:"Hello {{name}}"},hello:"{{common.title}}"});
 write("messages/de.json",{common:{title:"Hallo {{name}}"},hello:"Hallo {{name}}"});
 fs.renameSync(path.join(rootDir,"messages"),path.join(rootDir,"locales"));
 const check=()=>runCheck({rootDir,gate:"broken",scope:"translations"});
 expect(check().outcome).toBe("PASS");
 write("locales/de.json",{common:{title:"Hallo {{name}}"},hello:"Hallo"});
 expect(check().outcome).toBe("FAIL");
});
it("compares an unchanged Transloco link with the fallback when its local definition is unfinished",()=>{
 const {rootDir,write}=app();
 write("package.json",{dependencies:{"@angular/core":"19","@jsverse/transloco":"7"}});
 write("messages/en.json",{common:{title:"Hello {{name}}"},hello:"{{common.title}}"});
 write("messages/de.json",{hello:"{{common.title}}"});
 fs.renameSync(path.join(rootDir,"messages"),path.join(rootDir,"locales"));
 expect(runCheck({rootDir,gate:"broken",scope:"translations"})).toMatchObject({outcome:"PASS",unfinishedCount:1});
});
it("does not prescribe package manifests as English catalog roots",()=>{
 const {rootDir,write}=app();
 write("widgets/i18n/ng-package.json",{"$schema":"ng-packagr"});
 const r=runCheck({rootDir,gate:"broken"});
 expect(r.inconclusiveReasons.join("\n")).not.toContain("--locales-dir widgets/i18n");
});
it("recognizes explicitly paired other and others keys as literal i18next keys",()=>{
 const {rootDir,write}=app();
 write("package.json",{dependencies:{react:"18","react-i18next":"15"}});
 for (const locale of ["en","de"]) write("messages/"+locale+".json",{
   by_author_and_other:"{{count}} other",by_author_and_others:"{{count}} others"
 });
 expect(runCheck({rootDir,gate:"broken"}).outcome).toBe("PASS");
});
it("uses proven formatted count aliases only within the matching Vue call pattern",()=>{
 const {rootDir,write}=app();
 write("package.json",{dependencies:{vue:"3","vue-i18n":"11"}});
 fs.renameSync(path.join(rootDir,"messages"),path.join(rootDir,"locales"));
 write("locales/en.json",{duration:{day:"{n} days"},cost:"{n} euros"});
 write("locales/de.json",{duration:{day:"{v} Tage"},cost:"{v} Euro"});
 write("src/Time.ts",'const {t,n:fmt}=useI18n(); function label(n:number,key:string){return t(`duration.${key}`,n,{named:{v:fmt(n,"small")}})}');
 const errors=()=>runCheck({rootDir,gate:"broken",severity:"error"}).issues.items.map(i=>i.key);
 expect(errors()).toEqual(["cost"]);
 write("src/Time.ts",'const {t,n:fmt}=useI18n(); function label(n:number,key:string){return t(`duration.${key}`,n,{named:{v:fmt(42)}})}');
 expect(errors()).toEqual(["cost","duration.day"]);
});
it("warns by default and fails strict rules for Ukrainian one without a number for 21, 31 and beyond",()=>{
 const {rootDir,write}=app();
 write("messages/en.json",{days:"{n, plural, one {one day} other {# days}}"});
 write("messages/uk.json",{days:"{n, plural, one {день} few {# дні} many {# днів} other {# дня}}"});
 expect(runCheck({rootDir,gate:"broken",locale:"uk"})).toMatchObject({outcome:"PASS",errorCount:0,countsByCode:{placeholder_mismatch:1}});
 expect(runCheck({rootDir,gate:"broken",strictRules:true,locale:"uk"}).outcome).toBe("FAIL");
});
it("advises on noisy ICU type conversions and supports strict rules without requiring completion",()=>{
 const {rootDir,write}=app();
 write("src/Home.tsx","export default () => null");
 write("messages/en.json",{cost:"{price, number}",todo:"Soon"});
 write("messages/de.json",{cost:"{price}"});
 expect(runCheck({rootDir,gate:"broken"})).toMatchObject({outcome:"PASS",errorCount:0,warningCount:2});
 expect(runCheck({rootDir,gate:"broken",strictRules:true})).toMatchObject({outcome:"FAIL",errorCount:1});
});
it("uses the i18next family count for repeating one and target-only few forms",()=>{
 const {rootDir,write}=app();
 write("package.json",{dependencies:{react:"18","react-i18next":"15"}});
 write("messages/en.json",{files_one:"One file",files_other:"{{count}} files"});
 write("messages/uk.json",{files_one:"файл",files_few:"файли",files_many:"{{count}} файлів",files_other:"{{count}} файлу"});
 expect(runCheck({rootDir,gate:"broken",locale:"uk"})).toMatchObject({outcome:"PASS",errorCount:0,countsByCode:{placeholder_mismatch:2}});
 const report=runCheck({rootDir,gate:"broken",strictRules:true,locale:"uk",severity:"error"});
 expect(report.outcome).toBe("FAIL");
 expect(report.issues.items.map(i=>i.key).sort()).toEqual(["files_few","files_one"]);
});
it("warns on omitted plural counts but blocks lost names and braces",()=>{
 const {rootDir,write}=app();
 write("package.json",{dependencies:{react:"18","react-i18next":"15"}});
 write("messages/en.json",{files_one:"{{count}} file",files_other:"{{count}} files",nested:"$t(label)",person:"Hello {{name}}",hint:"{{limit}}"});
 write("messages/de.json",{files_one:"Datei",files_other:"Dateien",nested:"$t(other)",person:"Hallo",hint:"{{limit}}}"});
 const errors=(strictRules:boolean)=>runCheck({rootDir,gate:"broken",strictRules,severity:"error"}).issues.items.map(i=>i.key).sort();
 expect(errors(false)).toEqual(["hint","person"]);
 expect(runCheck({rootDir}).issues.items).toContainEqual(expect.objectContaining({key:"files_other",severity:"warning",code:"placeholder_mismatch"}));
 expect(errors(true)).toEqual(["files_other","hint","nested","person",undefined]);
 expect(runCheck({ rootDir, strictRules:true }).issues.items).toContainEqual(
   expect.objectContaining({code:"hardcoded_string",severity:"error"}));
});
it("accepts implicit Forem one without hiding missing map categories",()=>{
 const {rootDir,write}=app();
 fs.rmSync(path.join(rootDir,"messages"),{recursive:true});
 fs.unlinkSync(path.join(rootDir,"package.json"));
 fs.unlinkSync(path.join(rootDir,"src/Home.tsx"));
 write("app/models/tag.rb","class Tag; end");
 write("Gemfile",'gem "rails"');
 write("config/locales/en.yml","en:\n  tags:\n    one: 1 tag\n    other: '%{count} tags'\n");
 write("config/locales/fr.yml","fr:\n  tags:\n    one: 1 étiquette\n    other: '%{count} étiquettes'\n");
 expect(runCheck({rootDir,gate:"broken"})).toMatchObject({outcome:"PASS",errorCount:0});
 expect(runCheck({rootDir,gate:"broken"}).countsByCode.placeholder_mismatch).toBeUndefined();
 expect(runCheck({rootDir,gate:"broken",strictRules:true}).outcome).toBe("FAIL");
 write("config/locales/fr.yml","fr:\n  tags:\n    other: '%{count} étiquettes'\n");
 expect(runCheck({rootDir,gate:"broken"})).toMatchObject({outcome:"FAIL",countsByCode:{missing_plural_category:1}});
});

it("permits implicit French one and warns on repeating one without excusing missing names", () => {
 const {rootDir,write}=app();
 write("package.json",{dependencies:{react:"18","react-i18next":"15"}});
 write("messages/en.json",{files_one:"{{count}} file by {{name}}",files_other:"{{count}} files by {{name}}"});
 const target={files_one:"Fichier de {{name}}",files_other:"{{count}} fichiers de {{name}}"};
 write("messages/fr.json",target);
 const check=(locale:string,strictRules=false)=>runCheck({rootDir,gate:"broken",locale,strictRules});
 expect(check("fr").countsByCode.placeholder_mismatch).toBeUndefined();
 expect(check("fr",true).outcome).toBe("FAIL");
 write("messages/fr.json",{...target,files_one:"Fichier"});
 expect(check("fr").outcome).toBe("FAIL");
 for(const locale of ["ru","uk","be","hr","sr","bs","sh","lt","lv","prg","uk-UA"]){
   write("messages/"+locale+".json",target);
   for (const strict of [false,true]) {
     expect(check(Intl.getCanonicalLocales(locale)[0],strict).issues.items,locale).toContainEqual(
       expect.objectContaining({key:"files_one",code:"placeholder_mismatch",severity:strict ? "error" : "warning"}));
   }
 }
});

it("accepts an implicit French one on apply but still refuses lost names and Ukrainian one", () => {
 const {rootDir,write}=app();
 write("package.json",{dependencies:{react:"18","react-i18next":"15"}});
 write("messages/en.json",{files_one:"{{count}} file by {{name}}",files_other:"{{count}} files by {{name}}"});
 write("messages/fr.json",{files_one:"{{count}} fichier de {{name}}"});
 write("messages/uk.json",{files_one:"{{count}} файл {{name}}"});
 const apply=(targetLocale:string,value:string)=>applyTranslations({rootDir,targetLocale,translations:[{key:"files_one",value}]});
 const uk=fs.readFileSync(path.join(rootDir,"messages/uk.json"));
 expect(apply("uk","Файл {{name}}").ok).toBe(false);
 expect(fs.readFileSync(path.join(rootDir,"messages/uk.json"))).toEqual(uk);
 expect(apply("fr","Fichier").ok).toBe(false);
 expect(apply("fr","Fichier de {{name}}").ok).toBe(true);
});

it("keeps the Polygo warning in strict mode even for a CLDR singleton few", () => {
 const {rootDir,write}=app();
 write("package.json",{dependencies:{react:"18","react-i18next":"15"}});
 write("messages/en.json",{days_other:"{{count}} days",days_one:"One day"});
 write("messages/cy.json",{days_zero:"Dim",days_one:"Un",days_two:"Dau",days_few:"Tri",days_many:"{{count}} diwrnod",days_other:"{{count}} diwrnod"});
 for (const strictRules of [false,true]) {
   const r = runCheck({rootDir,locale:"cy",strictRules});
   expect(r.issues.items).toContainEqual(expect.objectContaining({key:"days_few",code:"placeholder_mismatch",severity:strictRules?"error":"warning"}));
 }
});
