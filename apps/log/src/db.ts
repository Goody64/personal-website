// The only file that connects to Supabase. Sign-in is here; entries are in entries.ts.
import { createClient, isAuthApiError, isAuthRetryableFetchError, type User } from '@supabase/supabase-js';
import { entryCalls } from './entries';

export type { Draft, Entry, Problem } from './entries';

/** Filled in by scripts/build.mjs. Null when built without a database. */
declare const __SUPABASE__: { url: string; anonKey: string } | null;

export type Db = ReturnType<typeof connect>;

function signInProblem(error: Error) {
  if (isAuthRetryableFetchError(error)) return 'Could not connect. Check your connection and try again.';
  if (isAuthApiError(error) && error.code === 'invalid_credentials') return 'Wrong email or password.';
  return error.message;
}

const STORAGE_KEY = 'log-auth';

/** Who is signed in on this device, even if that has expired and cannot be renewed without a connection. */
export function savedUser() {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { user?: User } | null)?.user ?? null;
  } catch {
    return null; // damaged, so signing in again is the way out
  }
}

/** Gives up on a stalled connection, so a save never hangs. */
const fetchInTime: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(15_000) });

function connect({ url, anonKey }: { url: string; anonKey: string }) {
  // Its own storage key, so signing out here never signs out another app at the same address.
  const client = createClient(url, anonKey, {
    auth: { storageKey: STORAGE_KEY, flowType: 'pkce' },
    global: { fetch: fetchInTime },
  });

  return {
    /**
     * Calls back with who is signed in now and whenever that changes. Returns a function that stops it.
     */
    onUser(callback: (user: User | null) => void) {
      const { data } = client.auth.onAuthStateChange((event, session) =>
        callback(event === 'SIGNED_OUT' ? null : (session?.user ?? savedUser())),
      );
      return () => data.subscription.unsubscribe();
    },

    /** Calls back when an expired session works again. Returns a function that stops it. */
    onRenewed(callback: () => void) {
      const { data } = client.auth.onAuthStateChange((event) => event === 'TOKEN_REFRESHED' && callback());
      return () => data.subscription.unsubscribe();
    },

    /** Resolves to what went wrong, or null. */
    async signIn(email: string, password: string) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      return error && signInProblem(error);
    },

    /** Leaves for Google. Resolves to what went wrong, or null. */
    async signInWithGoogle() {
      const redirectTo = location.origin + location.pathname;
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
      return error && signInProblem(error);
    },

    /** Whether Google sign-in is switched on in Supabase. */
    async hasGoogle() {
      try {
        const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey } });
        return (await response.json()).external?.google === true;
      } catch {
        return false;
      }
    },

    /** Signs out on this device only. Works without a connection, but takes about 25 seconds if the session has expired. */
    async signOut() {
      await client.auth.signOut({ scope: 'local' });
    },

    /** Who is signed in now. Another tab may have signed in as someone else. */
    async userId() {
      const { data } = await client.auth.getSession();
      return data.session?.user.id;
    },

    ...entryCalls(client),
  };
}

export const db = __SUPABASE__ && connect(__SUPABASE__);
