import { useEffect, useState } from 'react';
import { localDay } from './day';
import type { Db, Entry } from './db';

export function Today({ db }: { db: Db }) {
  const [today] = useState(() => new Date());
  const [entries, setEntries] = useState<Entry[] | null>(); // undefined while loading, null if it failed
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void db.entriesOn(localDay(today)).then((found) => {
      if (current) setEntries(found);
    });
    return () => {
      current = false;
    };
  }, [db, today, attempt]);

  function retry() {
    setEntries(undefined);
    setAttempt(attempt + 1);
  }

  return (
    <main>
      <h2>{today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
      {entries === undefined && <p role="status">Loading…</p>}
      {entries === null && (
        <div role="alert">
          <p>Your entries could not be loaded.</p>
          <button type="button" onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {entries?.length === 0 && <p className="quiet">Nothing logged today.</p>}
      {!!entries?.length && (
        <ul>
          {entries.map((entry) => (
            <li key={entry.id}>
              <span>{entry.title}</span>
              <span className="quiet">{entry.start_time?.slice(0, 5)}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
