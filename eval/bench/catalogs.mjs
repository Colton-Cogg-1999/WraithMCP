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
  return dir;
}
function run(rootDir,c,id,r) {
  const check = () => api.runCheck({rootDir,scope:'translations'});
  const result=check();
  Object.assign(r,{root:result.outcome,keys:result.totalSourceKeys,errors:result.errorCount});
  if(c.unsupported) return assert.equal(result.outcome,'INCONCLUSIVE');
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
}
for(const [index,c] of cases.entries()){
  const id=index+1;
  if(process.argv.length>2 && !process.argv.slice(2).includes(String(id))) continue;
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wraith-pinned-'));
  const r={repo:c.repo};
  try{
    const dir=checkout(c,id);
    const root=path.join(temp,'app');
    fs.cpSync(dir,root,{recursive:true,verbatimSymlinks:true,filter:f=>!['.git','.wraith'].includes(path.basename(f))});
    run(root,c,id,r);
    r.ok=true;
  }catch(e){r.ok=false;r.reason=e.message.slice(0,400);process.exitCode=1}
  finally{fs.rmSync(temp,{recursive:true,force:true})}
  console.log(JSON.stringify(r));
}
