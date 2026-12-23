-- Licence and trial state for this installation. One row (id = 1). Filled from the Barid-IN licence server.
CREATE TABLE IF NOT EXISTS app_license (
  id           int PRIMARY KEY CHECK (id = 1),
  instance_id  text NOT NULL,                 -- random id for this installation, sent to the licence server
  licence_key  text,                          -- BIN-XXXX-XXXX-XXXX-XXXX once purchased
  state        text NOT NULL DEFAULT 'unknown',
  plan         text,                          -- basic | mid | advanced
  plan_name    text,
  expires_at   timestamptz,
  checked_at   timestamptz,                   -- last successful check with the licence server
  created_at   timestamptz NOT NULL DEFAULT now()
);
