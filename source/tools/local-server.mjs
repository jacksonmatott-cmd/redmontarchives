import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {spawn} from 'node:child_process';
import {openDatabase} from './local-db.mjs';
import {pathToFileURL} from 'node:url';
const worker = (await import(pathToFileURL(resolve(process.env.REDMONT_ASSETS || 'dist', '_worker.js')))).default;

const db=openDatabase(process.env.REDMONT_LOCAL_DB||'.local/redmont.sqlite');
const portArg=process.argv.indexOf('--port');
const port=+(portArg>=0?process.argv[portArg+1]:(process.env.PORT||8788)),assetRoot=resolve(process.env.REDMONT_ASSETS || 'dist');
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Choose a port from 1 to 65535.');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.ico':'image/x-icon','.json':'application/json','.txt':'text/plain; charset=utf-8'};
const env={DB:db,REDMONT_CODE_WORKSPACE:process.env.REDMONT_CODE_WORKSPACE,REDMONT_CODE_KEY:process.env.REDMONT_CODE_KEY,
 REDMONT_CODE_PASSWORD_HASH:process.env.REDMONT_CODE_PASSWORD_HASH,REDMONT_CODE_RUNNER_HASH:process.env.REDMONT_CODE_RUNNER_HASH,GROQ_API_KEY:process.env.GROQ_API_KEY,GROQ_MODEL:process.env.GROQ_MODEL,ASSETS:{async fetch(request){
 const name=new URL(request.url).pathname;
 if(name.includes('..')||name.includes('\\')||name==='/_worker.js')return new Response('Not found',{status:404});
 const file=resolve(assetRoot,'.'+name);if(!file.startsWith(assetRoot+'/'))return new Response('Not found',{status:404});
 try{return new Response(await readFile(file),{headers:{'Content-Type':mime[extname(file)]||'application/octet-stream'}});}catch{return new Response('Not found',{status:404});}
}}};
const server=createServer(async(req,res)=>{
 try{
  const pieces=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>1500000){res.writeHead(413);res.end('Document too large');return;}pieces.push(chunk);}
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(', '):value);
  // Never trust an incoming client IP override in local preview.
  headers.set('CF-Connecting-IP',req.socket.remoteAddress||'127.0.0.1');
  const host=req.headers['x-forwarded-host']||req.headers.host||`127.0.0.1:${port}`;
  const protocol=req.headers['x-forwarded-proto']==='https'?'https':'http';
  const request=new Request(`${protocol}://${host}${req.url}`,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(pieces)}:{})});
  const response=await worker.fetch(request,env,{});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){console.error(e.message);res.writeHead(500);res.end('Local preview failed. Check the server window.');}
});
server.listen(port,'127.0.0.1',()=>{
 console.log(`Redmont Archives local preview: http://127.0.0.1:${port}\nLocal data: ${process.env.REDMONT_LOCAL_DB||'.local/redmont.sqlite'}\nPress Ctrl+C to stop.`);
 if(process.argv.includes('--open')&&process.platform==='win32')spawn('cmd.exe',['/c','start','',`http://127.0.0.1:${port}`],{windowsHide:true,stdio:'ignore'}).on('error',()=>{});
});
process.on('SIGINT',()=>server.close(()=>{db.close();process.exit();}));
export {server,db};
