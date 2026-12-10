-- Заявки с сайта: внешний сайт присылает их на POST /api/leads с токеном, менеджеры видят в CRM → «Заявки».
-- api_tokens хранит только sha256 токена: сам токен показывается один раз, при выдаче.
-- Отозвать токен: UPDATE api_tokens SET revoked_at = now() WHERE name = '…';
--
-- Откат:
--   DROP TABLE IF EXISTS site_leads;
--   DROP TABLE IF EXISTS api_tokens;

CREATE TABLE IF NOT EXISTS api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  scope text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE IF NOT EXISTS site_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'work', 'done', 'declined')),
  note text,
  participant_id uuid REFERENCES participants(id) ON DELETE SET NULL,
  handled_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  handled_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS site_leads_created_idx ON site_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS site_leads_status_idx ON site_leads (status);
