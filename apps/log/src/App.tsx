import type { User } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { removeCopies } from './copy';
import { savedUser, type Db } from './db';
import { Export } from './Export';
import { Home } from './Home';
import { SignIn } from './SignIn';
import { waitingCount } from './waiting';

function SignOut({ db, userId }: { db: Db; userId: string }) {
  const [busy, setBusy] = useState(false);

  async function signOut() {
    const count = waitingCount(userId);
    const what = count === 1 ? '1 entry is not saved yet and stays' : `${count} entries are not saved yet and stay`;
    const ask = `${what} on this device until you sign in here again. Sign out?`;
    if (count && !confirm(ask)) return;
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
  // Who signed in here last, until it is known whether they still are. Undefined while nobody is known.
  const [user, setUser] = useState<User | null | undefined>(() => savedUser() ?? undefined);
  useEffect(() => db.onUser(setUser), [db]);
  useEffect(() => {
    if (user === null) void removeCopies(); // whoever uses this device next must not find them
  }, [user]);

  if (user === undefined) return <p role="status">Loading…</p>;
  if (!user) return <SignIn db={db} />;
  return (
    <>
      <Home key={user.id} db={db} userId={user.id} />
      <footer>
        <span>{user.email}</span>
        <Export db={db} userId={user.id} />
        <SignOut db={db} userId={user.id} />
      </footer>
    </>
  );
}
