import { useCallback, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Calendar } from './Calendar';
import { monthOf, useDay } from './day';
import type { Db, Entry } from './db';
import { Library } from './Library';
import { EVERYTHING } from './loaded';
import { LogSheet } from './LogSheet';
import { linkTo, usePlace } from './place';
import { useLog } from './useLog';

/** A link to where the person already is does nothing, so it leaves no extra step for Back. */
const unless = (isHere: boolean) => (event: MouseEvent) => {
  if (isHere && !event.metaKey && !event.ctrlKey) event.preventDefault();
};

/**
 * The two screens. They share one log, so an undo or a waiting entry is there on both, and one
 * form, so Back never throws away what was typed or hides that it could not be saved.
 */
export function Home({ db, userId }: { db: Db; userId: string }) {
  const place = usePlace();
  const days = useDay(!place);
  const log = useLog(db, userId, place ? EVERYTHING : monthOf(days.day));
  const [sheet, setSheet] = useState<{ entry?: Entry | undefined } | null>(null);
  const [typed, setTyped] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const open = useCallback((entry?: Entry) => setSheet({ entry }), []);

  function close() {
    flushSync(() => setSheet(null));
    // Focus goes back to what opened the form, unless that is gone.
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <nav aria-label="Screens">
        <a
          href={days.day === days.today ? '#' : `#${days.day}`}
          aria-current={place ? undefined : 'page'}
          onClick={unless(!place)}
        >
          Calendar
        </a>
        <a href={linkTo()} aria-current={place ? 'page' : undefined} onClick={unless(!!place && !place.type)}>
          Library
        </a>
      </nav>
      {place ? (
        <Library {...{ log, place, heading, typed, setTyped }} today={days.today} onOpen={open} />
      ) : (
        <Calendar log={log} days={days} heading={heading} onOpen={open} />
      )}
      {sheet && (
        <LogSheet
          log={log}
          day={sheet.entry?.date ?? days.day}
          entry={sheet.entry}
          onDone={(to) => {
            if (to && !place) days.pick(to);
            close();
          }}
          onDeleted={() => {
            close();
            heading.current?.focus({ preventScroll: true }); // the entry that had focus is about to go
          }}
        />
      )}
    </>
  );
}
