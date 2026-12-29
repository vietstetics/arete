// Vercel serves the static root and excludes scripts/. Capacitor stamps its
// generated www copy. Only shipped app files participate in release detection.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const sections = {
  velocity: /^(features\/(velocity|predict|validation|isometric)\/|models\/|curl-lab|velocity|vbt-|machine-cam|camera-setup|calibrate|isometric|validation-)/,
  train: /^(features\/(training|machines|muscles|exercises|form)\/|workouts|exercises|programs|js\/workout|css\/train|api\/parse-workout)/,
  nutrition: /^(features\/nutrition\/|nutrition|api\/analyze-food)/,
  health: /^(features\/(health|steps)\/|recovery|steps|connected-health|connections|js\/wearables|api\/)/,
  progress: /^(features\/reports\/|analytics|consistency|reports|habits|goals)/,
};
const releaseTag = /data-release="[^"]*"/;
const cacheTag = /const VERSION = 'arete-v[\w-]+';/;

export async function stampRelease(root, { dryRun = false } = {}) {
  const groups = new Map(), pages = new Map();
  async function collect(folder) {
    const entries = await readdir(join(root,folder), {withFileTypes:true});
    for (const entry of entries.sort((a,b)=>a.name<b.name ? -1 : a.name>b.name ? 1 : 0)) {
      const name = folder + entry.name;
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__' && (folder || ['js','css','features','api','models'].includes(name))) await collect(name+'/');
        continue;
      }
      if (!entry.isFile() || (!folder && !/\.(html|webmanifest|png|svg|jpe?g|ico|css)$|^sw\.js$/.test(name))) continue;
      let data = await readFile(join(root,name));
      // Normalize previous stamps so repeating a build cannot trigger a notice.
      if (['index.html','settings.html','sw.js'].includes(name)) {
        data = data.toString().replace(releaseTag,'data-release="local.137"').replace(cacheTag,"const VERSION = 'arete-v137';");
        pages.set(name,data);
      }
      const group = Object.keys(sections).find(key=>sections[key].test(name)) || 'app';
      if (!groups.has(group)) groups.set(group,createHash('sha256'));
      groups.get(group).update(name).update('\0').update(createHash('sha256').update(data).digest());
    }
  }
  await collect('');
  for (const name of ['index.html','settings.html']) {
    if (!pages.has(name)) throw new Error('Missing release page '+name);
  }
  const version = [...groups].map(([key,hash])=>key+'.'+hash.digest('hex').slice(0,16)).sort().join(',');
  const id = createHash('sha256').update(version).digest('hex').slice(0,16);
  for (const [name,page] of pages) {
    const output = name==='sw.js' ? page.replace(cacheTag,`const VERSION = 'arete-v137-${id}';`)
      : page.replace(releaseTag,`data-release="${version}"`);
    if (page===output) throw new Error('Missing release marker in '+name);
    if (!dryRun) await writeFile(join(root,name),output);
  }
  return version;
}

if (process.argv[2]==='--deploy') await stampRelease('.');
