-- Life log v2: one row per thing logged. See docs/life-log-design.md.
CREATE TABLE public.entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type <> ''),
  date date NOT NULL,
  start_time time,
  title text NOT NULL CHECK (title ~ '[^[:space:]\u00a0]'),
  notes text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  old_id text,
  UNIQUE (user_id, old_id)
);

CREATE INDEX entries_by_date ON public.entries (user_id, date) WHERE deleted_at IS NULL;
CREATE INDEX entries_by_type ON public.entries (user_id, type, date) WHERE deleted_at IS NULL;

ALTER TABLE public.entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can read" ON public.entries
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Owners can add" ON public.entries
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Owners can change" ON public.entries
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

-- The app cannot set the owner, the timestamps or the old id, and cannot delete a row.
REVOKE ALL ON public.entries FROM anon, authenticated;
GRANT SELECT ON public.entries TO authenticated;
GRANT INSERT (id, type, date, start_time, title, notes, details) ON public.entries TO authenticated;
GRANT UPDATE (type, date, start_time, title, notes, details, deleted_at) ON public.entries TO authenticated;

-- Every change gets a new updated_at, so an edit made from an older copy can be spotted.
CREATE FUNCTION public.entries_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER entries_changed BEFORE UPDATE ON public.entries
  FOR EACH ROW EXECUTE FUNCTION public.entries_changed();
