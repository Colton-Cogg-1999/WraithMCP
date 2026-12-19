// Published corpus f8726ab5184b49a01048a43a6337c56c442913b2. No Polygo code or model runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const api=await import(pathToFileURL(path.resolve(process.argv[2])).href);
api.ensureBootstrapped();
const root=path.resolve(process.argv[3],'tests/corpus');
const read=(...names)=>JSON.parse(fs.readFileSync(path.join(root,...names),'utf8'));
const mutations=[], positives=new Set(read('xcstrings','known_bugs.json')), apple=[], plurals=[];
for(const [format,syntax] of Object.entries({android:['android-printf','single-brace'],json:['icu','double-mustache'],xcstrings:['apple-printf','single-brace']})){
  for(const file of fs.readdirSync(path.join(root,format)).sort()){
    if(!file.endsWith('.mutations.json'))continue;
    for(const [index,m] of read(format,file).entries()){
      const problems=api.validateTranslationString(m.source,m.translation,m.locale,syntax,{pluralModel:format==='json'?'i18next':'icu'});
      mutations.push({file,index,key:m.key,locale:m.locale,format,kind:m.kind,flagged:problems.length>0,
        codes:problems.map(p=>p.code),placeholder:problems.some(p=>p.code==='placeholder_mismatch')});
    }
  }
}
for(const file of fs.readdirSync(path.join(root,'xcstrings')).sort().filter(f=>f.endsWith('.xcstrings'))){
  const doc=read('xcstrings',file),src=doc.sourceLanguage??'en';
  const rootDir=fs.mkdtempSync(path.join(os.tmpdir(),'wraith-corpus-'));
  const errors=new Set(), gaps=new Set();
  try {
    fs.copyFileSync(path.join(root,'xcstrings',file),path.join(rootDir,file));
    api.runCheck({rootDir,scope:'translations',gate:'broken',onIssue(i){
      if(i.severity!=='error')return;
      if(i.code==='placeholder_mismatch')errors.add(i.key+':'+i.locale);
      if(i.code==='missing_plural_category')gaps.add(i.key+':'+i.locale);
    }});
  } finally {fs.rmSync(rootDir,{recursive:true,force:true});}
  for(const [key,entry] of Object.entries(doc.strings)){
    if(entry.shouldTranslate===false)continue;
    const source=entry.localizations?.[src];
    for(const [locale,unit] of Object.entries(entry.localizations??{})){
      if(locale===src)continue;
      if(file==='icecubes.xcstrings'&&['be','pl','uk'].includes(locale)){
        for(const [name,part] of [['',unit],...Object.entries(unit.substitutions??{})]){
          const variants=part.variations?.plural;
          if(variants&&(!variants.many||!variants.few)){
            plurals.push({file,key,name,locale,forms:Object.keys(variants),flagged:gaps.has(key+':'+locale)});
          }
        }
      }
      if(source?.variations||!unit.stringUnit?.value)continue;
      const id=file+':'+key+':'+locale;
      const flagged=errors.has(key+':'+locale),expected=positives.has(id);
      const pair=api.validateTranslationString(source?.stringUnit?.value??key,unit.stringUnit.value,locale,['apple-printf','single-brace']).some(i=>i.code==='placeholder_mismatch');
      apple.push({file,id,expected,flagged,pair});
    }
  }
}
const seen=new Set(apple.map(a=>a.id));
const absent=[...positives].filter(id=>!seen.has(id));
const table=arr=>({n:arr.length,flagged:arr.filter(r=>r.flagged).length});
for(const field of ['kind','format'])for(const name of new Set(mutations.map(r=>r[field]))){
 const rows=mutations.filter(r=>r[field]===name);console.log(name,table(rows),rows.filter(r=>r.placeholder).length);
}
console.log('mutations',table(mutations),'placeholder code',mutations.filter(r=>r.placeholder).length);
for(const e of [true,false]){
 const rows=apple.filter(r=>r.expected===e);console.log('Apple expected',e,table(rows),'pair',rows.filter(r=>r.pair).length);
}
console.log('absent',absent.length,'plural',table(plurals),'substitutions',plurals.filter(r=>r.name).length);
fs.writeFileSync(process.argv[4], JSON.stringify({mutations,apple,plurals,absent}));
