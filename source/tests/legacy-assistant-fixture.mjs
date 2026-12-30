// Exercise historical encrypted-history utilities without reopening retired public generation routes.
// Only tests import this adapter; production always returns HTTP 410 for these endpoints.
import {submitPrompt} from '../src/assistant.js';
import {aiRoutes} from '../src/hub-ai.js';
import {currentUser,requireUser,readBody,checkOrigin,fail,HttpError,json} from '../src/security.js';
import {organization} from '../src/documents.js';
import {ensureDatabase} from '../src/schema.js';
export async function historicalAssistant(request,env){
 try{
  await ensureDatabase(env.DB);checkOrigin(request);const body=await readBody(request),user=await currentUser(request,env.DB),url=new URL(request.url);requireUser(user);
  if(url.pathname.startsWith('/api/hub/'))return json(await aiRoutes(url.pathname.slice('/api/hub'.length),request.method,request,env,user,body));
  let org=null;const key=body.organization||body.organizationSlug;
  if(key){org=await organization(env.DB,key);if(!org||org.deleted)fail(404,'Organization not found.');}
  return await submitPrompt(request,env,user,body,org);
 }catch(e){if(e instanceof HttpError)return json({error:e.message},e.status);throw e;}
}
