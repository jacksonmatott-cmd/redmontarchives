import {api} from './api.js';
import {ensureDatabase} from './schema.js';
import {publicIndex} from './extended-api.js';
import {escapeHTML} from './content.js';
import {codeRoute,isCodeRoute} from './code-routes.js';
import {archiveCSP,archivePermissions} from './response-policy.js';
import {siteSettings} from './site-settings.js';
import {staffDeskPage, isStaffDeskPage} from './controls-pages.js';
import {isModerationPage,moderationPage} from './moderation-page.js';

const aliases={
 '/index.html':'/','/login.html':'/login','/register.html':'/register','/signup.html':'/register','/signup':'/register',
 '/account.html':'/account','/organizations.html':'/organizations','/create-organization.html':'/create-organization','/create-page.html':'/create-page'
};
const front=/^\/(?:$|research$|research-host$|library$|settings$|help$|status$|login$|register$|account$|reset-password$|forgot-password$|create-organization$|create-page$|edit$|search$|ai-privacy$|ai-history$|organizations(?:\/[^/]+(?:\/[^/]+)?)?$|records\/\d+$|archive\/[^/]+$)/;
export default {async fetch(request,env,ctx){
 const requestId=crypto.randomUUID(),url=new URL(request.url),path=url.pathname.replace(/\/$/,'')||'/';let response,decoded;
 try{decoded=decodeURIComponent(path);}catch{return new Response('Invalid URL encoding.',{status:400,headers:{'X-Request-ID':requestId}});}
 const staticPath=decoded.replace(/[\\/]+/g,'/').toLowerCase();
 if(/(?:^|\/)(?:_worker\.js|upload-readme\.txt)(?:\/|$)/.test(staticPath)||/^\/(?:source|src|tools|tests|migrations|docs|runner|node_modules)(?:\/|$)/.test(staticPath)||staticPath.split('/').some(x=>x.startsWith('.'))||/^\/(?:package(?:-lock)?\.json|AGENTS\.md|CHECKSUMS\.txt|BUILD-INFO\.json|build\.mjs)$/.test(decoded))response=new Response('Page not found.',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8'}});
 else if(isCodeRoute(decoded))response=await codeRoute(request,env,decoded);
 else if(isModerationPage(decoded))response=await moderationPage(request,env,decoded);
 else if(path==='/hub'){
  if(!['GET','HEAD'].includes(request.method))response=new Response('Method not allowed.',{status:405,headers:{Allow:'GET, HEAD'}});
  else {response=await env.ASSETS.fetch(new Request(new URL('/hub.html',url),{method:'GET'}));response=new Response(response.body,response);response.headers.set('Cache-Control','no-cache, must-revalidate');}
 }
 else if(isStaffDeskPage(decoded))response=await staffDeskPage(request,env,decoded);
 else if(!path.startsWith('/api/')&&!['GET','HEAD'].includes(request.method))response=new Response('Method not allowed.',{status:405,headers:{Allow:'GET, HEAD'}});
 else if(path.startsWith('/api/'))response=await api(request.method==='HEAD'?new Request(request,{method:'GET'}):request,env,requestId);
 else if(['/feed.xml','/sitemap.xml'].includes(path)){
  try{if(!env.DB)throw new Error('Database unavailable');await ensureDatabase(env.DB);const docs=await publicIndex(env.DB),origin=url.origin;
   const {values:settings}=await siteSettings(env.DB);
   const xml=path==='/sitemap.xml'?'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/organizations','/archive/all',...docs.map(d=>d.url)].map(p=>'<url><loc>'+escapeHTML(origin+p)+'</loc></url>').join('')+'</urlset>':'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>'+escapeHTML(settings.siteName)+'</title><link>'+escapeHTML(origin)+'</link><description>Latest published archive records</description>'+docs.slice(0,settings.rssItems).map(d=>'<item><title>'+escapeHTML(d.title)+'</title><link>'+escapeHTML(origin+d.url)+'</link><guid>'+escapeHTML(origin+d.url)+'</guid><description>'+escapeHTML(d.excerpt)+'</description></item>').join('')+'</channel></rss>';
   response=new Response(xml,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-cache'}});
  }catch{response=new Response('Archive feed temporarily unavailable.',{status:503});}
 }
 else if(aliases[path])response=new Response(null,{status:301,headers:{Location:aliases[path]+url.search+url.hash}});
 else if(front.test(path)){
  const assetURL=new URL('/index.html',url);
  response=await env.ASSETS.fetch(new Request(assetURL,{method:'GET'}));
  response=new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers:response.headers});
  response.headers.set('Cache-Control','no-cache, must-revalidate');
 }else{
  response=await env.ASSETS.fetch(request);
  if(!/\.(?:js|css|svg|ico|png|jpg|webp|txt|json|zip)$/.test(path))response=new Response('Page not found.',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8'}});
 }
 response=new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers:response.headers});
 if(!response.headers.has('Content-Security-Policy'))response.headers.set('Content-Security-Policy',archiveCSP);
 response.headers.set('X-Content-Type-Options','nosniff');
 if(!response.headers.has('Referrer-Policy'))response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
 response.headers.set('X-Frame-Options','DENY');
 if(!response.headers.has('Permissions-Policy'))response.headers.set('Permissions-Policy',archivePermissions);
 response.headers.set('X-Request-ID',requestId);
 return response;
}};
