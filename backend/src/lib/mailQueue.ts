import { pool, query, withTransaction } from '../db/pool';
import { sendEmail } from './email';
import { loadTicketFor } from './access';
import { AuthUser, normRole } from './auth';
import { z } from 'zod';
import { PoolClient } from 'pg';

export const validEmail = (s: string) => z.string().email().safeParse(s).success && !/[\r\n]/.test(s);
import { branded, escapeHtml } from './mailFormat';
export { branded, richHtml } from './mailFormat';
export const directorySQL = `SELECT u.id,u.name,u.email,u.department_id,d.name AS department,r.name AS role,r.permissions,u.notif_prefs,
 ARRAY(SELECT tm.team_id FROM team_members tm JOIN teams te ON te.id=tm.team_id WHERE tm.user_id=u.id AND te.company_id=cu.company_id AND te.is_active) AS teams
 FROM company_users cu JOIN users u ON u.id=cu.user_id JOIN roles r ON r.id=cu.role_id LEFT JOIN departments d ON d.id=u.department_id AND d.company_id=cu.company_id WHERE cu.company_id=$1 AND u.is_active`;
function authUser(u:any, cid:string): AuthUser { return {id:u.id,email:u.email,name:u.name,role:normRole(u.role),company_id:cid,permissions:u.permissions||[]}; }
function ticketUrl(user:any,id:string) { try { const base = new URL(process.env.APP_PUBLIC_URL || ''); if (!['https:','http:'].includes(base.protocol)) return ''; return `${base.origin}${base.pathname.replace(/\/$/,'')}/${normRole(user.role)}/tickets/${id}`; } catch { return ''; } }
async function authorized(e:any,u:any): Promise<boolean> {
 if(e.entity_type==='ticket') return !!await loadTicketFor(authUser(u,e.company_id),e.entity_id);
 const r=(await query<any>('SELECT user_id,send_to FROM employee_requests WHERE id=$1 AND company_id=$2',[e.entity_id,e.company_id]))[0];
 return !!r && (r.user_id===u.id || u.role==='admin' || (u.role==='hr' && ['hr','both'].includes(r.send_to)));
}
async function expand(c:PoolClient,e:any) {
 const t=e.snapshot; const people=(await c.query(directorySQL,[e.company_id])).rows;
 const names=(id:string)=>people.find(p=>p.id===id)?.name||'—';
 const targets=new Set<string>();
 if(e.entity_type==='ticket') {
  [t.requester_id,t.assignee_id,e.previous_assignee,t.escalated_to].filter(Boolean).forEach(x=>targets.add(x));
  const routing=(await c.query(`SELECT (SELECT lead_id FROM teams WHERE id=$1 AND company_id=$3 AND is_active) AS lead,
    (SELECT head_id FROM departments WHERE id=COALESCE((SELECT department_id FROM teams WHERE id=$1 AND company_id=$3),$2) AND company_id=$3) AS head,
    (SELECT hr_visible FROM ticket_categories WHERE id=$4 AND company_id=$3) AS hr_visible`,[t.team_id,t.department_id,e.company_id,t.category_id])).rows[0];
  if(!t.assignee_id || /escalated|overdue|deadline/i.test(e.kind)) { if(routing.lead) targets.add(routing.lead); if(routing.head) targets.add(routing.head); }
  if(!t.assignee_id || t.priority==='critical' || /escalated|overdue|declined/i.test(e.kind)) for(const p of people) if(p.role==='admin') targets.add(p.id);
  if(!t.assignee_id && routing.hr_visible) for(const p of people) if(p.role==='hr') targets.add(p.id);
  if(!t.assignee_id && t.team_id) for(const p of people) if(p.teams.includes(t.team_id) && p.role==='hr') targets.add(p.id);
  if(/reply|status|resolved|closed|reopened/i.test(e.kind)) for(const w of (await c.query('SELECT user_id FROM ticket_watchers WHERE ticket_id=$1',[e.entity_id])).rows) targets.add(w.user_id);
 } else { targets.add(t.user_id); if(e.kind==='New request submitted') for(const p of people) if(p.role==='admin'||(p.role==='hr'&&['hr','both'].includes(t.send_to))) targets.add(p.id); }
 const seenEmail=new Set<string>();
 for(const u of people) {
  if(!targets.has(u.id)||u.id===e.actor||u.notif_prefs?.email===false||!validEmail(u.email)) continue;
  if(seenEmail.has(u.email.toLowerCase()))continue; seenEmail.add(u.email.toLowerCase());
  const full=await authorized(e,u); const previous=e.previous_assignee===u.id && t.assignee_id!==u.id;
  // Non-visible department/team lead gets a generic action alert, never ticket content. Former assignee gets a generic reassignment notice.
  if(!full && !previous && e.entity_type!=='ticket') continue;
  let subject='[Barid-IN] '+e.kind; let text=`Dear ${u.name},\n\nA workflow update requires review by authorized staff.`; let url='';
  if(previous&&!full) { subject='[Barid-IN] Ticket assignment changed'; text=`Dear ${u.name},\n\nA ticket previously assigned to you is no longer assigned to you.`; }
  if(full && e.entity_type==='ticket') {
   const department=(await c.query('SELECT name FROM departments WHERE id=$1 AND company_id=$2',[t.department_id,e.company_id])).rows[0]?.name;
   subject+=` – Ticket ID: #${t.ticket_no}`;
   text=`Dear ${u.name},\n\n${e.kind==='New Ticket Assigned'&&t.assignee_id===u.id?'A new ticket has been assigned to you through the Barid-IN Ticketing System.':e.kind+' through the Barid-IN Ticketing System.'}\n\nTicket Details:\nTicket ID: ${t.ticket_no}\nTicket Title: ${t.subject}\nRaised By: ${names(t.requester_id)}\nDepartment: ${department||'—'}\nAssigned To: ${names(t.assignee_id)}\nPriority: ${t.priority}\nStatus: ${t.status}\nCreated Date: ${t.created_at}\nDue Date: ${t.resolution_due||'—'}\nDescription: ${t.description}\n\nPlease review the ticket and take the necessary action.`;
   url=ticketUrl(u,e.entity_id);
  } else if(full) { subject+=` – ${t.request_no}`; text=`Dear ${u.name},\n\n${e.kind}.\nRequest ID: ${t.request_no}\nTitle: ${t.title}\nStatus: ${t.status}\nPlease sign in to Barid-IN to review.`; }
  text+='\n\nRegards,\nBarid-IN Ticketing System\n\nThis is an automated email notification.';
  const html=branded(escapeHtml(text).replace(/\n/g,'<br>')+(url?`<p><a style="background:#00183f;color:white;padding:12px 20px;border-radius:5px;text-decoration:none" href="${escapeHtml(url)}">View Ticket</a></p>`:''));
  await c.query(`INSERT INTO mail_jobs(company_id,event_id,user_id,to_email,subject,body,html) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,[e.company_id,e.id,u.id,u.email,subject,text+(url?'\nView Ticket: '+url:''),html]);
 }
 await c.query('UPDATE mail_events SET processed_at=now() WHERE id=$1',[e.id]);
}
export async function queueDeadlines() {
 await query(`INSERT INTO mail_events(company_id,entity_type,entity_id,kind,snapshot,dedupe_key)
 SELECT company_id,'ticket',id,CASE WHEN due<now() THEN 'Ticket overdue ('||deadline_type||')' ELSE 'Ticket approaching deadline ('||deadline_type||')' END,to_jsonb(t)-'due'-'deadline_type',
 'deadline:'||id||':'||deadline_type||':'||extract(epoch from due)::text||':'||CASE WHEN due<now() THEN 'overdue' ELSE 'approaching' END
 FROM (SELECT tickets.*,d.due,d.deadline_type FROM tickets CROSS JOIN LATERAL (VALUES (CASE WHEN first_response_at IS NULL THEN first_response_due END,'first_response'),(resolution_due,'resolution')) d(due,deadline_type) WHERE status NOT IN ('resolved','closed','cancelled')) t
 WHERE due<=now()+interval '24 hours' ON CONFLICT DO NOTHING`);
}
let running=false; let deadlineAt=0;
export async function mailTick() {
 if(running)return; running=true;
 // Session advisory lock ensures a single SMTP sender across API replicas. A separate DB connection is used for queries.
 let lock:PoolClient|undefined;
 try {
  lock=await pool.connect(); if(!(await lock.query('SELECT pg_try_advisory_lock(8202728) AS ok')).rows[0].ok)return;
  if(Date.now()>deadlineAt) { await queueDeadlines(); deadlineAt=Date.now()+60000; }
  let eventId:string|undefined;
  try { await withTransaction(async c=>{ const e=(await c.query('SELECT * FROM mail_events WHERE processed_at IS NULL AND next_attempt<=now() ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED')).rows[0]; if(e){eventId=e.id;await expand(c,e);} }); } catch(err) { if(eventId)await query(`UPDATE mail_events SET attempts=attempts+1,next_attempt=now()+interval '5 minutes',error='Event expansion failed; check server logs' WHERE id=$1`,[eventId]); console.error('Mail event expansion failed'); }
  if(!process.env.SMTP_HOST||!process.env.SMTP_USER||!process.env.SMTP_PASSWORD)return;
  const j=(await query<any>(`UPDATE mail_jobs SET status='sending',attempts=attempts+1,next_attempt=now()+interval '5 minutes' WHERE id=(SELECT id FROM mail_jobs WHERE status IN ('pending','sending') AND next_attempt<=now() ORDER BY next_attempt,created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`))[0];
  if(!j)return;
  let result:{ok:boolean;messageId?:string;error?:string};
  const u=(await query<any>(directorySQL+' AND u.id=$2',[j.company_id,j.user_id]))[0];
  let allowed=!!u && validEmail(u.email) && u.email.toLowerCase()===j.to_email.toLowerCase();
  if(j.event_id && allowed) {
   const e=(await query<any>('SELECT * FROM mail_events WHERE id=$1',[j.event_id]))[0];
   allowed=u.notif_prefs?.email!==false;
   if(allowed && !(await authorized(e,u))) {
    // Access can change between queueing and SMTP. Send only a generic message to the intended recipient, without details or link.
    j.subject='[Barid-IN] Workflow update'; j.body='A workflow update requires review by authorized staff. Sign in to Barid-IN for items you may access.'; j.html=branded(escapeHtml(j.body));
   }
  }
  if(!allowed) result={ok:false,error:'Recipient inactive, address changed or notification preference disabled'};
  else { const attachments=j.campaign_id?await query<any>('SELECT filename,content,mime_type AS "contentType" FROM mail_attachments WHERE campaign_id=$1',[j.campaign_id]):[];
   result=await sendEmail({to:j.to_email,recipientType:j.recipient_type,subject:j.subject,text:j.body,html:j.html||undefined,attachments,messageId:`<${j.id}@barid-in.local>`}); }
  const status=result.ok?'sent':(!allowed||j.attempts>=5?'failed':'pending'); const error=result.ok?null:(!allowed?'Recipient inactive, address changed or preference disabled':/login|credentials|password/i.test(result.error||'')?'SMTP authentication failed':'SMTP delivery attempt failed; check provider logs');
  await withTransaction(async c=>{ await c.query(`UPDATE mail_jobs SET status=$2,error=$3,message_id=$4,sent_at=CASE WHEN $2='sent' THEN now() ELSE NULL END,next_attempt=now()+make_interval(secs=>$5) WHERE id=$1`,[j.id,status,error,result.messageId||null,Math.min(3600,30*2**j.attempts)]); await c.query('INSERT INTO mail_attempts(job_id,status,error) VALUES($1,$2,$3)',[j.id,status,error]); });
 } finally { try { if(lock){try{await lock.query('SELECT pg_advisory_unlock(8202728)');}finally{lock.release();}} } finally { running=false; } }
}
export function startMailQueue(){ const tick=()=>mailTick().catch(e=>console.error('Mail queue error',e?.code||e?.name)); setTimeout(tick,1000); setInterval(tick,Math.max(1000,Number(process.env.MAIL_INTERVAL_MS)||3000)).unref(); }
