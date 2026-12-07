import http from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {assets, modules} from './public/catalog.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const trim = s => String(s || '').replace(/\/+$/, '');
const config = {
  base: trim(env.GLPI_URL || 'http://glpi'),
  publicGLPI: trim(env.GLPI_PUBLIC_URL || env.GLPI_URL || 'http://glpi'),
  origin: trim(env.APP_URL || 'http://localhost:8096'),
  clientId: env.GLPI_CLIENT_ID || '', secret: env.GLPI_CLIENT_SECRET || '',
  version: env.GLPI_API_VERSION || '2.3',
  port: Number(env.PORT || 8080),
};
if (!/^2(?:\.\d+){0,2}$/.test(config.version)) throw Error('Only High-Level API v2 is supported');
for (const url of [config.base, config.publicGLPI, config.origin]) {
  if (!['https:', 'http:'].includes(new URL(url).protocol)) throw Error('Invalid URL');
}
const secure = new URL(config.origin).protocol === 'https:';
const sessions = new Map(), states = new Map();
const maxSessions = 500;
const token = () => randomBytes(32).toString('base64url');
const same = (a,b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const cookie = (key,value,age) => `${key}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure?'; Secure':''}`;
const getCookie = (req,k) => (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith(k+'='))?.slice(k.length+1);
const json = (res,status,data) => {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
const redirect = (res,loc,cookies=[]) => {res.writeHead(302,{Location:loc,'Set-Cookie':cookies,'Cache-Control':'no-store'});res.end();};
const error = (status,message) => Object.assign(Error(message),{status});
const readJson = async req => {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw error(415,'JSON vereist');
  let s=''; for await(const c of req){s+=c;if(Buffer.byteLength(s)>65536)throw error(413,'Verzoek te groot');}
  try{return JSON.parse(s)}catch{throw error(400,'Ongeldige JSON')}
};
const plain = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const sessionFor = req => {const id=getCookie(req,'glpi_sid');const s=sessions.get(id);if(!s||s.until<Date.now()){sessions.delete(id);throw error(401,'Meld je opnieuw aan.')}return s;};
const clean = setInterval(()=>{for(const [k,v] of sessions)if(v.until<Date.now())sessions.delete(k);for(const [k,v] of states)if(v.until<Date.now())states.delete(k)},60000);clean.unref();
async function oauth(fields){
  const r=await fetch(config.base+'/api.php/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:new URLSearchParams({...fields,client_id:config.clientId,client_secret:config.secret}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw error(401,'GLPI OAuth-aanmelding geweigerd. Controleer de OAuth-client en redirect URI.');
  const t=await r.json();if(!t.access_token)throw error(502,'Geen toegangstoken ontvangen.');
  return t;
}
function updateToken(s,t){s.access=t.access_token;s.refresh=t.refresh_token||s.refresh;s.exp=Date.now()+Number(t.expires_in||3600)*1000;}
async function access(s){
  if(s.exp>Date.now()+30000)return s.access;
  if(!s.refresh)throw error(401,'Je GLPI-sessie is verlopen.');
  if(!s.refreshing)s.refreshing=oauth({grant_type:'refresh_token',refresh_token:s.refresh}).then(t=>updateToken(s,t)).finally(()=>delete s.refreshing);
  await s.refreshing;return s.access;
}
async function glpi(s,route,method='GET',body=null,params={}){
  const u=new URL(config.base+'/api.php/v'+config.version+route);for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));
  const r=await fetch(u,{method,headers:{Authorization:'Bearer '+await access(s),Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
  const text=await r.text();let data;try{data=text?JSON.parse(text):null}catch{throw error(502,'GLPI leverde geen JSON. Controleer de API URL.')}
  if(!r.ok)throw error(r.status>=400&&r.status<500?r.status:502,typeof data?.title==='string'?data.title:'GLPI: HTTP '+r.status);
  const rangeTotal=r.headers.get('content-range')?.split('/').at(-1);
  return {data,total:rangeTotal && /^\d+$/.test(rangeTotal)?Number(rangeTotal):(Array.isArray(data)?data.length:null)};
}
const assetTypes=Object.keys(assets);
function verifyTicketStatus(result, expected){
  if(!Array.isArray(result.data)||result.data.some(t=>Number(typeof t.status==='object'?t.status?.id:t.status)!==expected))
    throw error(502,'GLPI heeft het ticketstatusfilter niet correct toegepast.');
}
const staff=u=>u?.active_profile?.interface==='central';
async function sessionInfo(s){return (await glpi(s,'/session')).data;}
const str=(v,max=255)=>String(v??'').trim().slice(0,max);
function recordBody(x,kind){const out={};if('name' in x){out.name=str(x.name);if(!out.name)throw error(400,'Naam is vereist.');}if('comment' in x)out.comment=plain(str(x.comment,30000));if(kind==='assistance'&&'content' in x)out.content=plain(str(x.content,30000));if(kind==='asset'){for(const k of ['serial','otherserial'])if(k in x)out[k]=str(x[k]);}if(!Object.keys(out).length)throw error(400,'Geen geldige velden.');return out;}

const components=['Processor','Memory','HardDrive','GraphicCard','Battery','PowerSupply','Firmware','NetworkCard'];
const listParams = u => ({start:Math.max(0,Math.min(1000000,Number(u.searchParams.get('start'))||0)),limit:Math.min(100,Math.max(1,Number(u.searchParams.get('limit'))||50))});
const requireId = id => {if(!/^\d+$/.test(id))throw error(400,'Ongeldig ID');return id;};
const requireType = type => {if(!/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(type))throw error(400,'Ongeldig assettype');return type;};
async function dispatch(req,res,u,s){
 const method=req.method,p=u.pathname, parts=p.split('/').slice(2), [kind,a,b,c]=parts;
 if(method!=='GET'){
   if(req.headers.origin!==config.origin || !same(req.headers['x-csrf-token'],s.csrf))throw error(403,'Ongeldige aanvraagherkomst.');
 }
 if(p==='/api/session'&&method==='GET')return json(res,200,{user:await sessionInfo(s),csrf:s.csrf});
 if(p==='/api/logout'&&method==='POST'){sessions.delete(getCookie(req,'glpi_sid'));res.setHeader('Set-Cookie',cookie('glpi_sid','',0));return json(res,200,{ok:true});}
 const current=await sessionInfo(s), central=staff(current);
 if(!central && !['tickets','knowledge','dashboard','my-assets'].includes(kind))throw error(403,'Dit onderdeel is alleen beschikbaar in de beheerwerkruimte.');
 if(kind==='my-assets'&&method==='GET')return json(res,200,await glpi(s,'/Administration/User/Me/UsedItem','GET',null,listParams(u)));
 if(kind==='records' && a && Object.hasOwn(modules,a) && !c){
   const [name,base,group,editable]=modules[a];const id=b?requireId(b):'';
   if(method==='GET')return json(res,200,await glpi(s,base+(id?'/'+id:''),'GET',null,id?{}:listParams(u)));
   if(editable && ((method==='POST'&&!id)||(method==='PATCH'&&id)))return json(res,method==='POST'?201:200,await glpi(s,base+(id?'/'+id:''),method,recordBody(await readJson(req),group)));
 }
 if(p==='/api/dashboard'&&method==='GET'){
   const requests=[['tickets','/Assistance/Ticket',{}],...Array.from({length:6},(_,i)=>['s'+(i+1),'/Assistance/Ticket',{filter:'status.id=='+(i+1)}])];
   if(central)requests.push(...['Computer','NetworkEquipment','Phone','Printer','Monitor','Software'].map(t=>[t,'/Assets/'+t,{}]),['changes','/Assistance/Change',{}],['problems','/Assistance/Problem',{}],['projects','/Project',{}]);
   else requests.push(['myAssets','/Administration/User/Me/UsedItem',{}]);
   const found=await Promise.allSettled(requests.map(async ([key,route,params])=>{
     const result=await glpi(s,route,'GET',null,{limit:1,...params});
     if(/^s[1-6]$/.test(key))verifyTicketStatus(result,Number(key.slice(1)));
     return result;
   }));
   const totals=Object.fromEntries(requests.map(([k],i)=>[k,found[i].status==='fulfilled'?found[i].value.total:null]));
   return json(res,200,{...totals,new:totals.s1,pending:totals.s4,computers:totals.Computer});
 }
 if(kind==='tickets'){
   if(!a&&method==='GET'){const params={...listParams(u),sort:'id:DESC'};if(/^[1-6]$/.test(u.searchParams.get('status')||''))params.filter='status.id=='+u.searchParams.get('status');const result=await glpi(s,'/Assistance/Ticket','GET',null,params);if(params.filter)verifyTicketStatus(result,Number(u.searchParams.get('status')));return json(res,200,result);}
   if(!a&&method==='POST'){const x=await readJson(req);if(!String(x.name||'').trim()||!String(x.content||'').trim())throw error(400,'Onderwerp en omschrijving zijn vereist.');return json(res,201,await glpi(s,'/Assistance/Ticket','POST',{name:String(x.name).trim().slice(0,255),content:plain(x.content).slice(0,30000),type:x.type===2?2:1,urgency:Math.max(1,Math.min(5,Number(x.urgency)||3))}));}
   const id=requireId(a||'');
   if(!b&&method==='GET')return json(res,200,await glpi(s,'/Assistance/Ticket/'+id));
   if(!b&&method==='PATCH'){if(!central)throw error(403,'Alleen beheerders kunnen de status aanpassen.');const x=await readJson(req);if(![1,2,3,4].includes(x.status))throw error(400,'Ongeldige status. Gebruik een oplossing om een ticket af te handelen.');return json(res,200,await glpi(s,'/Assistance/Ticket/'+id,'PATCH',{status:x.status}));}
   if((central&&['team','tasks','validations'].includes(b))||b==='validations'){
     const sub={team:'TeamMember',tasks:'Timeline/Task',validations:'Timeline/Validation'}[b],base='/Assistance/Ticket/'+id+'/'+sub;
     if(method==='GET'&&!c)return json(res,200,await glpi(s,base,'GET',null,{limit:100}));
     if(method==='POST'&&!c&&central){const x=await readJson(req);let data;
       if(b==='team'){if(!['User','Group','Supplier'].includes(x.type)||!['requester','assigned','observer'].includes(x.role))throw error(400,'Ongeldig teamlid.');data={type:x.type,id:Number(requireId(String(x.id))),role:x.role};}
       if(b==='tasks'){if(!str(x.content))throw error(400,'Omschrijving vereist.');data={content:plain(str(x.content,30000)),duration:Math.max(0,Math.min(86400,Number(x.duration)||0)),state:1,is_private:x.private===true};}
       if(b==='validations'){data={requested_approver_type:'User',requested_approver_id:Number(requireId(String(x.id))),submission_comment:plain(str(x.content,30000))};}
       return json(res,201,await glpi(s,base,'POST',data));
     }
     if(method==='PATCH'&&c&&b==='validations'){const x=await readJson(req);if(![3,4].includes(x.status))throw error(400,'Ongeldige beslissing.');return json(res,200,await glpi(s,base+'/'+requireId(c),'PATCH',{status:x.status,approval_comment:plain(str(x.content,30000))}));}
     if(method==='PATCH'&&c&&b==='tasks'){const x=await readJson(req);if(![1,2].includes(x.state))throw error(400,'Ongeldige taakstatus.');return json(res,200,await glpi(s,base+'/'+requireId(c),'PATCH',{state:x.state}));}
   }
   if(b==='timeline'&&!c&&method==='GET')return json(res,200,await glpi(s,'/Assistance/Ticket/'+id+'/Timeline'));
   if(['followup','solution'].includes(b)&&!c&&method==='POST'){const x=await readJson(req);if(!String(x.content||'').trim())throw error(400,'Vul een bericht in.');const data={content:plain(x.content).slice(0,30000)};if(b==='solution'&&!central)throw error(403,'Alleen beheerders kunnen oplossingen toevoegen.');if(b==='followup')data.is_private=central&&x.private===true;return json(res,201,await glpi(s,'/Assistance/Ticket/'+id+'/Timeline/'+(b==='followup'?'Followup':'Solution'),'POST',data));}
 }
 if(kind==='assets'){
   if(!a&&method==='GET')return json(res,200,{standard:assetTypes,custom:(await glpi(s,'/Assets/Custom').catch(()=>({data:[]}))).data});
   const custom=a==='custom';const type=requireType(custom?b:a);if(!custom&&!assetTypes.includes(type))throw error(404,'Onbekend assettype');
   const id=custom?c:b;const base='/Assets/'+(custom?'Custom/':'')+type;
   if(!id&&method==='POST')return json(res,201,await glpi(s,base,'POST',recordBody(await readJson(req),'asset')));
   if(!id&&method==='GET')return json(res,200,await glpi(s,base,'GET',null,listParams(u)));
   requireId(id||'');
   if(method==='PATCH'&&parts.length===(custom?4:3))return json(res,200,await glpi(s,base+'/'+id,'PATCH',recordBody(await readJson(req),'asset')));
   if(method!=='GET')throw error(405,'Actie niet beschikbaar.');
   if(!custom&&['os','antivirus','vm','connections','financial'].includes(c)){const sub={os:'OSInstallation',antivirus:'Antivirus',vm:'VirtualMachine',connections:'PeripheralConnection',financial:'Infocom'}[c];return json(res,200,await glpi(s,base+'/'+id+'/'+sub,'GET',null,{}));}
   if(!custom&&c==='hardware'&&type==='Computer'){
     const rows=await Promise.allSettled(components.map(t=>glpi(s,base+'/'+id+'/Component/'+t,'GET',null,{limit:100})));
     return json(res,200,Object.fromEntries(components.map((t,i)=>[t,rows[i].status==='fulfilled'?{data:rows[i].value.data}:{error:rows[i].reason.message}])));
   }
   if(!custom&&c==='software'&&type==='Computer')return json(res,200,await glpi(s,base+'/'+id+'/SoftwareInstallation','GET',null,listParams(u)));
   return json(res,200,await glpi(s,base+'/'+id));
 }
 if(kind==='knowledge'&&!b){
    const base='/Knowledgebase/Article'+(a?'/'+requireId(a):'');
    if(method==='GET')return json(res,200,await glpi(s,base,'GET',null,a?{}:listParams(u)));
    if(central&&((method==='POST'&&!a)||(method==='PATCH'&&a)))return json(res,method==='POST'?201:200,await glpi(s,base,method,recordBody(await readJson(req),'assistance')));
 }

 throw error(404,'Onbekende route');
}
export function createServer(){return http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 try{
  const u=new URL(req.url,config.origin);
  if(u.pathname==='/healthz')return json(res,200,{ok:true});
  if(u.pathname==='/auth/login'&&req.method==='GET'){
    if(!config.clientId||!config.secret)throw error(503,'Stel GLPI_CLIENT_ID en GLPI_CLIENT_SECRET in.');
    if(states.size>=maxSessions)throw error(429,'Te veel aanmeldpogingen.');
    const state=token(),verifier=token();states.set(state,{verifier,until:Date.now()+600000});
    const q=new URLSearchParams({client_id:config.clientId,response_type:'code',scope:'api user',redirect_uri:config.origin+'/auth/callback',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
    return redirect(res,config.publicGLPI+'/api.php/authorize?'+q,[cookie('glpi_state',state,600)]);
  }
  if(u.pathname==='/auth/callback'&&req.method==='GET'){
    const state=u.searchParams.get('state'), pending=states.get(state);
    if(!pending||pending.until<Date.now()||!same(state,getCookie(req,'glpi_state')))throw error(400,'Ongeldige of verlopen aanmeldsessie.');
    states.delete(state); if(!u.searchParams.get('code'))throw error(401,'Toegang tot GLPI niet toegestaan.');
    if(sessions.size>=maxSessions)throw error(503,'Maximaal aantal sessies bereikt.');
    const t=await oauth({grant_type:'authorization_code',code:u.searchParams.get('code'),redirect_uri:config.origin+'/auth/callback',code_verifier:pending.verifier});
    const id=token(),s={csrf:token(),until:Date.now()+8*3600000};updateToken(s,t);sessions.set(id,s);
    return redirect(res,'/',[cookie('glpi_state','',0),cookie('glpi_sid',id,28800)]);
  }
  if(u.pathname.startsWith('/api/'))return await dispatch(req,res,u,sessionFor(req));
  if(req.method!=='GET'&&req.method!=='HEAD')throw error(405,'Methode niet toegestaan.');
  const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/catalog.js':'catalog.js'};
  const file=files[u.pathname];if(!file)throw error(404,'Niet gevonden');
  const body=await readFile(path.join(root,'public',file));res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:body);
 }catch(e){const status=e.status||502; if(!e.status)console.error('Request failed:',e.name);json(res,status,{error:e.status?e.message:'Verbinding met GLPI mislukt. Controleer de configuratie.'});}
})}
if(process.argv[1]===fileURLToPath(import.meta.url))createServer().listen(config.port,'0.0.0.0',()=>console.log('GLPI frontend listening on '+config.port));
