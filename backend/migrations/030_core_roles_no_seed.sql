-- Minimal role bootstrap; NO company, user, ticket, or sample content is inserted.
-- Allows private company provisioning after schema migration on a fresh DB.
-- Never overwrite role permissions previously configured by an administrator.
INSERT INTO roles (name, permissions) VALUES
  ('admin', '["*"]'::jsonb),
  ('hr', '["tickets.manage.hr","people.view","requests.decide","projects.view","reports.view"]'::jsonb),
  ('employee', '["tickets.create","tickets.view.own","tasks.own","projects.view.own"]'::jsonb)
ON CONFLICT (name) DO NOTHING;
