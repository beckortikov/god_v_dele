-- Закреплённые файлы в профиле участника: шаблоны и материалы, которые школа прикрепляет
-- из раздела «Участники → Файлы участникам». Файл виден всем участникам, одному потоку
-- или одной группе потока. Сами файлы лежат в файловом хранилище (bucket profile-pinned,
-- создаётся при первой загрузке), здесь только их карточки.
-- Только добавляет новую таблицу, существующие данные не меняются. Пока миграция не применена,
-- /api/pinned-files отвечает 503 { error: 'pinned_migration_required' }, раздел показывает подсказку,
-- а в профиле участника блока с файлами просто нет.
--
-- Откат:
--   DROP TABLE IF EXISTS profile_pinned_files;

CREATE TABLE IF NOT EXISTS profile_pinned_files (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL CHECK (length(btrim(title)) > 0),
  description text,
  -- имя объекта в хранилище (files/<file_key>), исходное имя файла и размер в байтах
  file_key    text NOT NULL UNIQUE,
  file_name   text NOT NULL,
  file_size   bigint,
  -- Кому показывать: оба NULL — всем участникам; program_id — всему потоку;
  -- program_id + group_id — только этой группе. Удалили поток или группу — их файлы уходят вместе с ними.
  program_id  uuid REFERENCES programs(id) ON DELETE CASCADE,
  group_id    uuid REFERENCES participant_groups(id) ON DELETE CASCADE,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (group_id IS NULL OR program_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS profile_pinned_files_audience_idx ON profile_pinned_files (program_id, group_id);
