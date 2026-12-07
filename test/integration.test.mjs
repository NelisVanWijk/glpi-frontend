import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
const listen = server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close = server=>new Promise(resolve=>server.close(resolve));
test('OAuth session, read/write API v2, authorization and CSRF',async()=>{
 const seen=[];let profile="central";let ignoreStatusFilter=false;
 const mock=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost');let raw='';for await(const c of req)raw+=c;
  seen.push({path:u.pathname,method:req.method,raw,query:u.search,auth:req.headers.authorization});
  res.setHeader('Content-Type','application/json');
  if(u.pathname==='/api.php/token'){assert.equal(new URLSearchParams(raw).get('grant_type'),'authorization_code');assert.ok(new URLSearchParams(raw).get('code_verifier'));return res.end(JSON.stringify({access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600}));}
  assert.equal(req.headers.authorization,'Bearer mock-access');
  if(u.pathname.endsWith('/session'))return res.end(JSON.stringify({user_id:42,first_name:'Test',active_profile:{id:4,name:'Test profile',interface:profile}}));
  if(u.pathname.endsWith('/Assistance/Ticket')&&req.method==='GET'){
    const all=[{id:1,name:'Test',status:{id:1,name:'New'}},{id:2,name:'Second',status:{id:2,name:'Processing'}},{id:3,name:'Third',status:{id:2,name:'Processing'}}];
    const f=u.searchParams.get('filter');const match=f?.match(/^status\.id==([1-6])$/);
    const rows=match&&!ignoreStatusFilter?all.filter(t=>t.status.id===Number(match[1])):all;
    const start=Number(u.searchParams.get('start')||0),limit=Number(u.searchParams.get('limit')||50);
    res.setHeader('Content-Range',start+'-'+Math.max(start,start+Math.min(limit,rows.length)-1)+'/'+rows.length);
    return res.end(JSON.stringify(rows.slice(start,start+limit)));
  }
  if(u.pathname.endsWith('/Component/Processor'))return res.end(JSON.stringify([{processor:{name:'M1'},nbcores:8}]));
  if(u.pathname.includes('/Component/'))return res.end('[]');
  if(req.method==='POST'){res.statusCode=201;return res.end(JSON.stringify({id:5}));}
  res.end('[]');
 });
 const base=await listen(mock);
 Object.assign(process.env,{GLPI_URL:base,GLPI_PUBLIC_URL:base,APP_URL:'http://localhost:8096',GLPI_CLIENT_ID:'mock',GLPI_CLIENT_SECRET:'test-secret',GLPI_API_VERSION:'2.3'});
 const {createServer}=await import('../server.mjs');
 const server=createServer(),origin=await listen(server);
 try{
  const unauthorized=await fetch(origin+'/api/tickets');assert.equal(unauthorized.status,401);
  const health=await fetch(origin+'/healthz');assert.equal(health.status,200);
  const page=await fetch(origin+'/');assert.equal(page.status,200);assert.match(await page.text(),/ServiceDesk/);
  const login=await fetch(origin+'/auth/login',{redirect:'manual'});assert.equal(login.status,302);
  const loc=new URL(login.headers.get('location'));const state=loc.searchParams.get('state');assert.ok(state);assert.equal(loc.searchParams.get('code_challenge_method'),'S256');
  const stateCookie=login.headers.get('set-cookie').split(';')[0];
  const wrong=await fetch(origin+'/auth/callback?state=wrong&code=x',{redirect:'manual',headers:{Cookie:stateCookie}});assert.equal(wrong.status,400);
  const callback=await fetch(origin+'/auth/callback?state='+state+'&code=abc',{redirect:'manual',headers:{Cookie:stateCookie}});assert.equal(callback.status,302);
  const sid=callback.headers.getSetCookie().find(x=>x.startsWith('glpi_sid=')).split(';')[0];
  const headers={Cookie:sid};
  const session=await (await fetch(origin+'/api/session',{headers})).json();assert.equal(session.user.user_id,42);assert.ok(session.csrf);assert.equal(JSON.stringify(session).includes('mock-access'),false);
  const tickets=await (await fetch(origin+'/api/tickets?status=2',{headers})).json();assert.equal(tickets.total,2);assert.equal(tickets.data.length,2);assert.ok(new URLSearchParams(seen.at(-1).query).get('filter')==='status.id==2');
  const dash=await (await fetch(origin+'/api/dashboard',{headers})).json();assert.equal(dash.tickets,3);assert.deepEqual([dash.s1,dash.s2,dash.s3,dash.s4,dash.s5,dash.s6],[1,2,0,0,0,0]);
  const emptyTickets=await (await fetch(origin+'/api/tickets?status=4',{headers})).json();assert.equal(emptyTickets.total,0);assert.equal(emptyTickets.data.length,0);
  ignoreStatusFilter=true;assert.equal((await fetch(origin+'/api/tickets?status=2',{headers})).status,502);ignoreStatusFilter=false;
  const hardware=await (await fetch(origin+'/api/assets/Computer/1/hardware',{headers})).json();assert.equal(hardware.Processor.data[0].nbcores,8);
  const body={name:'Test',content:'<script>oops</script>',type:1,urgency:3};
  const denied=await fetch(origin+'/api/tickets',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(denied.status,403);
  const writeHeaders={...headers,'Content-Type':'application/json',Origin:'http://localhost:8096','X-CSRF-Token':session.csrf};
  const created=await fetch(origin+'/api/tickets',{method:'POST',headers:writeHeaders,body:JSON.stringify(body)});assert.equal(created.status,201);assert.match(seen.at(-1).raw,/&lt;script&gt;/);
  assert.equal((await fetch(origin+'/api/records/contracts',{headers})).status,200);
  const task=await fetch(origin+'/api/tickets/1/tasks',{method:'POST',headers:writeHeaders,body:JSON.stringify({content:'test task',duration:120})});assert.equal(task.status,201);assert.equal(JSON.parse(seen.at(-1).raw).duration,120);
  const createAsset=await fetch(origin+'/api/assets/Computer',{method:'POST',headers:writeHeaders,body:JSON.stringify({name:'PC',serial:'x'})});assert.equal(createAsset.status,201);
  profile='helpdesk';
  assert.equal((await fetch(origin+'/api/assets/Computer',{headers})).status,403);
  assert.equal((await fetch(origin+'/api/records/users',{headers})).status,403);
  assert.equal((await fetch(origin+'/api/tickets/1/tasks',{method:'POST',headers:writeHeaders,body:JSON.stringify({content:'denied'})})).status,404);
  assert.equal((await fetch(origin+'/api/my-assets',{headers})).status,200);
  const reply=await fetch(origin+'/api/tickets/1/followup',{method:'POST',headers:writeHeaders,body:JSON.stringify({content:'public',private:true})});assert.equal(reply.status,201);assert.equal(JSON.parse(seen.at(-1).raw).is_private,false);
  assert.equal(seen.some(x=>x.path.includes('apirest.php')),false);
  const logout=await fetch(origin+'/api/logout',{method:'POST',headers:writeHeaders,body:'{}'});assert.equal(logout.status,200);
  assert.equal((await fetch(origin+'/api/session',{headers})).status,401);
 }finally{await close(server);await close(mock)}
});
