import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { Calendar } from './Calendar';
import type { Db } from './db';
import { SignIn } from './SignIn';

function SignOut({ db }: { db: Db }) {
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    await db.signOut();
    setBusy(false);
  }

  return (
    <button type="button" disabled={busy} onClick={signOut}>
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
  );
}

export function App({ db }: { db: Db }) {
  const [session, setSession] = useState<Session | 'offline' | null>(); // undefined until it is known
  useEffect(() => db.onSession(setSession), [db]);

  if (session === undefined) return <p role="status">Loading…</p>;
  if (!session) return <SignIn db={db} />;
  if (session === 'offline') {
    return (
      <div role="alert">
        <p>Could not connect. You are still signed in, and your entries are safe.</p>
        <button type="button" onClick={() => location.reload()}>
          Try again
        </button>{' '}
        <SignOut db={db} />
      </div>
    );
  }
  return (
    <>
      <Calendar key={session.user.id} db={db} />
      <footer>
        <span>{session.user.email}</span>
        <SignOut db={db} />
      </footer>
    </>
  );
}
