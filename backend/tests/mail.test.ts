/** Run ONLY against an isolated migrated + seeded staging DB with SMTP disabled or a controlled test SMTP inbox. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base=process.env.API_URL||'http://localhost:4000/api/v1';
const cfg={email:process.env.ADMIN_EMAIL||'admin@barid-in.com',password:process.env.ADMIN_PASSWORD||'Admin@123'};
async function call(path:string,method='GET',token?:string,body?:any){const form=body instanceof FormData;const r=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body&&!form?{'Content-Type':'application/json'}:{})},body:body?(form?body:JSON.stringify(body)):undefined});return {status:r.status,json:await r.json()};}
const form=(o:Record<string,string>)=>{const f=new FormData();Object.entries(o).forEach(([k,v])=>f.append(k,v));return f;};
test('structured API 404; authorization; durable bulk campaign and idempotency; ticket event creation',async()=>{
 let r=await call('/does-not-exist');assert.equal(r.status,404);assert.equal(r.json.message,'404 - page not found ERROR');assert.equal(r.json.success,false);assert.equal(r.json.statusCode,404);
 assert.equal((await call('/mail/unknown/path')).status,404);assert.equal((await call('/mail/recipients')).status,401);
 r=await call('/auth/login','POST',undefined,cfg);assert.equal(r.status,200);const admin=r.json.token,adminId=r.json.user.id;
 const email=`mail-test-${randomUUID()}@example.test`;const password='TestPassw0rd!';r=await call('/users','POST',admin,{name:'Mail QA',email,password,role:'employee'});assert.equal(r.status,201);const empId=r.json.id;
 r=await call('/auth/login','POST',undefined,{email,password});assert.equal(r.status,200);const emp=r.json.token;
 assert.equal((await call('/mail/recipients','GET',emp)).status,403);assert.equal((await call('/mail/capability','GET',emp)).json.allowed,false);
 const subject='Mail QA '+randomUUID(),payload={requestKey:randomUUID(),subject,body:'**QA**',to:[adminId,empId],cc:[empId],bcc:[]};
 r=await call('/mail/campaigns','POST',admin,form({payload:JSON.stringify(payload)}));assert.equal(r.status,202);assert.equal(r.json.queued,2);const id=r.json.id;
 r=await call('/mail/campaigns','POST',admin,form({payload:JSON.stringify(payload)}));assert.equal(r.status,202);assert.equal(r.json.id,id);assert.equal(r.json.duplicate,true);
 r=await call('/mail/dashboard?q='+encodeURIComponent(subject),'GET',admin);assert.equal(r.status,200);assert.equal(r.json.stats.total,2);assert.equal(r.json.stats.campaigns,1);
 r=await call('/mail/campaigns','POST',admin,form({payload:JSON.stringify({...payload,requestKey:randomUUID(),to:[randomUUID()],cc:[]})}));assert.equal(r.status,400);
 const categories=await call('/config/categories','GET',emp);const category=categories.json.data.find((c:any)=>!c.parent_id&&c.is_active);assert.ok(category);
 r=await call('/tickets','POST',emp,form({subject:'Mail QA ticket',description:'Staging-only test ticket',priority:'medium',category_id:category.id}));assert.equal(r.status,201);const ticket=r.json;
 r=await call(`/tickets/${ticket.id}/assign`,'POST',admin,{assignee_id:empId});assert.equal(r.status,200);
 for(let i=0;i<40;i++){r=await call('/mail/dashboard?q='+encodeURIComponent(ticket.ticket_no),'GET',admin);if(r.json.stats?.automated>=2)break;await new Promise(resolve=>setTimeout(resolve,1500));}
 assert.ok(r.json.stats?.automated>=2,'ticket creation/assignment did not queue');
});
