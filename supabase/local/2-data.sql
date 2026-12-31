-- Local test database only. Never run this against the hosted project.
UPDATE auth.users SET email = lower(email);

INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
SELECT id::text, id, jsonb_build_object('sub', id::text, 'email', email), 'email', now(), now(), now()
FROM auth.users;

INSERT INTO travel_posts (type, title, location, date, rating, tags, summary, body) VALUES
  ('hike', 'Sample Ridge Trail', 'Example Park', '2026-06-01', 4.5, '{sample}', 'A made-up hike for local testing.', 'Nothing here is real.');
