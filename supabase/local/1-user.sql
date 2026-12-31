-- Local test database only. Never run this against the hosted project.
-- setup/travel.sql looks up its owner by this placeholder email, so the user is
-- created with it first and 2-data.sql then lowercases it for sign-in.
-- Sign in with: you@example.com / local-test-only
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
) VALUES (
  '00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111111',
  'authenticated', 'authenticated', 'YOU@EXAMPLE.COM',
  extensions.crypt('local-test-only', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"display_name":"Test User"}', now(), now(),
  '', '', '', ''
);
