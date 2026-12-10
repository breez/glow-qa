import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// node scripts/phrase-scan.test.mjs: the scan passes clean files and stops on a phrase, whole, split or zipped.
const dir = mkdtempSync(path.join(os.tmpdir(), 'phrase-scan-'));
const phrase = 'cactus maple orbit lantern velvet harbor quiz ember tundra pilot saddle raven';
writeFileSync(path.join(dir, 'wallets.json'), JSON.stringify({ a: { phrase } }));
const scan = (sub, files) => {
  const root = path.join(dir, sub);
  mkdirSync(root);
  for (const [name, body] of Object.entries(files)) writeFileSync(path.join(root, name), body);
  return spawnSync('node', ['scripts/phrase-scan.mjs', path.join(dir, 'wallets.json'), root]).status;
};

assert.equal(scan('clean', { 'README.md': 'cactus maple orbit, then nothing else' }), 0, 'three words in a row are not a leak');
assert.equal(scan('whole', { 'a.txt': `restored with ${phrase}` }), 1);
assert.equal(scan('apart', { 'a.txt': `velvet ${'x'.repeat(400)} harbor quiz ember` }), 0, 'words far apart are not a row');
assert.equal(scan('split', { 'a.html': '<span>1.</span><span>Velvet</span><span>2.</span><span>harbor</span><span>quiz</span><span>ember</span>' }), 1);
mkdirSync(path.join(dir, 'zip'));
writeFileSync(path.join(dir, 'zip', 'inner.txt'), `"${phrase.split(' ').join('","')}"`);
execFileSync('zip', ['-qj', path.join(dir, 'zip', 'trace.zip'), path.join(dir, 'zip', 'inner.txt')]);
assert.equal(spawnSync('node', ['scripts/phrase-scan.mjs', path.join(dir, 'wallets.json'), path.join(dir, 'zip', 'trace.zip')]).status, 1, 'inside a zip');
console.log('phrase-scan: ok');
