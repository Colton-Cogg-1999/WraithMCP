import {expect,it} from "vitest";
import {validateTranslationString as validate} from "../src/index.js";

it("advises on implicit numbers in fixed variants even with a corresponding source count",()=>{
 const check=(two?:string)=>validate("%{count} files for %{name}","%{count} ملفات %{name}","ar",["percent-brace"],{
  sourcePlurals:{one:"%{count} file for %{name}",other:"%{count} files for %{name}",...(two?{two}:{})},
  targetPlurals:{zero:"لا ملفات %{name}",one:"ملف %{name}",two:"ملفان",few:"ملفات %{name}",many:"%{count} ملفات %{name}",other:"%{count} ملفات %{name}"}
 });
 expect(check().filter(p=>p.code==="implicit_plural_count").map(p=>p.details?.variant)).toEqual(["zero","one","two"]);
 expect(check().filter(p=>p.code==="placeholder_mismatch").map(p=>p.details?.missing)).toEqual([["name"],["count"]]);
 expect(check("%{count} %{name}").filter(p=>p.code==="implicit_plural_count")).toHaveLength(3);
});
it("keeps literal Catalan percentages distinct from Python printf",()=>{
 expect(validate("Tax at {rate} % tax","Impost al {rate} % d'impostos","ca",["python-printf","single-brace"])).toEqual([]);
 expect(validate("Value % d","Valor","ca",["python-printf"])).not.toEqual([]);
});
it("accepts single-category ICU cardinal text retaining the count but protects selectors and missing arguments",()=>{
 const src="{count, plural, one{# day} other{# days}}";
 const check=(target:string,locale:string)=>validate(src,target,locale,["icu"]);
 expect(check("{count}天","zh")).toEqual([]);
 expect(check("天","zh").some(p=>p.code==="placeholder_mismatch")).toBe(true);
 expect(check("{count} dni","pl").some(p=>p.code==="missing_plural_category")).toBe(true);
 expect(validate("{count, plural, =0{Stopped} other{# days}}","{count}天","zh",["icu"])).not.toEqual([]);
});
it("checks a complete Arabic pipe expansion while distinguishing a stray pipe",()=>{
 const check=(t:string)=>validate("{n}min",t,"ar",["single-brace"],{pluralModel:"vue"});
 expect(check("الآن|دقيقة|دقيقتان|{n} دقائق|{n} دقيقة|{n} دقيقة").map(p=>p.code)).toEqual(Array(3).fill("implicit_plural_count"));
 expect(check("الآن|دقيقة|دقيقتان|{v} دقائق|{v} دقيقة|{v} دقيقة")).toContainEqual(expect.objectContaining({code:"placeholder_mismatch"}));
 expect(check("{n} min | oops")).not.toEqual([]);
});
it("recognizes unchanged non-ICU event fields with spaces under i18next",()=>{
 const check=(target:string)=>validate("{Event name} by {Host}",target,"de",["double-mustache","icu"],{pluralModel:"i18next"});
 expect(check("{Event name} von {Host}")).toEqual([]);
 expect(check("{Event name} von {Person}")).not.toEqual([]);
 expect(check("{Event name} von {Host")).not.toEqual([]);
});
it("handles literal multiword fields when a monorepo reports mixed React syntaxes",()=>{
 expect(validate("{Event title} by {Host}","{Event title} von {Host}","de",["icu","double-mustache"],{pluralModel:"icu"})).toEqual([]);
});
it("compares Vue count placeholders per complete target branch for positional and named expansions",()=>{
 const check=(src:string,tgt:string,locale:string)=>validate(src,tgt,locale,["single-brace"],{pluralModel:"vue"}).filter(p=>p.code!=="implicit_plural_count");
 expect(check("{n}y","0 anys|1 any|{n} anys","ca")).toEqual([]);
 expect(check("{0} followers","لا أحد|{0}|{0}|{0}|{0}|{0}","ar")).toEqual([]);
 expect(check("{n}y","0 anys|1 any|anys","ca")).not.toEqual([]);
 expect(check("{n}y","0 anys|1 any|{n} {n} anys","ca")).not.toEqual([]);
});

it("uses CLDR singleton sets, including fractions, regional rules and repeating one",()=>{
 for(const [locale,variant,fixed] of [
   ["ar","zero",true],["ar","two",true],["en","one",true],["uk","one",false],
   ["ru","one",false],["sl","two",false],["fr","one",false],["cy","few",true],
   ["pt-BR","one",false],["pt-PT","one",true],["he","one",false],
 ] as const){
  const problems=validate("%{count} files","%{count} files",locale,["percent-brace"],{
   sourcePlurals:{one:"one file",other:"%{count} files"},
   targetPlurals:{[variant]:"file",other:"%{count} files"}
  });
  expect(problems.some(p=>p.code==="placeholder_mismatch" && p.details?.variant===variant),locale).toBe(!fixed);
 }
});
it("requires the count in Ukrainian ICU one even when English spells it out",()=>{
 const src="{n, plural, one {one day} other {# days}}";
 expect(validate(src,"{n, plural, one {день} few {# дні} many {# днів} other {# дня}}","uk",["icu"])).toContainEqual(expect.objectContaining({code:"placeholder_mismatch"}));
});

it("rejects unbalanced and swapped JSON interpolation delimiters without breaking nested ICU",()=>{
 const problems=(a:string,b:string)=>validate(a,b,"de",["icu","double-mustache"],{pluralModel:"i18next"});
 for(const b of ["{{name}","{ {name}}","{name}}","{name}","{{name}}}","{{{name}}}"]){
  expect(problems("{{name}}",b),b).toContainEqual(expect.objectContaining({code:"placeholder_mismatch"}));
 }
 expect(problems("{name}","{{name}}")).toContainEqual(expect.objectContaining({code:"placeholder_mismatch"}));
 expect(problems("Hi {{ name }}","Hallo {{name}}")).toEqual([]);
 const plural="{n, plural, one {{name} has one} other {{name} has #}}";
 expect(validate(plural,plural,"en",["icu"])).toEqual([]);
});
it("keeps omissions in inactive plural forms advisory and blocks repeating forms",()=>{
 const problems=validate("%{count} files","%{count} Dateien","de",["percent-brace"],{
   sourcePlurals:{other:"%{count} files"},targetPlurals:{one:"Datei",zero:"Keine",other:"Dateien"}
 });
 expect(problems.find(p=>p.details?.variant==="zero")?.advisory).toBe(true);
 expect(problems.find(p=>p.details?.variant==="other")?.advisory).not.toBe(true);
});
