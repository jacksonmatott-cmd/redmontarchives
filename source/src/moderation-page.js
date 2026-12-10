import {currentUser} from './security.js';
import {ensureDatabase} from './schema.js';
import {privateResponse,codeNotFound} from './code-pages.js';
import {VERSION} from './version.js';
import {unbase64} from './code-crypto.js';
const app=typeof __MOD_APP__==='string'?__MOD_APP__:'';
const css=typeof __MOD_STYLES__==='string'?__MOD_STYLES__:'';
export const isModerationPage=path=>['/moderation','/moderation/app.js','/moderation/styles.css'].includes(path);
export async function moderationPage(request,env,path){
 if(!['GET','HEAD'].includes(request.method))return privateResponse('Method not allowed.','text/plain',405,{Allow:'GET, HEAD'});
 if(!env.DB)return privateResponse('The staff database is temporarily unavailable.','text/plain',503);
 try{await ensureDatabase(env.DB);}catch{return privateResponse('Staff Operations is temporarily unavailable. Please try again.','text/plain',503);}
 if(!await currentUser(request,env.DB))return path==='/moderation'?privateResponse('', 'text/plain',302,{Location:'/login?next=%2Fmoderation'}):codeNotFound();
 if(path.endsWith('/app.js')&&app)return privateResponse(new Blob([unbase64(app)]).stream().pipeThrough(new DecompressionStream('gzip')),'text/javascript');
 if(path.endsWith('/styles.css'))return privateResponse(css,'text/css');
 if(path!=='/moderation')return codeNotFound();
 return privateResponse(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="robots" content="noindex,nofollow"><title>Staff Operations | Redmont Archives</title><link rel="icon" href="/favicon.svg">
 <link rel="stylesheet" href="/moderation/styles.css?v=${VERSION}"><script type="module" src="/moderation/app.js?v=${VERSION}"></script></head>
 <body><a class="skip" href="#workspace">Skip to workspace</a><div id="mod-root"><p class="loading">Opening Staff Operations…</p></div>
 <dialog id="mod-dialog" aria-labelledby="dialog-title"><header><h2 id="dialog-title"></h2><button type="button" id="dialog-close" aria-label="Close dialog">Close</button></header>
 <div id="dialog-body"></div><p id="dialog-message" role="alert"></p></dialog><div id="toast" role="status" aria-live="polite"></div></body></html>`,'text/html');
}
