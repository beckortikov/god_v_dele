-- Этап «Частичная оплата» (partial) в воронке приглашённых: между «Поедет» и «Оплатил».
--
-- Откат:
--   UPDATE event_attendees SET funnel_stage = 'paid' WHERE funnel_stage = 'partial';
--   ALTER TABLE event_attendees DROP CONSTRAINT event_attendees_funnel_stage_check;
--   ALTER TABLE event_attendees ADD CONSTRAINT event_attendees_funnel_stage_check CHECK (funnel_stage IN ('new', 'no_answer', 'thinking', 'going', 'paid', 'declined'));

ALTER TABLE event_attendees DROP CONSTRAINT IF EXISTS event_attendees_funnel_stage_check;
ALTER TABLE event_attendees ADD CONSTRAINT event_attendees_funnel_stage_check
  CHECK (funnel_stage IN ('new', 'no_answer', 'thinking', 'going', 'partial', 'paid', 'declined'));
