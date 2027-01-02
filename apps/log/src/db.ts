// The only file that talks to Supabase.
import { createClient, isAuthApiError, isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';

/** Filled in by scripts/build.mjs. Null when built without a database. */
declare const __SUPABASE__: { url: string; anonKey: string } | null;

export type Entry = { id: string; type: string; title: string; start_time: string | null };
export type Db = ReturnType<typeof connect>;

function signInProblem(error: Error) {
  if (isAuthRetryableFetchError(error)) return 'Could not connect. Check your connection and try again.';
  if (isAuthApiError(error) && error.code === 'invalid_credentials') return 'Wrong email or password.';
  return error.message;
}

function connect({ url, anonKey }: { url: string; anonKey: string }) {
  // Its own storage key, so signing out here never signs out another app at the same address.
  const client = createClient(url, anonKey, { auth: { storageKey: 'log-auth', flowType: 'pkce' } });

  return {
    /** Calls back with the session now and whenever it changes. Returns a function that stops it. */
    onSession(callback: (session: Session | null) => void) {
      const { data } = client.auth.onAuthStateChange((_event, session) => callback(session));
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

    /** The entries logged for a day (YYYY-MM-DD), or null if they could not be loaded. */
    async entriesOn(day: string): Promise<Entry[] | null> {
      const { data, error } = await client
        .from('entries')
        .select('id, type, title, start_time')
        .eq('date', day)
        .is('deleted_at', null)
        .order('start_time')
        .order('created_at');
      return error ? null : data;
    },
  };
}

export const db = __SUPABASE__ && connect(__SUPABASE__);
