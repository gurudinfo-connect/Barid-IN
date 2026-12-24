import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, requireRole, logAudit } from '../lib/auth';
import { bad, forbidden, notFound, parse, pageParams } from '../lib/http';
import { query, withTransaction } from '../db/pool';
import { branded, directorySQL, richHtml, validEmail } from '../lib/mailQueue';
import { requireTier } from '../lib/entitlements';
const router=Router();
const canMail=(u:any)=>u.role==='admin'||u.permissions?.includes('mail.send');
router.get('/capability',requireAuth,(req,res)=>res.json({allowed:canMail(req.user!)}));
// Capability is still visible for the locked menu; sending, lists and delivery tracking are paid features.
router.use(requireAuth, requireTier('advanced'));
const mailAccess:import('express').RequestHandler=(req,_res,next)=>{if(!canMail(req.user!))throw forbidden('Bulk mailing permission required');next();};
router.get('/recipients',requireAuth,mailAccess,async(req,res)=>{
 const people=await query<any>(directorySQL+' ORDER BY u.name',[req.user!.company_id]);
 res.json({data:people.filter(p=>validEmail(p.email)).map(({permissions,notif_prefs,...p})=>p)});
});
router.get('/templates',requireAuth,mailAccess,async(req,res)=>res.json({data:await query('SELECT id,name,subject,body FROM mail_templates WHERE company_id IS NULL OR company_id=$1 ORDER BY name',[req.user!.company_id])}));
const files=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:3,fields:5,fieldSize:128*1024}}).array('files',3);
const schema=z.object({requestKey:z.string().guid(),subject:z.string().trim().min(1).max(200).refine(s=>!/[\r\n]/.test(s),'Invalid subject'),body:z.string().trim().min(1).max(30000),to:z.array(z.string().guid()).max(2000),cc:z.array(z.string().guid()).max(2000),bcc:z.array(z.string().guid()).max(2000)});
function allowedAttachment(f:Express.Multer.File){ const n=f.originalname.toLowerCase(); const b=f.buffer;
 return (n.endsWith('.pdf')&&f.mimetype==='application/pdf'&&b.subarray(0,5).toString()==='%PDF-') || (n.endsWith('.png')&&f.mimetype==='image/png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) || (/\.jpe?g$/.test(n)&&f.mimetype==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255) || (n.endsWith('.txt')&&f.mimetype==='text/plain'&&!b.includes(0)&&!b.toString('utf8').includes('\ufffd'));
}
router.post('/campaigns',requireAuth,mailAccess,files,async(req,res)=>{
 const u=req.user!; let raw:any; try{raw=JSON.parse(req.body.payload);}catch{throw bad('Invalid campaign payload');} const d=parse(schema,raw);
 const attachments=(req.files||[]) as Express.Multer.File[]; if(attachments.some(f=>!allowedAttachment(f)))throw bad('Only valid PDF, PNG, JPEG and UTF-8 text attachments are permitted');
 const selections=new Map<string,'to'|'cc'|'bcc'>(); for(const k of ['to','cc','bcc'] as const) for(const id of d[k])if(!selections.has(id))selections.set(id,k);
 if(!selections.size||selections.size>2000)throw bad('Select 1–2000 recipients');
 const result=await withTransaction(async c=>{
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[u.company_id+':mail:'+u.id]);
  const old=(await c.query('SELECT id FROM mail_campaigns WHERE company_id=$1 AND created_by=$2 AND request_key=$3',[u.company_id,u.id,d.requestKey])).rows[0]; if(old)return {id:old.id,duplicate:true};
  const count=(await c.query(`SELECT count(*)::int AS n FROM mail_campaigns WHERE company_id=$1 AND created_by=$2 AND created_at>now()-interval '1 hour'`,[u.company_id,u.id])).rows[0].n;
  if(count>=10)throw bad('Campaign limit reached: 10 per hour');
  const people=(await c.query(directorySQL+' AND u.id=ANY($2::uuid[])',[u.company_id,[...selections.keys()]])).rows;
  if(people.length!==selections.size||people.some(p=>!validEmail(p.email)))throw bad('One or more recipients are not active authorized users');
  const campaign=(await c.query('INSERT INTO mail_campaigns(company_id,created_by,request_key,subject,body) VALUES($1,$2,$3,$4,$5) RETURNING id',[u.company_id,u.id,d.requestKey,d.subject,d.body])).rows[0];
  for(const f of attachments)await c.query('INSERT INTO mail_attachments(campaign_id,filename,mime_type,content) VALUES($1,$2,$3,$4)',[campaign.id,f.originalname.replace(/[\\/\r\n\x00-\x1f]/g,'_').slice(0,180),f.mimetype,f.buffer]);
  const seen=new Set<string>(); for(const p of people){const email=p.email.toLowerCase();if(seen.has(email))continue;seen.add(email);await c.query(`INSERT INTO mail_jobs(company_id,campaign_id,user_id,recipient_type,to_email,subject,body,html) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[u.company_id,campaign.id,p.id,selections.get(p.id),p.email,d.subject,d.body,branded(richHtml(d.body))]);}
  await c.query(`INSERT INTO audit_logs(company_id,user_id,action,entity_type,entity_id,description,module) VALUES($1,$2,'create','mail_campaign',$3,$4,'mail')`,[u.company_id,u.id,campaign.id,`Queued campaign for ${seen.size} recipients`]);
  return {id:campaign.id,queued:seen.size};
 });res.status(202).json(result);
});
router.get('/dashboard',requireAuth,mailAccess,async(req,res)=>{
 const u=req.user!; const args:any[]=[u.company_id]; const cond=['j.company_id=$1'];
 // Non-admin senders see their own campaigns only, never automated ticket mail or other campaigns.
 if(u.role!=='admin'){args.push(u.id);cond.push(`c.created_by=$${args.length}`);}
 if(req.query.status){const s=parse(z.enum(['pending','sending','sent','failed']),req.query.status);args.push(s);cond.push(`j.status=$${args.length}`);}
 if(req.query.q){args.push('%'+String(req.query.q).slice(0,150)+'%');cond.push(`(j.subject ILIKE $${args.length} OR j.to_email ILIKE $${args.length})`);}
 for(const k of ['from','to'])if(req.query[k]){const s=parse(z.string().regex(/^\d{4}-\d{2}-\d{2}$/),req.query[k]);if(!Number.isFinite(Date.parse(s)))throw bad('Invalid date');args.push(s);cond.push(k==='from'?`j.created_at >= $${args.length}::date`:`j.created_at < $${args.length}::date + interval '1 day'`);}
 const where=cond.join(' AND '), from=`FROM mail_jobs j LEFT JOIN mail_campaigns c ON c.id=j.campaign_id WHERE ${where}`; const {page,pageSize,offset}=pageParams(req.query);
 const stats=(await query<any>(`SELECT count(*)::int AS total,count(*) FILTER(WHERE j.status='sent')::int AS sent,count(*) FILTER(WHERE j.status='failed')::int AS failed,count(*) FILTER(WHERE j.status IN ('pending','sending'))::int AS pending,count(DISTINCT j.campaign_id)::int AS campaigns,count(*) FILTER(WHERE j.event_id IS NOT NULL)::int AS automated ${from}`,args))[0];
 const data=await query(`SELECT j.id,j.to_email,j.recipient_type,j.subject,j.status,j.attempts,j.error,j.created_at,j.sent_at,j.campaign_id,j.event_id ${from} ORDER BY j.created_at DESC LIMIT ${pageSize} OFFSET ${offset}`,args);
 res.json({stats,data,page,pageSize,smtpConfigured:!!(process.env.SMTP_HOST&&process.env.SMTP_USER&&process.env.SMTP_PASSWORD)});
});
router.post('/jobs/:id/retry',requireAuth,mailAccess,async(req,res)=>{
 const u=req.user!; const id=parse(z.string().guid(),req.params.id);
 await withTransaction(async c=>{
  const j=(await c.query(`UPDATE mail_jobs j SET status='pending',attempts=0,error=NULL,next_attempt=now() WHERE j.id=$1 AND j.company_id=$2 AND j.status='failed' AND ($3::boolean OR EXISTS(SELECT 1 FROM mail_campaigns m WHERE m.id=j.campaign_id AND m.created_by=$4)) RETURNING j.id`,[id,u.company_id,u.role==='admin',u.id])).rows[0];if(!j)throw notFound('Failed email not found');
  await c.query(`INSERT INTO mail_attempts(job_id,status,actor) VALUES($1,'manual_retry',$2)`,[id,u.id]);
  await c.query(`INSERT INTO audit_logs(company_id,user_id,action,entity_type,entity_id,description,module) VALUES($1,$2,'retry','mail_job',$3,'Manual email retry','mail')`,[u.company_id,u.id,id]);
 });res.json({ok:true});
});
router.get('/departments',requireAuth,mailAccess,requireRole('admin'),async(req,res)=>res.json({data:await query('SELECT id,name,head_id FROM departments WHERE company_id=$1 ORDER BY name',[req.user!.company_id])}));
router.patch('/departments/:id/head',requireAuth,mailAccess,requireRole('admin'),async(req,res)=>{
 const u=req.user!,id=parse(z.string().guid(),req.params.id),head=parse(z.string().guid().nullable(),req.body.head_id);
 if(head&&!(await query(directorySQL+' AND u.id=$2 AND u.department_id=$3',[u.company_id,head,id])).length)throw bad('Choose an active member of the department');
 const r=await query('UPDATE departments SET head_id=$3 WHERE id=$1 AND company_id=$2 RETURNING id',[id,u.company_id,head]);if(!r.length)throw notFound();
 await logAudit({company_id:u.company_id,user_id:u.id,action:'update',entity_type:'department',entity_id:id,new_value:{head_id:head},module:'mail'});res.json({ok:true});
});
export default router;
