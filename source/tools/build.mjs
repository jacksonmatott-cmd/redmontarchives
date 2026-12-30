import {build} from 'esbuild';
import {gzipSync} from 'node:zlib';
import {cp,rm,mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import './generate-schema.mjs';
import {VERSION} from '../src/version.js';
import {zipSync} from 'fflate';

await rm('dist',{recursive:true,force:true});await mkdir('dist',{recursive:true});
await cp('public','dist',{recursive:true});
const hostFiles={};
for(const name of (await readdir('qwen-host')).sort()){
 if(/\.(?:py|cmd|txt|md)$/.test(name))hostFiles[name]=new Uint8Array(await readFile('qwen-host/'+name));
}
await writeFile('dist/redmont-qwen-host.zip',zipSync(hostFiles,{level:9,mtime:new Date('2026-12-30T00:00:00Z')}));
await writeFile('dist/DEPLOY-CLOUDFLARE.cmd',(await readFile('DEPLOY-CLOUDFLARE.cmd','utf8')).replace(/\r?\n/g,'\r\n'));
await cp('UPLOAD-README.txt','dist/UPLOAD-README.txt');
await writeFile('dist/index.html',(await readFile('public/index.html','utf8')).replaceAll('__VERSION__',VERSION));
await writeFile('dist/hub.html',(await readFile('public/hub.html','utf8')).replaceAll('__VERSION__',VERSION));
const features=JSON.parse(await readFile('FEATURES-200.json','utf8'));
if(features.length!==200||features.some((p,i)=>p.id!==i+1||p.status!=='implemented'))throw new Error('The 200-feature release registry is incomplete.');
await writeFile('dist/features-200.json',JSON.stringify(features));
const priorities=JSON.parse(await readFile('PRIORITIES-100.json','utf8'));
if(priorities.length!==100||priorities.some((p,i)=>p.id!==i+1||p.status!=='implemented'))throw new Error('The 100-priority release registry is incomplete.');
await writeFile('dist/priorities.json',JSON.stringify(priorities));
const privateBundles=await Promise.all(['src/code-client.js','src/code-runtime.js','src/admin-client.js','src/controls-client.js','src/moderation-client.js'].map(entry=>
 build({entryPoints:[entry],write:false,bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof'})
));
const privateAssets={
 __CODE_APP__:JSON.stringify(privateBundles[0].outputFiles[0].text),
 __CODE_RUNTIME__:JSON.stringify(gzipSync(privateBundles[1].outputFiles[0].contents,{level:9}).toString('base64')),
 __CODE_STYLES__:JSON.stringify(await readFile('src/code-ui.css','utf8')),
 __CODE_PORTAL_STYLES__:JSON.stringify(await readFile('src/code-portal.css','utf8')),
 __CODE_ADMIN_APP__:JSON.stringify(privateBundles[2].outputFiles[0].text),
 __CODE_ADMIN_STYLES__:JSON.stringify(await readFile('src/admin.css','utf8')),
 __CONTROL_APP__:JSON.stringify(gzipSync(privateBundles[3].outputFiles[0].contents,{level:9}).toString('base64')),
 __CONTROL_STYLES__:JSON.stringify(await readFile('src/controls.css','utf8')),
 __MOD_APP__:JSON.stringify(gzipSync(privateBundles[4].outputFiles[0].contents,{level:9}).toString('base64')),
 __MOD_STYLES__:JSON.stringify(await readFile('src/moderation.css','utf8'))
};
await build({entryPoints:['src/worker.js'],outfile:'dist/_worker.js',bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof',define:{'process.env.NODE_ENV':'"production"',...privateAssets}});
await build({entryPoints:['src/client.js'],outfile:'dist/app.js',bundle:true,format:'iife',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
await build({entryPoints:['src/hub-client.js'],outfile:'dist/hub.js',bundle:true,format:'iife',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
const setupScript=await build({entryPoints:['tools/workspace-secret-page.js'],write:false,bundle:true,
 format:'iife',platform:'browser',target:'es2022',minify:true});
const setupTemplate=await readFile('tools/workspace-secret-page.html','utf8');
await writeFile('tools/Redmont-Workspace-Secret.html',
 setupTemplate.replace('/* workspace setup script */',()=>setupScript.outputFiles[0].text));
await writeFile('dist/_routes.json',JSON.stringify({version:1,include:['/*'],exclude:[]},null,2)+'\n');
await writeFile('dist/robots.txt','User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /edit\nDisallow: /account\n');
console.log('Built dist: static assets and the complete Pages Worker.');

const {createHash}=await import('node:crypto');
const files=(await readdir('dist')).filter(n=>n!=='runtime-manifest.json');
const manifest={version:VERSION,files:[]};
for(const name of files)manifest.files.push({name,sha256:createHash('sha256').update(await readFile('dist/'+name)).digest('hex')});
await writeFile('dist/runtime-manifest.json',JSON.stringify(manifest,null,2)+'\n');
