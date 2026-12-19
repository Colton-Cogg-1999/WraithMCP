import {it, expect} from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { XcstringsFormatAdapter, RailsYamlFormatAdapter } from "../src/index.js";
it.each([
 [new XcstringsFormatAdapter(), '{"strings" : { "a" : {"localizations":{"de":{"stringUnit":{"state":"needs_review","value":"Alt"}}}}}}'],
 [new RailsYamlFormatAdapter(), '# Rights\n\n\n\nde:\n  a: Alt # Note\n']
] as const)("preserves bytes outside an existing value in %s",(format,raw)=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"bytes-"));
 try {
 const file=path.join(dir,"test"+format.extensions[0]);
 fs.writeFileSync(file,raw);
 const result=format.applyUpdates(file,"de",[{key:"a",value:"Neu"}],{write:false});
 expect(result).toBe(raw.replace("Alt","Neu"));
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
