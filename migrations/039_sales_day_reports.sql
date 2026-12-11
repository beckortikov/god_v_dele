-- «Отчёт дня» отдела продаж: каждый сотрудник раз в день вводит свои числа (вместо Google-таблицы).
-- Один отчёт на человека в день; имя хранится отдельно, чтобы цифры не терялись вместе с учётной записью.
--
-- Откат:
--   DROP TABLE IF EXISTS sales_day_reports;

CREATE TABLE IF NOT EXISTS sales_day_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  user_name text NOT NULL,
  report_date date NOT NULL,
  messages integer NOT NULL CHECK (messages >= 0),
  calls integer NOT NULL CHECK (calls >= 0),
  leads integer NOT NULL CHECK (leads >= 0),
  prepayments integer NOT NULL CHECK (prepayments >= 0),
  full_payments integer NOT NULL CHECK (full_payments >= 0),
  new_sales integer NOT NULL CHECK (new_sales >= 0),
  comment text,
  updated_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, report_date)
);

CREATE INDEX IF NOT EXISTS sales_day_reports_date_idx ON sales_day_reports (report_date);
