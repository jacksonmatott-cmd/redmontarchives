// Reference names only; descriptions and workflow are original to Archives.
const blox='https://bloxcord.net/features/logbook';
const game='https://forum.stateview.io/t/in-game-behavioral-standards-moderation-procedures/5759';
const policy='https://forum.stateview.io/t/general-procedures-policy-overview/5763';
const structure='https://forum.stateview.io/t/disciplinary-enforcement-structure/5758';
const row=(id,label,group,senior=false,source=game)=>({id,label,group,senior,source});
export const caseTypes=[
 row('kick','Kick','BloxCord',false,blox),row('server-ban','Server ban','BloxCord',true,blox),
 row('game-ban','Game ban','BloxCord',true,blox),row('promotion','Promotion','BloxCord',true,blox),
 row('demotion','Demotion','BloxCord',true,blox),row('suspension','Suspension','BloxCord',true,blox),
 row('mute','Mute','BloxCord',false,blox),row('comment','Comment','BloxCord',false,blox),
 row('verbal-warning','Verbal warning','BloxCord',false,blox),row('warning','Warning','BloxCord',false,blox),
 row('shr-note','SHR note','BloxCord',true,blox),
 row('machine-ban','Machine ban','BloxCord',true,'https://www.bloxcord.net/features'),
 row('staff-warning','Staff warning','Stateview',false,policy),row('secondary-staff-warning','Secondary staff warning','Stateview',false,policy),
 row('ri-strike','Respected Inmate strike','Stateview',true,policy),
 row('tool-ban','Tool ban','Stateview'),row('extended-tool-ban','Extended tool ban','Stateview',true),
 row('team-ban','Team ban','Stateview',true),row('chat-mute','Chat mute','Stateview'),row('chat-ban','Chat ban','Stateview',false,structure),
 row('game-kick','Game kick','Stateview'),row('server-kick','Server kick','Stateview'),
 row('extended-game-ban','Extended game ban','Stateview',true),row('permanent-game-ban','Permanent game ban','Stateview',true),
 row('unappealable-game-ban','Unappealable game ban','Stateview',true),
 row('blacklist','Blacklist','Stateview',true,policy),row('permanent-blacklist','Permanent blacklist','Stateview',true),
 row('unappealable-blacklist','Unappealable blacklist','Stateview',true,policy),
 row('contact-blacklist','Contact blacklist','Stateview',true,policy),row('appeal-blacklist','Appeal blacklist','Stateview',true,policy),
 row('ticket-blacklist','Ticket submission blacklist','Stateview',true,policy),row('discord-ban','Discord server ban','Stateview',true,policy),
 row('termination','Termination','Stateview',true,policy),row('rank-lock','Rank lock','Stateview',true,policy),
 row('modcall-ban','Modcall ban','Stateview'),row('item-removal','Item removal','Stateview',true),
 row('respawn','Player respawn','Stateview'),row('session-cancellation','Session cancellation','Stateview',true),
 row('account-suspension','Archive account suspension','Archives',true,''),row('account-ban','Archive account ban','Archives',true,''),
 row('publishing-restriction','Publishing restriction','Archives',true,''),row('organization-restriction','Organization creation restriction','Archives',true,''),
 row('correction-restriction','Correction submission restriction','Archives',true,'')
];
export const typeMap=Object.fromEntries(caseTypes.map(t=>[t.id,t]));
export const scopes={archive:'Archives account',roblox:'Roblox record',discord:'Discord record',staff:'Staff record'};
export const leaveTypes={loa:'Leave of absence',reduced:'Reduced activity', 'minor-forced':'Minor forced leave', 'major-forced':'Major forced leave'};
export const references=[{title:'BloxCord log types',url:blox},{title:'Stateview Disciplinary Enforcement Structure',url:structure},{title:'Stateview in-game enforcement',url:game},{title:'Stateview staff policy and leave',url:policy}];
export const escalationMinutes={
 'chat-mute':[30,60,4320,10080,20160], 'tool-ban':[30,60,180,4320,20160],
 'game-ban':[1440,4320,10080,43200,129600], 'team-ban':[1440,4320,10080,43200,129600]
};
export const caseState=(row,now=Date.now())=>row.status==='revoked'?'revoked':row.expires_at&&row.expires_at<=now?'expired':'active';
export const archiveEffect=type=>typeMap[type]?.group==='Archives';
