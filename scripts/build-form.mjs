/* Rebuild from the pinned upstream clone in test-videos/ttf-source.
   npm install --prefix test-videos/ttf-tools three@0.188.0 esbuild@0.25.12 */
import fs from 'node:fs';
import {build} from '../test-videos/ttf-tools/node_modules/esbuild/lib/main.js';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
const upstream='test-videos/ttf-source';
const revision='bb23e63eb1ffb52d192842584e12abadb783ffe4';
if(execFileSync('git',['-C',upstream,'rev-parse','HEAD'],{encoding:'utf8'}).trim()!==revision) throw Error('Unexpected TalktoFit revision');
const out='features/form/';
fs.cpSync(upstream+'/data',out+'data',{recursive:true});
for(const file of ['LICENSE','PROVENANCE.md']) fs.copyFileSync(upstream+'/'+file,out+(file==='LICENSE'?'LICENSE.txt':file));
fs.copyFileSync('test-videos/ttf-tools/node_modules/three/LICENSE',out+'THREE-LICENSE.txt');
await build({entryPoints:[upstream+'/web/src/player/index.ts'],bundle:true,minify:true,format:'esm',
  nodePaths:[path.resolve('test-videos/ttf-tools/node_modules')],outfile:out+'player.js',
  banner:{js:'/* TalktoFit '+revision+' (MIT) and Three.js. See LICENSE.txt and THREE-LICENSE.txt. */'},
  plugins:[{name:'stable-view',setup(b){
    b.onLoad({filter:/player[\\/]index\.ts$/},a=>({loader:'ts',contents:fs.readFileSync(a.path,'utf8')
      .replace('this.controls.autoRotate = !still()', 'this.controls.autoRotate = false')
      .replace('void skin.then((t) => t.dispose())','void skin.then((t) => t.dispose(), () => {})')}));
  }}]});
