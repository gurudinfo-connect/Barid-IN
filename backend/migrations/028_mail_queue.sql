-- Additive migration; existing ticket, user and email_log records remain untouched.
ALTER TABLE departments ADD COLUMN IF NOT EXISTS head_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE TABLE mail_templates (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
 name TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL
);
INSERT INTO mail_templates(name,subject,body) VALUES
 ('General announcement','Company announcement',E'Dear colleague,\n\nPlease review the following update.\n\nRegards,\nBarid-IN'),
 ('Action required','Action required',E'Dear colleague,\n\n**Action required:** Please review this update.\n\nRegards,\nBarid-IN');
CREATE TABLE mail_campaigns (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id UUID NOT NULL REFERENCES companies(id),
 created_by UUID NOT NULL REFERENCES users(id), request_key UUID NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(company_id,created_by,request_key)
);
CREATE TABLE mail_attachments (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id UUID NOT NULL REFERENCES mail_campaigns(id) ON DELETE CASCADE,
 filename TEXT NOT NULL, mime_type TEXT NOT NULL, content BYTEA NOT NULL
);
CREATE TABLE mail_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id UUID NOT NULL REFERENCES companies(id),
 entity_type TEXT NOT NULL, entity_id UUID NOT NULL, kind TEXT NOT NULL, snapshot JSONB NOT NULL,
 previous_assignee UUID, actor UUID, dedupe_key TEXT UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), processed_at TIMESTAMPTZ, attempts INT NOT NULL DEFAULT 0, next_attempt TIMESTAMPTZ NOT NULL DEFAULT now(), error TEXT
);
CREATE INDEX mail_events_pending ON mail_events(created_at) WHERE processed_at IS NULL;
CREATE TABLE mail_jobs (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id UUID NOT NULL REFERENCES companies(id),
 campaign_id UUID REFERENCES mail_campaigns(id), event_id UUID REFERENCES mail_events(id),
 user_id UUID NOT NULL REFERENCES users(id), recipient_type TEXT NOT NULL DEFAULT 'to' CHECK(recipient_type IN ('to','cc','bcc')),
 to_email TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, html TEXT,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),
 attempts INT NOT NULL DEFAULT 0, next_attempt TIMESTAMPTZ NOT NULL DEFAULT now(),
 error TEXT, message_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ,
 UNIQUE(campaign_id,user_id), UNIQUE(event_id,user_id)
);
CREATE INDEX mail_jobs_pending ON mail_jobs(next_attempt) WHERE status IN ('pending','sending');
CREATE INDEX mail_jobs_company ON mail_jobs(company_id,created_at DESC);
CREATE TABLE mail_attempts (
 id BIGSERIAL PRIMARY KEY, job_id UUID NOT NULL REFERENCES mail_jobs(id), status TEXT NOT NULL, error TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), actor UUID REFERENCES users(id)
);
CREATE FUNCTION barid_mail_ticket_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k TEXT; previous UUID;
BEGIN
 IF TG_OP='INSERT' THEN k := CASE WHEN NEW.assignee_id IS NULL THEN 'New ticket created' ELSE 'New Ticket Assigned' END;
 ELSE
  previous := OLD.assignee_id;
  k := concat_ws(' / ',
   CASE WHEN NEW.assignee_id IS DISTINCT FROM OLD.assignee_id OR NEW.team_id IS DISTINCT FROM OLD.team_id THEN CASE WHEN OLD.assignee_id IS NOT NULL OR OLD.team_id IS NOT NULL THEN 'Ticket reassigned' ELSE 'Ticket assigned' END END,
   CASE WHEN NEW.status IS DISTINCT FROM OLD.status THEN CASE WHEN NEW.status='resolved' THEN 'Ticket resolved' WHEN NEW.status='closed' THEN 'Ticket closed' WHEN OLD.status IN ('resolved','closed') THEN 'Ticket reopened' ELSE 'Ticket status updated' END END,
   CASE WHEN NEW.priority IS DISTINCT FROM OLD.priority THEN 'Ticket priority changed' END,
   CASE WHEN NEW.progress IS DISTINCT FROM OLD.progress AND NEW.status IS NOT DISTINCT FROM OLD.status THEN 'Ticket progress updated' END,
   CASE WHEN NEW.acceptance IS DISTINCT FROM OLD.acceptance AND NEW.acceptance IN ('accepted','declined') THEN CASE WHEN NEW.acceptance='accepted' THEN 'Ticket accepted' ELSE 'Ticket declined' END END,
   CASE WHEN NEW.is_escalated AND (NOT OLD.is_escalated OR NEW.escalated_at IS DISTINCT FROM OLD.escalated_at) THEN 'Ticket escalated' END);
 END IF;
 IF k IS NOT NULL AND k<>'' THEN INSERT INTO mail_events(company_id,entity_type,entity_id,kind,snapshot,previous_assignee) VALUES(NEW.company_id,'ticket',NEW.id,k,to_jsonb(NEW),previous); END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Barid-IN ticket mail capture failed: %', SQLSTATE; RETURN NEW;
END $$;
CREATE TRIGGER barid_mail_ticket AFTER INSERT OR UPDATE ON tickets FOR EACH ROW EXECUTE FUNCTION barid_mail_ticket_event();
CREATE FUNCTION barid_mail_comment_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- Never email internal notes; the existing in-app notification is preserved.
 IF NOT NEW.is_internal THEN
  INSERT INTO mail_events(company_id,entity_type,entity_id,kind,snapshot,actor,dedupe_key)
  SELECT company_id,'ticket',id,'New ticket reply',to_jsonb(t),NEW.author_id,'comment:'||NEW.id FROM tickets t WHERE id=NEW.ticket_id ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Barid-IN comment mail capture failed: %', SQLSTATE; RETURN NEW;
END $$;
CREATE TRIGGER barid_mail_comment AFTER INSERT ON ticket_comments FOR EACH ROW EXECUTE FUNCTION barid_mail_comment_event();
CREATE FUNCTION barid_mail_request_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k TEXT;
BEGIN
 IF TG_OP='INSERT' THEN k:='New request submitted'; ELSIF NEW.status IS DISTINCT FROM OLD.status THEN k:='Request '||NEW.status; ELSE RETURN NEW; END IF;
 INSERT INTO mail_events(company_id,entity_type,entity_id,kind,snapshot) VALUES(NEW.company_id,'employee_request',NEW.id,k,to_jsonb(NEW)); RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Barid-IN request mail capture failed: %', SQLSTATE; RETURN NEW;
END $$;
CREATE TRIGGER barid_mail_request AFTER INSERT OR UPDATE ON employee_requests FOR EACH ROW EXECUTE FUNCTION barid_mail_request_event();
