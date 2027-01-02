// A copy of the saved entries, kept on this device to show first and without a connection.
// It is not in localStorage, where it could take the room that entries waiting to be sent need.
import type { Entry } from './db';
import type { Loaded } from './loaded';

export type Copy = { loaded: Loaded; recent: Entry[] };
/** Another number when what is kept changes, so an older copy is never read. */
const NAME = 'log-copy-1';
const addressOf = (userId: string) => `./copy/${userId}`; // only a name, nothing is there

let last: Promise<unknown> = Promise.resolve();
/** One after the other, so a copy being written is never left behind after signing out. It is only a copy, so it may fail. */
function inTurn<T>(run: () => Promise<T>): Promise<T | undefined> {
  const done = last.then(run).catch(() => undefined);
  last = done;
  return done;
}

export const readCopy = (userId: string) =>
  inTurn(async () => {
    const kept = await caches.match(addressOf(userId), { cacheName: NAME });
    return (await kept?.json()) as Copy | undefined;
  });

export const keepCopy = (userId: string, copy: Copy) =>
  inTurn(async () => (await caches.open(NAME)).put(addressOf(userId), new Response(JSON.stringify(copy))));

export const removeCopies = () => inTurn(() => caches.delete(NAME));
