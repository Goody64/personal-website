import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import type { Db } from './db';
import { SignIn } from './SignIn';
import { Today } from './Today';

export function App({ db }: { db: Db }) {
  const [session, setSession] = useState<Session | null>(); // undefined until it is known
  useEffect(() => db.onSession(setSession), [db]);

  if (session === undefined) return <p role="status">Loading…</p>;
  if (!session) return <SignIn db={db} />;
  return (
    <>
      <header>
        <h1>Life log</h1>
        <span className="quiet">{session.user.email}</span>
        <button type="button" onClick={db.signOut}>
          Sign out
        </button>
      </header>
      <Today key={session.user.id} db={db} />
    </>
  );
}
