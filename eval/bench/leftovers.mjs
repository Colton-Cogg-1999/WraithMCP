// Requires a built Wraith checkout, Playwright and Chromium. No network beyond loopback.
import {createServer} from 'node:http';
import {mkdtempSync, writeFileSync, existsSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {findLeftovers, encodeZeroWidthKeyId} from '../../dist/index.js';

const rootDir = mkdtempSync(path.join(tmpdir(),'wraith-render-'));
const marked = '[' + encodeZeroWidthKeyId('title') + 'Ħëļļø]';
const html = `<!DOCTYPE html><meta charset="utf-8"><h1>${marked}</h1>
<a hidden>Hidden item</a><input placeholder="Name here">
<div style="height:2200px"></div><button hidden>Renew membership</button>
<script>addEventListener('scroll',()=>{if(scrollY>1200) document.querySelector('button').hidden=false})</script>`;
writeFileSync(path.join(rootDir,'index.html'),html);
const app = createServer((req,res)=>{
  const url = new URL(req.url,'http://localhost');
  res.writeHead(url.pathname==='/broken'?500:200,{'Content-Type':'text/html;charset=utf-8'});
  res.end(url.searchParams.get('lang')==='en-x-pseudo' ? html : '<p>Loading failed</p>');
});
try {
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+app.address().port;
  const result=await findLeftovers({rootDir,url,routes:['/','/broken'],localeParam:'lang'});
  assert.equal(result.outcome,'INCONCLUSIVE');
  assert.match(result.pages[1].error,/500/);
  assert.ok(existsSync(path.join(rootDir,result.pages[0].screenshot)));
  assert.deepEqual(result.pages[0].findings.map(f=>f.text),['Name here','Renew membership']);
  assert.equal(result.pages[0].findings[1].file,'index.html');
  console.log('PASS: scroll, hidden text, placeholder, screenshot, source hint and HTTP error');
} finally { app.close(); rmSync(rootDir,{recursive:true,force:true}); }
