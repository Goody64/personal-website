-- Copies the old life log into `entries` and proves that nothing was lost.
-- This file only creates the tools, in a private schema. Then:
--   SELECT * FROM life_import.problems;     entries that need a decision first
--   SELECT life_import.run();               copies all accounts, or changes nothing
--   SELECT * FROM life_import.differences;  empty when old and new match
-- The old rows are only read.
DROP SCHEMA IF EXISTS life_import CASCADE;
CREATE SCHEMA life_import;

-- title_field becomes the title and leaves the details. If it is blank it stays in
-- the details and the title is the first fallback that has text, then the name.
CREATE TABLE life_import.activities (
  type text PRIMARY KEY, name text NOT NULL, title_field text, fallbacks text[] NOT NULL DEFAULT '{}'
);
INSERT INTO life_import.activities VALUES
  ('tv', 'TV Show', 'show', '{}'),
  ('movie', 'Movie', 'title', '{}'),
  ('game', 'Gaming', 'game', '{}'),
  ('golf', 'Golf', 'course', '{}'),
  ('climbing', 'Climbing', 'location', '{}'),
  ('workout', 'Workout', 'type', '{}'),
  ('run', 'Run', NULL, '{}'),
  ('purchase', 'Purchase', 'item', '{}'),
  ('meal', 'Meal', 'description', '{restaurant,meal}'),
  ('book', 'Reading', 'title', '{}'),
  ('social', 'Social', 'people', '{activity}'),
  ('health', 'Health', 'metric', '{}'),
  ('sports', 'Sports', 'event', '{sport}'),
  ('event', 'Event', 'title', '{}'),
  ('note', 'Note', 'title', '{}'),
  ('work', 'Work', 'title', '{project,subtype}');

CREATE FUNCTION life_import.notes_field(type text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT CASE type WHEN 'note' THEN 'content' ELSE 'notes' END $$;

CREATE FUNCTION life_import.blank_title(kind text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT jsonb_build_object(title_field, '') FROM life_import.activities
    WHERE type = kind AND title_field IS NOT NULL), '{}')
$$;

-- The text in a field, or null when it is missing, blank or not text.
CREATE FUNCTION life_import.words(data jsonb, field text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(data -> field) = 'string' AND data ->> field ~ '[^[:space:]\u00a0]'
    THEN data ->> field END
$$;

CREATE FUNCTION life_import.clock(data jsonb) RETURNS time
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN data ->> 'time' ~ '^([01]\d|2[0-3]):[0-5]\d$' THEN (data ->> 'time')::time END
$$;

CREATE VIEW life_import.old AS
SELECT u.user_id, e.entry, e.entry ->> 'id' AS id, e.entry ->> 'type' AS type
FROM public.user_data u
CROSS JOIN LATERAL jsonb_array_elements(
  CASE jsonb_typeof(u.data) WHEN 'array' THEN u.data ELSE '[]' END) e (entry)
WHERE u.domain = 'lifeLog';

CREATE VIEW life_import.problems AS
SELECT user_id, 'not a list' AS problem, data AS entry FROM public.user_data
WHERE domain = 'lifeLog' AND jsonb_typeof(data) <> 'array' AND data <> '{}'
UNION ALL
SELECT o.user_id, p.problem, o.entry
FROM (SELECT *, count(*) OVER (PARTITION BY user_id, id) AS copies FROM life_import.old) o
CROSS JOIN LATERAL (VALUES
  ('no id', coalesce(o.id, '') = ''),
  ('bad id', coalesce(jsonb_typeof(o.entry -> 'id'), 'string') NOT IN ('string', 'null')),
  ('repeated id', o.id <> '' AND o.copies > 1),
  ('unknown activity', NOT EXISTS (SELECT FROM life_import.activities a WHERE a.type = o.type)),
  ('bad date', NOT coalesce(o.entry ->> 'date' ~ '^\d{4}-\d\d-\d\d$'
    AND pg_input_is_valid(o.entry ->> 'date', 'date'), false)),
  ('no details', jsonb_typeof(o.entry -> 'data') IS DISTINCT FROM 'object'),
  ('bad saved time', jsonb_typeof(o.entry -> 'createdAt') IS DISTINCT FROM 'number'
    OR coalesce(jsonb_typeof(o.entry -> 'updatedAt'), 'number') <> 'number')
) p (problem, found)
WHERE p.found;

-- Turns a new row back into an old entry. Also what a rollback needs.
CREATE FUNCTION life_import.rebuild(e public.entries) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', coalesce(e.old_id, e.id::text),
    'type', e.type,
    'date', to_char(e.date, 'YYYY-MM-DD'),
    'createdAt', round(extract(epoch FROM e.created_at) * 1000)::bigint,
    'updatedAt', round(extract(epoch FROM e.updated_at) * 1000)::bigint,
    'data', e.details
      || CASE WHEN a.title_field IS NULL OR e.details ? a.title_field THEN '{}'
           ELSE jsonb_build_object(a.title_field, e.title) END
      || CASE WHEN e.notes = '' THEN '{}'
           ELSE jsonb_build_object(life_import.notes_field(e.type), e.notes) END
      || CASE WHEN e.start_time IS NULL THEN '{}'
           ELSE jsonb_build_object('time', to_char(e.start_time, 'HH24:MI')) END)
  FROM (SELECT) one LEFT JOIN life_import.activities a ON a.type = e.type
