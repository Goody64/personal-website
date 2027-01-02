import { useState, type FormEvent } from 'react';
import { activityOf, describe, named, typedTitle } from './activities';
import type { Draft, Entry, Problem } from './db';
import { Control, readDetails } from './fields';

const MOST_EPISODES = 50;

function readDraft(form: FormData, start: Draft): Draft {
  const { title, fields } = activityOf(start.type);
  const typed = title ? String(form.get('title')) : start.title;
  return {
    type: start.type,
    ...named(start.type, typed, readDetails(fields, form, start.details)),
    date: String(form.get('date')),
    start_time: String(form.get('time')) || null,
    notes: String(form.get('notes')),
  };
}

/** A run of episodes becomes one entry each. */
const inARow = (draft: Draft, count: number): Draft[] =>
  Array.from({ length: count }, (_, i) =>
    i ? { ...draft, details: { ...draft.details, episode: Number(draft.details.episode) + i } } : draft,
  );

function HowMany({ count, setCount }: { count: number; setCount: (count: number) => void }) {
  return (
    <fieldset className="how-many">
      <legend>How many episodes</legend>
      {[1, 2, 3, 4, 5, 6].map((n) => (
        <button key={n} type="button" aria-pressed={n === count} onClick={() => setCount(n)}>
          {n}
        </button>
      ))}
      <input
        type="number"
        aria-label="Another number of episodes"
        min={1}
        max={MOST_EPISODES}
        value={count || ''}
        required
        onChange={(event) => setCount(Number(event.target.value))}
      />
    </fieldset>
  );
}

function Conflict({ theirs, onKeep }: { theirs: Entry; onKeep: () => void }) {
  return (
    <div className="problem" role="alert">
      <p>This entry was changed on another device. It now says:</p>
      <p>
        <strong>{theirs.title}</strong>
        <br />
        {[theirs.date, theirs.start_time?.slice(0, 5), describe(theirs), theirs.notes].filter(Boolean).join(', ')}
      </p>
      <button type="button" onClick={onKeep}>
        Keep that version
      </button>
    </div>
  );
}

type Props = {
  start: Draft;
  /** Names used lately for this activity. */
  suggestions: string[];
  /** The entry being edited, or nothing for a new one. */
  entry?: Entry;
  onAdd: (drafts: Draft[]) => Promise<Problem | null>;
  onChange: (entry: Entry, draft: Draft) => Promise<Problem | null>;
  onDelete: (entry: Entry) => void;
  onDone: (day?: string) => void;
};

export function EntryForm({ start, suggestions, entry, onAdd, onChange, onDelete, onDone }: Props) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [count, setCount] = useState(1);
  const { title, fields } = activityOf(start.type);
  const theirs = typeof problem === 'object' ? problem?.theirs : undefined;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = readDraft(new FormData(event.currentTarget), start);
    setBusy(true);
    const found = await (entry ? onChange(theirs ?? entry, draft) : onAdd(inARow(draft, count)));
    setBusy(false);
    if (found) setProblem(found);
    else onDone(draft.date);
  }

  return (
    <form onSubmit={save}>
      {title && (
        <Control
          field={{ ...title, key: 'title', options: [...new Set([...suggestions, ...(title.options ?? [])])] }}
          value={typedTitle(start.type, start.title, start.details)}
        />
      )}
      {fields.map((field) => (
        <Control
          key={field.key}
          field={field.key === 'episode' && count !== 1 ? { ...field, label: 'First episode', required: true } : field}
          value={start.details[field.key]}
        />
      ))}
      {start.type === 'tv' && !entry && <HowMany count={count} setCount={setCount} />}
      <div className="pair">
        <label>
          Date
          <input name="date" type="date" defaultValue={start.date} required />
        </label>
        <label>
          Time
          <input name="time" type="time" defaultValue={start.start_time?.slice(0, 5)} />
        </label>
      </div>
      <label>
        Notes
        <textarea name="notes" rows={2} defaultValue={start.notes} />
      </label>
      {typeof problem === 'string' && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {theirs && <Conflict theirs={theirs} onKeep={() => onDone(theirs.date)} />}
      <SaveBar busy={busy} label={saveLabel(!!entry, !!theirs)} onDelete={entry && (() => onDelete(entry))} />
    </form>
  );
}

const saveLabel = (editing: boolean, conflict: boolean) => {
  if (conflict) return 'Save mine instead';
  return editing ? 'Save' : 'Log';
};

function SaveBar({ busy, label, onDelete }: { busy: boolean; label: string; onDelete?: () => void }) {
  return (
    <div className="save">
      {onDelete && (
        <button type="button" disabled={busy} onClick={onDelete}>
          Delete
        </button>
      )}
      <button type="submit" className="main" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </div>
  );
}
