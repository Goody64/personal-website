-- Local test database only. Never run this against the hosted project.
UPDATE auth.users SET email = lower(email);

INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
SELECT id::text, id, jsonb_build_object('sub', id::text, 'email', email), 'email', now(), now(), now()
FROM auth.users;

INSERT INTO travel_posts (type, title, location, date, rating, tags, summary, body) VALUES
  ('hike', 'Sample Ridge Trail', 'Example Park', '2026-06-01', 4.5, '{sample}', 'A made-up hike for local testing.', 'Nothing here is real.');

-- Life log and finance data that is entirely made up, but has the same shape and
-- roughly the same size as real use, so slow or broken screens show up locally.
INSERT INTO user_data (user_id, domain, data)
SELECT '11111111-1111-4111-8111-111111111111', 'lifeLog', jsonb_agg(entry ORDER BY day, n)
FROM (
  SELECT n, day, jsonb_build_object(
    'id', 'sample-' || kind || '-' || n,
    'type', kind,
    'date', to_char(day, 'YYYY-MM-DD'),
    'createdAt', (extract(epoch FROM day) * 1000)::bigint,
    'data', CASE kind
      WHEN 'tv' THEN jsonb_build_object('show', 'Sample Show ' || (n / 60 + 1), 'season', (n % 60) / 10 + 1, 'episode', n % 10 + 1, 'repeat', CASE WHEN n % 35 = 0 THEN 1 ELSE 0 END, 'notes', '')
      WHEN 'meal' THEN jsonb_build_object('meal', (ARRAY['Breakfast','Lunch','Dinner','Snack'])[n % 4 + 1], 'description', 'Sample meal ' || n, 'restaurant', CASE WHEN n % 2 = 0 THEN 'Sample Cafe ' || (n % 20) ELSE '' END, 'amount', CASE WHEN n % 3 = 0 THEN 12.5 ELSE 0 END, 'addToFinance', n % 3 = 0, 'notes', '')
      WHEN 'game' THEN jsonb_build_object('game', 'Sample Game ' || (n % 8 + 1), 'duration', 30 + n % 90, 'repeat', 0, 'notes', 'Sample note')
      WHEN 'work' THEN jsonb_build_object('category', 'Personal', 'subtype', 'Building', 'title', 'Sample session ' || n, 'project', 'Sample Project', 'duration', 60, 'notes', '')
      WHEN 'sports' THEN jsonb_build_object('event', 'Sample Match ' || n, 'sport', (ARRAY['Football','Basketball'])[n % 2 + 1], 'venue', 'TV', 'location', 'Home', 'teams', 'Reds vs Blues', 'notes', '')
      WHEN 'purchase' THEN jsonb_build_object('item', 'Sample item ' || n, 'amount', 20 + n, 'store', 'Sample Store', 'addToFinance', true, 'financeCategory', 'Shopping', 'notes', '')
      WHEN 'event' THEN jsonb_build_object('title', 'Sample Event ' || n, 'time', '18:00', 'location', 'Town Hall', 'notes', '')
      WHEN 'movie' THEN jsonb_build_object('title', 'Sample Movie ' || n, 'rating', n % 10 + 1, 'repeat', 0, 'notes', '')
      WHEN 'golf' THEN jsonb_build_object('course', 'Sample Links', 'score', 90 + n, 'holes', '18', 'notes', '')
      WHEN 'climbing' THEN jsonb_build_object('location', 'Sample Gym', 'duration', 90, 'hardestGrade', 'V3', 'notes', '')
      WHEN 'workout' THEN jsonb_build_object('type', 'Sample workout', 'duration', 45, 'notes', '')
      WHEN 'health' THEN jsonb_build_object('metric', 'Weight', 'value', 150, 'notes', '')
      WHEN 'book' THEN jsonb_build_object('title', 'Sample Book', 'pages', 30, 'finished', false, 'repeat', 0, 'notes', '')
    END
  ) AS entry
  FROM (VALUES ('tv', 2150), ('meal', 715), ('game', 190), ('work', 170), ('sports', 100), ('purchase', 75),
               ('event', 50), ('movie', 10), ('golf', 4), ('climbing', 2), ('workout', 1), ('health', 1), ('book', 1)) k(kind, total)
  CROSS JOIN LATERAL generate_series(1, total) n
  CROSS JOIN LATERAL (SELECT current_date - (((total - n) * 330 / total))::int AS day) d
) sample;

INSERT INTO user_data (user_id, domain, data)
SELECT '11111111-1111-4111-8111-111111111111', 'finance', jsonb_build_object(
  'accounts', '[{"id":"sample-checking","name":"Sample Checking","type":"checking","institution":"Sample Bank","currentBalance":1000,"balanceHistory":[],"sortOrder":0},{"id":"sample-card","name":"Sample Card","type":"credit_card","institution":"Sample Bank","currentBalance":-200,"balanceHistory":[],"sortOrder":1}]'::jsonb,
  'recurring', '[]'::jsonb, 'budgets', '{}'::jsonb, 'settings', '{}'::jsonb,
  'transactions', jsonb_agg(jsonb_build_object('id', 'sample-txn-' || n, 'type', 'expense', 'description', 'Sample purchase ' || n, 'amount', 5 + n % 80, 'category', (ARRAY['Food','Shopping','Transport'])[n % 3 + 1], 'date', to_char(current_date - n / 4, 'YYYY-MM-DD'), 'accountId', 'sample-card', 'createdAt', 1767225600000 + n)))
FROM generate_series(1, 1000) n;
