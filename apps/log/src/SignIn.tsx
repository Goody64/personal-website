import { useEffect, useState } from 'react';
import type { Db } from './db';

/** Google adds an error, or a code that is removed once it has been used. Either one still here means it failed. */
function googleFailed() {
  const address = new URLSearchParams(location.search);
  return address.has('error') || address.has('code') || location.hash.includes('error=');
}

export function SignIn({ db }: { db: Db }) {
  const [google, setGoogle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(googleFailed() ? 'Google sign-in did not finish. Try again.' : null);

  useEffect(() => {
    if (googleFailed()) history.replaceState(null, '', location.pathname); // so an old failure is not shown again
    void db.hasGoogle().then(setGoogle);
  }, [db]);

  async function attempt(signIn: () => Promise<string | null>) {
    setBusy(true);
    setProblem(null);
    setProblem(await signIn());
    setBusy(false);
  }

  const withPassword = (form: FormData) =>
    attempt(() => db.signIn(String(form.get('email')), String(form.get('password'))));

  return (
    <main className="sign-in">
      <h1>Life log</h1>
      {google && (
        <button type="button" disabled={busy} onClick={() => attempt(db.signInWithGoogle)}>
          Continue with Google
        </button>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault(); // `action` would clear the form after a wrong password
          void withPassword(new FormData(event.currentTarget));
        }}
      >
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        <button type="submit" disabled={busy}>
          Sign in
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
    </main>
  );
}
