import {expect,it} from "vitest";
import {validateTranslationString as validate} from "../src/index.js";

it("advises on implicit numbers only in fixed variants lacking a corresponding source count",()=>{
 const check=(two?:string)=>validate("%{count} files for %{name}","%{count} ملفات %{name}","ar",["percent-brace"],{
  sourcePlurals:{one:"%{count} file for %{name}",other:"%{count} files for %{name}",...(two?{two}:{})},
  targetPlurals:{zero:"لا ملفات %{name}",one:"ملف %{name}",two:"ملفان",few:"ملفات %{name}",many:"%{count} ملفات %{name}",other:"%{count} ملفات %{name}"}
 });
 expect(check().filter(p=>p.code==="implicit_plural_count").map(p=>p.details?.variant)).toEqual(["zero","two"]);
 expect(check().filter(p=>p.code==="placeholder_mismatch").map(p=>p.details?.missing)).toEqual([["count"],["name"],["count"]]);
 expect(check("%{count} %{name}").filter(p=>p.code==="implicit_plural_count")).toHaveLength(1);
});
it("keeps literal Catalan percentages distinct from Python printf",()=>{
 expect(validate("Tax at {rate} % tax","Impost al {rate} % d'impostos","ca",["python-printf","single-brace"])).toEqual([]);
 expect(validate("Value % d","Valor","ca",["python-printf"])).not.toEqual([]);
});
