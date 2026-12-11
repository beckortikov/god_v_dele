-- «Отчёт дня» считается сам по этапам и комментариям. В sales_day_reports остаются только
-- ручные правки и комментарий к дню: NULL в числе означает «как посчитала CRM».
--
-- Откат (сначала заполнить пустые числа):
--   ALTER TABLE sales_day_reports ALTER COLUMN messages SET NOT NULL, ALTER COLUMN calls SET NOT NULL, ALTER COLUMN leads SET NOT NULL,
--     ALTER COLUMN prepayments SET NOT NULL, ALTER COLUMN full_payments SET NOT NULL, ALTER COLUMN new_sales SET NOT NULL;

ALTER TABLE sales_day_reports
  ALTER COLUMN messages DROP NOT NULL,
  ALTER COLUMN calls DROP NOT NULL,
  ALTER COLUMN leads DROP NOT NULL,
  ALTER COLUMN prepayments DROP NOT NULL,
  ALTER COLUMN full_payments DROP NOT NULL,
  ALTER COLUMN new_sales DROP NOT NULL;
