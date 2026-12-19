// Pass the built entry point and unmodified Polygo checkout at f8726ab5184b49a01048a43a6337c56c442913b2.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const api=await import(pathToFileURL(path.resolve(process.argv[2])).href);
const dir=path.join(process.argv[3],'tests/corpus/json');
let total=0, missed=0;
for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.mutations.json'))){
 for(const m of JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'))){
  if(m.kind!=='braces')continue;
  total++;
  const result=api.validateTranslationString(m.source,m.translation,m.locale,['icu','double-mustache'],{pluralModel:'i18next'});
  if(!result.some(p=>p.code==='placeholder_mismatch'&&!p.advisory)){
   console.log(file,m.key);missed++;
  }
 }
}
console.log({total,missed});
assert.equal(total,178);
assert.equal(missed,0);
