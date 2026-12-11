-- Отчёт по обзвону в группу (топик) Telegram: куда отправлять и нужно ли каждый день. Всегда одна строка.
-- thread_id пустой — общий топик (General, №1 в ссылке t.me/c/…/1): Telegram не принимает для него номер.
-- link_code — одноразовый код для команды /report в группе.
--
-- Откат:
--   DROP TABLE IF EXISTS call_report_settings;

CREATE TABLE IF NOT EXISTS call_report_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  chat_id bigint,
  thread_id bigint,
  chat_title text,
  daily boolean NOT NULL DEFAULT false,
  send_at text NOT NULL DEFAULT '18:00' CHECK (send_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  last_sent_on date NOT NULL DEFAULT '2000-01-01',
  link_code text,
  link_code_expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO call_report_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
