import { useState } from 'react';
import { ACTIVITIES, activityOf, describe } from './activities';
import type { Draft, Entry } from './db';
import { EntryForm } from './EntryForm';
import { again, blankDraft, lately } from './recent';
import { Sheet } from './Sheet';
import type { Log } from './useLog';

function Picker({ recent, day, onPick }: { recent: Entry[]; day: string; onPick: (draft: Draft) => void }) {
  const drafts = lately(recent, 6).map((entry) => again(entry, recent, day));
  return (
    <>
      {!!drafts.length && (
        <>
          <h3>Again</h3>
          <ul className="entries">
            {drafts.map((draft) => (
              <li key={`${draft.type} ${draft.title}`} className={activityOf(draft.type).color}>
                <button type="button" className="entry" onClick={() => onPick(draft)}>
                  <span className="title">{draft.title}</span>
                  <span className="detail">{describe(draft) || activityOf(draft.type).name}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Something new</h3>
      <div className="activities">
        {Object.entries(ACTIVITIES).map(([type, { name, color }]) => (
          <button key={type} type="button" className={color} onClick={() => onPick(blankDraft(type, day))}>
            {name}
          </button>
        ))}
      </div>
    </>
  );
}

type Props = { log: Log; day: string; entry?: Entry; onDone: (day?: string) => void };

/** Logs something new, or edits an entry. */
export function LogSheet({ log, day, entry, onDone }: Props) {
  const [picked, setPicked] = useState<Draft | undefined>(entry);
  const heading = picked ? activityOf(picked.type).name : 'Log';
  const names = log.recent.filter((e) => e.type === picked?.type).map((e) => e.title);

  return (
    <Sheet title={heading} onClose={() => onDone()}>
      {picked ? (
        <EntryForm
          start={picked}
          suggestions={names}
          entry={entry}
          onAdd={log.add}
          onChange={log.change}
          onDelete={(gone) => {
            void log.remove(gone);
            onDone();
          }}
          onDone={(to) => {
            if (entry) log.reload(); // after a conflict, show the version that was kept
            onDone(to);
          }}
        />
      ) : (
        <Picker recent={log.recent} day={day} onPick={setPicked} />
      )}
    </Sheet>
  );
}
