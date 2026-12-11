-- Кого не показывать в отчёте по обзвону среди хантеров и в «За сегодня» (id из app_users).
-- Их люди остаются в общих цифрах.
--
-- Откат:
--   ALTER TABLE call_report_settings DROP COLUMN IF EXISTS hidden_user_ids;

ALTER TABLE call_report_settings ADD COLUMN IF NOT EXISTS hidden_user_ids uuid[] NOT NULL DEFAULT '{}';
