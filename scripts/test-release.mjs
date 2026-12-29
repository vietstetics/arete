import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stampRelease } from '../release.mjs';

const root = await mkdtemp(join(tmpdir(),'arete-release-'));
const put = (file,text)=>writeFile(join(root,file),text);
const get = file=>readFile(join(root,file),'utf8');
try {
  for(const file of ['index.html','settings.html','sw.js'])await put(file,await readFile(file));
  for(const folder of ['features/velocity/__tests__','docs','VBT speeds'])
    await mkdir(join(root,folder),{recursive:true});
  await put('features/velocity/camera.js','first');
  const first = await stampRelease(root);
  const worker = await get('sw.js');
  for (const file of ['index.html','settings.html'])assert.ok((await get(file)).includes(`data-release="${first}"`));
  assert.equal(await stampRelease(root),first);
  await put('docs/plan.md','notes');
  await put('features/velocity/__tests__/test.js','test');
  await put('VBT speeds/records.xlsx','fixture');
  assert.equal(await stampRelease(root),first);
  assert.equal(await get('sw.js'),worker);
  await put('features/velocity/camera.js','second');
  const next=await stampRelease(root);
  assert.notEqual(next,first);
  assert.deepEqual(next.split(',').filter(item=>!first.includes(item)).map(item=>item.split('.')[0]),['velocity']);
  assert.notEqual(await get('sw.js'),worker);
  await rm(join(root,'sw.js'));
  assert.ok(await stampRelease(root),'native copies omit the service worker');
  console.log('Release stamp, repeat builds, ignored files, changed area and native copy passed.');
} finally {
  await rm(root,{recursive:true,force:true});
}
console.log('Checked app inputs without modifying source files:',await stampRelease('.',{dryRun:true}));
