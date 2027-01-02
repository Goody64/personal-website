// Where in the app the person is. It is kept in the address, so Back and a reload work.
import { useSyncExternalStore } from 'react';

/** In the library: everything, one activity, or one group of it. */
export type Place = { type?: string; group?: string };

export const linkTo = (...path: string[]) => `#${['library', ...path].map(encodeURIComponent).join('/')}`;

function placeIn(hash: string): Place | null {
  const [screen, ...path] = hash.slice(1).split('/');
  if (screen !== 'library') return null;
  try {
    const [type, group] = path.map(decodeURIComponent);
    return { type, group };
  } catch {
    return {}; // a broken address still opens the library
  }
}

function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener);
  window.addEventListener('hashchange', listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener('hashchange', listener);
  };
}

/** The place in the library, or null on the calendar. */
export const usePlace = () => placeIn(useSyncExternalStore(subscribe, () => location.hash));
