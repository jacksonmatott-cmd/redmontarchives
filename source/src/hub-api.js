import {json,fail,rateLimit,isAdmin} from './security.js';
import {CATEGORIES} from './content.js';
import {userRoutes,userPreferences} from './hub-users.js';
import {organizationRoutes} from './hub-organizations.js';
import {recordRoutes} from './hub-records.js';
import {aiRoutes,researchTasks} from './hub-ai.js';
import {staffRoutes,hubStaffAccess} from './hub-staff.js';
import {assistantNoticeVersion} from './assistant-policy.js';
import {features} from './hub-features.js';
export async function hubAPI(request,env,user,body,url,settings){
 const path=url.pathname.replace(/\/$/,'').slice('/api/hub'.length),method=request.method,db=env.DB,q=url.searchParams;
 if(/^\/ai\/threads\/[^/]+\/ask$/.test(path)&&method==='POST')fail(410,'Open /research for local Qwen website research.');
 if(path==='/features'&&method==='GET')return json({version:'3.0.0',features});
 if(path==='/bootstrap'&&method==='GET'){
  const staff=user?await hubStaffAccess(db,user):null;
  const manage=user&&(isAdmin(user)||Boolean((await db.prepare('SELECT can_manage FROM ra_mod_permissions WHERE user_id=?').bind(user.id).first())?.can_manage&&staff?.staff));
  const mine=user?(await db.prepare(`SELECT o.id,o.name,o.slug,CASE WHEN o.owner_user_id=? THEN 'owner' ELSE r.role END AS role FROM organizations o LEFT JOIN ra_org_roles r ON r.organization_id=o.id AND r.user_id=? LEFT JOIN ra_org_state s ON s.organization_id=o.id WHERE COALESCE(s.deleted,0)=0 AND (o.owner_user_id=? OR r.user_id=?) ORDER BY o.name LIMIT 500`).bind(user.id,user.id,user.id,user.id).all()).results:[];
  return json({user:user?{...user,archive_admin:isAdmin(user)}:null,staff:staff&&(staff.staff||staff.owner)?{review:staff.review,owner:staff.owner,manage:Boolean(manage),role:staff.staff?.role||'owner'}:null,preferences:await userPreferences(db,user),mine,categories:CATEGORIES,tasks:Object.entries(researchTasks).map(([id,[label]])=>({id,label})),noticeVersion:assistantNoticeVersion});
 }
 if(method==='POST'){
  if(settings.maintenance)fail(503,'Workspace changes are paused for maintenance. Your input has been kept.');
  if((/^\/(?:organizations|requests|posts)\//.test(path)||/^\/records\/page\/\d+\/(metadata|relations)$/.test(path)||path.endsWith('/draft')&&body.kind==='page')&&!settings.organizationWritesOpen)fail(503,'Organization changes are temporarily paused.');
  if(user)await rateLimit(db,request,'hub-write',60,60,String(user.id));
 }
 let result;
 if(path.startsWith('/ai/'))result=await aiRoutes(path,method,request,env,user,body);
 else if(path.startsWith('/staff/'))result=await staffRoutes(path,method,db,user,body,q);
 else if(/^\/(?:organizations|requests|posts)(?:\/|$)/.test(path))result=await organizationRoutes(path,method,db,user,body,q);
 else if(/^\/(?:explore|compare|records|collections|personal|submissions)(?:\/|$)/.test(path))result=await recordRoutes(path,method,db,user,body,q);
 else result=await userRoutes(path,method,db,user,body,q);
 if(result===null)fail(404,'Research workspace tool not found.');return json(result);
}
