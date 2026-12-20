// Run after npm run build. Only paths, counts and pins are reported.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {ensureBootstrapped, scanProject} from '../../dist/index.js';
ensureBootstrapped();
const {projects} = JSON.parse(fs.readFileSync('eval/bench/sources.json', 'utf8'));
for (const {repo, commit, benchmarks} of projects) {
  if (!benchmarks.includes('discovery')) continue;
  execFileSync('python3', ['scripts/benchmark-sources.py', '--repo', repo], {stdio:'inherit'});
  const rootDir = path.resolve('eval/cache/frameworks', repo, commit);
  const r = scanProject({rootDir, saveUsage:false, limit:1});
  console.log(repo, commit, r.framework, r.filesScanned, r.hardcodedStrings.total);
}
