import { createHash } from 'node:crypto';
// Network is only used to fetch pinned Git objects. Never run code from the examples.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const cases = JSON.parse(fs.readFileSync(new URL('./catalogs.json', import.meta.url)));
const api = await import(process.env.WRAITH_BUILD ? pathToFileURL(path.resolve(process.env.WRAITH_BUILD)).href : '../../dist/index.js');
api.ensureBootstrapped();
function checkout(c, id) {
  const dir = process.env.WRAITH_CHECKOUTS ? path.resolve(process.env.WRAITH_CHECKOUTS, String(id))
    : fileURLToPath(new URL('../cache/frameworks/' + c.repo + '/' + c.commit, import.meta.url));
  const git = (...args) => execFileSync('git', ['-C',dir,...args], {encoding:'utf8',maxBuffer:16e6}).trim();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir,{recursive:true});
    git('init','-q');
    git('fetch','--depth=1','https://github.com/'+c.repo+'.git',c.commit);
    git('checkout','-q','--detach',c.commit);
  }
  assert.equal(git('rev-parse','HEAD'),c.commit);
  assert.equal(git('status','--porcelain'),'');
  return {dir,tracked:git('ls-tree','-r','--name-only','-z','HEAD').split('\0')};
}
function run(rootDir,c,id,r,tracked) {
  const check = () => api.runCheck({rootDir,scope:'translations'});
  const result=check();
  const {detection: initial}=api.detectProjectAdapter(rootDir);
  const skipped=result.coverage.skippedFiles.map(s=>s.file);
  Object.assign(r,{root:result.outcome,keys:result.totalSourceKeys,errors:result.errorCount,
    skipped:skipped.length,systems:initial.systems});
  // Confirm each real price bug independently. An unrelated FAIL cannot satisfy this.
  if (c.repo === 'linkwarden/linkwarden') {
    r.confirmedPriceBugs = [];
    for (const [locale, typo] of [['es','annualPrice'], ['uk','monthly Price']]) {
      const key = 'total_monthly_desc';
      const file = 'apps/web/public/locales/' + locale + '/common.json';
      assert.ok(JSON.parse(fs.readFileSync(path.join(rootDir, file), 'utf8'))[key].includes('{{'+typo+'}}'));
      const report = api.runCheck({rootDir, scope:'translations', gate:'broken', locale, code:'placeholder_mismatch'});
      assert.equal(report.outcome, 'FAIL');
      assert.ok(report.issues.items.some(issue => issue.locale === locale && issue.key === key &&
        issue.severity === 'error' && issue.details?.missing?.includes('monthlyPrice')), file + ':91');
      r.confirmedPriceBugs.push(file + ':91');
    }
  }
  if(c.unsupported) return assert.equal(result.outcome,'INCONCLUSIVE');
  const expected=c.expected ?? 'packages/i18n/src/locales/de.i18n.json';
  let key=c.key || '500';
  const choice=initial.systems?.find(s=>expected.startsWith(s.path+'/'));
  const selected=choice ? {framework:choice.framework,localesPath:choice.path} : {};
  const targetLocale=c.target;
  const file=path.join(rootDir,expected);
  const before=fs.readFileSync(file,'utf8');
  const {adapter,detection}=api.detectProjectAdapter(rootDir,selected.framework,selected.localesPath);
  const candidates=new Set(Object.values(detection.localeFiles).flat().map(f=>path.relative(rootDir,f).split(path.sep).join('/')));
  const pattern=new RegExp('^(?:'+c.inventory+')$');
  r.loaded=[...candidates].filter(f=>pattern.test(f)).length;
  r.wanted=c.count;
  if (id===7 || id===17) {
    assert.equal(result.outcome,'INCONCLUSIVE');
    assert.ok(choice && initial.systems.length>=2);
  }
  if (id!==9 && id!==16) {
    assert.ok(adapter,'No adapter selected');
    api.initProject({rootDir,targetLocales:[targetLocale],writeAgentRule:false,...selected});
  }
  if(id===16) {
    api.initProject({rootDir,targetLocales:['de'],framework:'electron',localesPath:'public/locales',writeAgentRule:false});
    const value='Wraith Heroic trial';
    const edit=api.applyTranslations({rootDir,targetLocale:'de',translations:[{key:'gamepage.box.cancel',value}]});
    assert.deepEqual(edit.filesWritten,['public/locales/de/gamepage.json']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(rootDir,c.expected))).box.cancel,value);
  }
  if(id===9) {
    api.initProject({rootDir,targetLocales:['pl'],framework:'sveltekit',localesPath:'messages/source',writeAgentRule:false});
    const file=path.join(rootDir,'messages/source/pl/auth/login.json');
    const original=fs.readFileSync(file,'utf8');
    assert.ok(original.includes('{email}'));
    fs.writeFileSync(file,original.replace('{email}',''));
    const broken=check();
    assert.equal(broken.outcome,'FAIL','nested placeholder loss returned '+broken.outcome);
    assert.ok(broken.countsByCode.placeholder_mismatch);
    fs.writeFileSync(file,original);
  }
  if (key.startsWith('sha256:')) {
    const entries=adapter.format.readFile(file,targetLocale).entries;
    const hits=[...entries.keys()].filter(k=>'sha256:'+createHash('sha256').update(k).digest('hex')===key);
    assert.equal(hits.length,1,'Expected one pinned catalog identifier');
    key=hits[0];
  }
  const prepared=api.prepareBatch({rootDir,targetLocale,keys:[key],includeTranslated:true,skipFuzzy:true});
  const item=prepared.items.find(i=>i.key===key);
  assert.ok(item?.currentTarget,'Missing readable target '+key);
  const original=fs.readFileSync(file,'utf8');
  const apply=value=>api.applyTranslations({rootDir,targetLocale,translations:[{key,value}]});
  const extra=({rails:'%{unexpected}',angular:'{{unexpected}}'})[detection.framework] ?? '{unexpected}';
  const bad=apply(item.currentTarget+' '+extra);
  assert.ok(!bad.ok && bad.errors.some(e=>e.code==='placeholder_mismatch'),'Unexpected placeholder accepted');
  assert.ok(fs.readFileSync(file,'utf8')===original,'Rejected update changed bytes');
  const value='WraithCatalogProbe'+id;
  const edit=apply(value);
  assert.ok(edit.ok,JSON.stringify(edit.errors).slice(0,300));
  assert.deepEqual(edit.filesWritten,[expected]);
  const after=fs.readFileSync(file,'utf8');
  const read=adapter.format.readFile(file,targetLocale);
  assert.ok([...read.entries.values()].some(e=>e.value===value),'Target missing from written file');
  r.edited=expected;
  r.byteExact=after.replace(value,item.currentTarget)===original;
  assert.ok(r.byteExact,'Unrelated bytes changed');
  assert.equal(prepared.sourceLocale,c.source);
  if(id===9) assert.equal(result.totalSourceKeys,448);
  if(id===16) assert.ok(initial.localeFiles.de?.some(f=>f.endsWith('gamepage.json')));
  // A discovered file or an explicit incomplete-coverage diagnostic is required
  // for every catalog in the pinned tree, including malformed directory layouts.
  const inventory=tracked.filter(f=>pattern.test(f));
  assert.equal(inventory.length,c.count);
  const missing=inventory.filter(f=>!candidates.has(f));
  r.unloaded=missing;
  if(missing.length) {
    assert.equal(result.outcome,'INCONCLUSIVE');
    for(const f of missing) assert.ok(skipped.includes(f),'Silent omission '+f);
  }
  assert.ok(before.length);
}
for(const [index,c] of cases.entries()){
  const id=index+1;
  if(process.argv.length>2 && !process.argv.slice(2).includes(String(id))) continue;
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wraith-pinned-'));
  const r={repo:c.repo};
  try{
    const {dir,tracked}=checkout(c,id);
    const root=path.join(temp,'app');
    fs.cpSync(dir,root,{recursive:true,verbatimSymlinks:true,filter:f=>!['.git','.wraith'].includes(path.basename(f))});
    run(root,c,id,r,tracked);
    r.ok=true;
  }catch(e){r.ok=false;r.reason=e.message.slice(0,400);process.exitCode=1}
  finally{fs.rmSync(temp,{recursive:true,force:true})}
  console.log(JSON.stringify(r));
}