$$;

-- An old entry with the differences that do not matter evened out: blank notes and
-- times are left out, a missing title field is blank, and an entry that was never
-- changed counts as changed when it was created.
CREATE FUNCTION life_import.tidy(entry jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT entry || jsonb_build_object(
    'updatedAt', coalesce(entry -> 'updatedAt', entry -> 'createdAt'),
    'data', (f.blank_title || (entry -> 'data')) - ARRAY[
      CASE WHEN entry -> 'data' -> f.notes = '""' THEN f.notes END,
      CASE WHEN entry -> 'data' -> 'time' = '""' THEN 'time' END])
  FROM (SELECT life_import.notes_field(entry ->> 'type') AS notes,
    life_import.blank_title(entry ->> 'type') AS blank_title) f
$$;

CREATE VIEW life_import.differences AS
SELECT user_id, id,
  CASE WHEN n.entry IS NULL THEN 'missing' WHEN o.entry IS NULL THEN 'extra' ELSE 'changed' END
    AS difference,
  o.entry AS old_entry, n.entry AS new_entry
FROM (SELECT user_id, id, life_import.tidy(entry) AS entry FROM life_import.old) o
FULL JOIN (
  SELECT e.user_id, coalesce(e.old_id, e.id::text) AS id, life_import.rebuild(e) AS entry
  FROM public.entries e
) n USING (user_id, id)
WHERE o.entry IS DISTINCT FROM n.entry;

CREATE FUNCTION life_import.run() RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  found bigint;
  examples text;
  copied bigint;
BEGIN
  -- After a rename, rebuild() still reads the old table and would check the wrong rows.
  IF (SELECT proargtypes[0] FROM pg_proc WHERE oid = 'life_import.rebuild'::regproc)
    <> 'public.entries'::regtype THEN
    RAISE EXCEPTION 'The entries table was replaced. Load this file again first.';
  END IF;

  -- Nothing may save to either table until the copy has been compared.
  LOCK TABLE public.user_data, public.entries IN SHARE ROW EXCLUSIVE MODE;

  IF EXISTS (SELECT FROM public.entries) THEN
    RAISE EXCEPTION 'The entries table is not empty. Copy its rows to another table, then empty it.';
  END IF;
  SELECT count(*) INTO found FROM life_import.problems;
  IF found > 0 THEN
    RAISE EXCEPTION '% old entries need a decision. See life_import.problems.', found;
  END IF;

  INSERT INTO public.entries
    (user_id, old_id, type, date, start_time, title, notes, details, created_at, updated_at)
  SELECT o.user_id, o.id, o.type, (o.entry ->> 'date')::date, v.start_time,
    coalesce(v.title, (
      SELECT life_import.words(v.data, f.field)
      FROM unnest(a.fallbacks) WITH ORDINALITY f (field, place)
      WHERE life_import.words(v.data, f.field) IS NOT NULL ORDER BY f.place LIMIT 1
    ), a.name),
    CASE WHEN v.has_notes THEN v.data ->> v.notes_field ELSE '' END,
    (life_import.blank_title(o.type) || v.data) - ARRAY[
      CASE WHEN v.title IS NOT NULL THEN a.title_field END,
      CASE WHEN v.has_notes THEN v.notes_field END,
      CASE WHEN v.start_time IS NOT NULL OR v.data ->> 'time' = '' THEN 'time' END],
    to_timestamp((o.entry ->> 'createdAt')::numeric / 1000),
    to_timestamp(coalesce(o.entry ->> 'updatedAt', o.entry ->> 'createdAt')::numeric / 1000)
  FROM life_import.old o
  JOIN life_import.activities a USING (type)
  CROSS JOIN LATERAL (SELECT
    o.entry -> 'data' AS data,
    life_import.words(o.entry -> 'data', a.title_field) AS title,
    life_import.clock(o.entry -> 'data') AS start_time,
    life_import.notes_field(o.type) AS notes_field,
    jsonb_typeof(o.entry -> 'data' -> life_import.notes_field(o.type)) IS NOT DISTINCT FROM 'string'
      AS has_notes) v;
  GET DIAGNOSTICS copied = ROW_COUNT;

  SELECT count(*), string_agg(id || ' (' || difference || ')', ', ') FILTER (WHERE place <= 5)
  INTO found, examples
  FROM (SELECT *, row_number() OVER (ORDER BY id) AS place FROM life_import.differences) d;
  IF found > 0 THEN
    RAISE EXCEPTION '% entries do not match, so nothing was copied: %', found, examples;
  END IF;
  RETURN copied;
END $$;
