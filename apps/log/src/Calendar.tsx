import { useState, type RefObject } from 'react';
import { describe } from './activities';
import { dateOf, type useDay } from './day';
import { DayList } from './DayList';
import type { Entry } from './db';
import { Foot } from './Foot';
import { countOf, Month } from './Month';
import { upNext } from './recent';
import type { Log } from './useLog';

/** Logs the next episode in one tap, or opens the form for anything else. */
function LogBar({ log, day, onLog }: { log: Log; day: string; onLog: () => void }) {
  const [busy, setBusy] = useState(false);
  const next = upNext(log.recent, day);

  async function logNext() {
    if (!next || busy) return;
    setBusy(true);
    const problem = await log.add([next]);
    if (problem) log.setNotice({ text: problem, failed: true });
    setBusy(false);
  }

  return (
    <div className="log-bar">
      {next && (
        <button type="button" aria-disabled={busy} onClick={logNext}>
          <strong>{next.title}</strong>
          <span>Log {describe(next).replace(/^S/, 's')}</span>
        </button>
      )}
      <button type="button" className="main" onClick={onLog}>
        Log
      </button>
    </div>
  );
}

function DayEntries({ log, day, onOpen }: { log: Log; day: string; onOpen: (entry: Entry) => void }) {
  const entries = (log.entries ?? log.waiting).filter((entry) => entry.date === day);
  return (
    <>
      {log.entries === undefined && <p role="status">Loading…</p>}
      {log.entries === null && (
        <div role="alert">
          <p>Your entries could not be loaded. You can still log new ones.</p>
          <button type="button" onClick={log.retry}>
            Try again
          </button>
        </div>
      )}
      {log.entries && !entries.length && <p className="quiet">Nothing logged.</p>}
      {!!entries.length && <DayList entries={entries} onOpen={onOpen} />}
    </>
  );
}

type Props = {
  log: Log;
  days: ReturnType<typeof useDay>;
  heading: RefObject<HTMLHeadingElement | null>;
  /** Opens the form, with an entry or for a new one. */
  onOpen: (entry?: Entry) => void;
};

export function Calendar({ log, days, heading, onOpen }: Props) {
  const { today, day, pick } = days;
  const onDay = log.entries?.filter((entry) => entry.date === day);

  function show(to: string) {
    log.setNotice(null);
    pick(to);
  }

  return (
    <main className="calendar">
      <Month day={day} today={today} entries={log.entries ?? undefined} onPick={show} />
      <section className="on-day" aria-labelledby="day-title">
        <h2 id="day-title" ref={heading} tabIndex={-1}>
          {dateOf(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          {!!onDay?.length && <span className="quiet"> {countOf(onDay)}</span>}
        </h2>
        <DayEntries log={log} day={day} onOpen={onOpen} />
        <Foot log={log} heading={heading}>
          <LogBar log={log} day={day} onLog={() => onOpen()} />
        </Foot>
      </section>
    </main>
  );
}
