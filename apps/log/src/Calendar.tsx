import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { describe } from './activities';
import { dateOf, monthOf, useDay } from './day';
import { DayList } from './DayList';
import type { Db, Entry } from './db';
import { LogSheet } from './LogSheet';
import { countOf, Month } from './Month';
import { upNext } from './recent';
import { useLog, type Log, type Notice } from './useLog';

function Message({ notice }: { notice: Notice | null }) {
  return (
    <div className={notice?.failed ? 'message problem' : 'message'} role="status">
      {notice && <span>{notice.text}</span>}
      {notice?.action && (
        <button type="button" onClick={notice.action.run}>
          {notice.action.label}
        </button>
      )}
    </div>
  );
}

/** What is not saved, whatever day it is on. */
function NotSaved({ waiting }: { waiting: Entry[] }) {
  const late = waiting.filter((entry) => entry.waiting === 'late');
  const refused = waiting.find((entry) => entry.waiting === 'refused');
  const day = refused && dateOf(refused.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  return (
    <>
      {!!late.length && <p>{countOf(late)} not saved yet</p>}
      {refused && (
        <p role="alert">
          {refused.title} on {day} could not be saved. Open it and correct it.
        </p>
      )}
    </>
  );
}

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

export function Calendar({ db, userId }: { db: Db; userId: string }) {
  const { today, day, pick } = useDay();
  const log = useLog(db, userId, monthOf(day));
  const [sheet, setSheet] = useState<{ entry?: Entry } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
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
        <DayEntries log={log} day={day} onOpen={(entry) => setSheet({ entry })} />
        <div className="foot">
          <NotSaved waiting={log.waiting} />
          <Message notice={log.notice} />
          <LogBar log={log} day={day} onLog={() => setSheet({})} />
        </div>
      </section>
      {sheet && (
        <LogSheet
          log={log}
          day={day}
          entry={sheet.entry}
          onDone={(to) => {
            setSheet(null);
            if (to) pick(to);
          }}
          onDeleted={() => {
            flushSync(() => setSheet(null));
            heading.current?.focus(); // the entry that had focus is about to go
          }}
        />
      )}
    </main>
  );
}
