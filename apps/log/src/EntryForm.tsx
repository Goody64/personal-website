import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { activityOf, describe, named, typedTitle, type Field } from './activities';
import type { Draft, Entry, Problem } from './db';
import { Control, readDetails } from './fields';
import { HowMany, inARow } from './HowMany';
import type { Log, Lost } from './useLog';

/** What was typed, or the old value in its exact saved form if it was not touched. */
const typedOr = (typed: string, shown: string, old: string) => (typed === shown ? old : typed);

function readDraft(form: FormData, start: Draft): Draft {
  const { title, fields } = activityOf(start.type);
  const time = String(form.get('time'));
  return {
    type: start.type,
    ...named(start, title ? String(form.get('title')) : start.title, readDetails(fields, form, start.details)),
    date: String(form.get('date')),
    start_time: typedOr(time, start.start_time?.slice(0, 5) ?? '', start.start_time ?? '') || null,
    notes: typedOr(String(form.get('notes')), start.notes.replace(/\r\n?/g, '\n'), start.notes),
  };
}

/** What went wrong. It takes focus, so it is seen and read out even from the end of a long form. */
function Trouble({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={box} className="problem" role="alert" tabIndex={-1}>
      {children}
    </div>
  );
}

function Conflict({ theirs, onKeep }: { theirs: Entry; onKeep: () => void }) {
  return (
    <Trouble>
      <p>This entry was changed on another device. It now says:</p>
      <p>
        <strong>{theirs.title}</strong>
        <br />
        {[theirs.date, theirs.start_time?.slice(0, 5), describe(theirs), theirs.notes].filter(Boolean).join(', ')}
      </p>
      <button type="button" onClick={onKeep}>
        Keep that version
      </button>
    </Trouble>
  );
}

type FieldsProps = { start: Draft; suggestions: string[]; editing: boolean; count: number };

function Fields({ start, suggestions, editing, count }: FieldsProps) {
  const { title, fields } = activityOf(start.type);
  const shown = typedTitle(start);
  /** An old entry saved without something that is now required stays editable. */
  const required = (field: Field, value: unknown) => field.required && !(editing && !value);
  const options = [...new Set([...suggestions, ...(title?.options ?? [])])];
  return (
    <>
      {title && (
        <Control
          field={{ ...title, key: 'title', options, required: required(title, shown) }}
          value={shown}
          autoFocus={!editing && !start.title}
        />
      )}
      {fields.map((field) => {
        const value = start.details[field.key];
        const first = field.key === 'episode' && count !== 1 ? { label: 'First episode', required: true } : {};
        return (
          <Control key={field.key} field={{ ...field, required: required(field, value), ...first }} value={value} />
        );
      })}
    </>
  );
}

function When({ start }: { start: Draft }) {
  return (
    <div className="pair">
      <label>
        Date
        <input name="date" type="date" min="1000-01-01" max="9999-12-31" defaultValue={start.date} required />
      </label>
      <label>
        Time
        <input name="time" type="time" defaultValue={start.start_time?.slice(0, 5)} />
      </label>
    </div>
  );
}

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

function saveLabel(editing: boolean, conflict: boolean) {
  if (conflict) return 'Save mine instead';
  return editing ? 'Save' : 'Log';
}

type Props = {
  log: Log;
  start: Draft;
  /** The entry being edited, or nothing for a new one. */
  entry?: Entry;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDelete: (entry: Entry) => void;
  onDone: (day: string) => void;
};

export function EntryForm({ log, start, entry, busy, setBusy, onDelete, onDone }: Props) {
  const [problem, setProblem] = useState<Problem | null>(null);
  const [count, setCount] = useState(1);
  const lost: Lost = useRef(null);
  const tried = useRef<Draft[]>([]);
  const theirs = typeof problem === 'object' ? problem?.theirs : undefined;
  const names = log.recent.filter((e) => e.type === start.type).map((e) => e.title);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = readDraft(new FormData(event.currentTarget), start);
    setBusy(true);
    setProblem(null);
    const found = await (entry
      ? log.change(theirs ?? entry, draft, tried.current)
      : log.add(inARow(draft, count), lost));
    setBusy(false);
    if (typeof found === 'string') tried.current.push(draft);
    if (found) setProblem(found);
    else onDone(draft.date);
  }

  function keepTheirs(kept: Entry) {
    log.reload();
    onDone(kept.date);
  }

  return (
    <form onSubmit={save}>
      <Fields start={start} suggestions={names} editing={!!entry} count={count} />
      {start.type === 'tv' && !entry && <HowMany count={count} setCount={setCount} />}
      <When start={start} />
      <label>
        Notes
        <textarea name="notes" rows={2} defaultValue={start.notes} />
      </label>
      {typeof problem === 'string' && <Trouble>{problem}</Trouble>}
      {theirs && <Conflict theirs={theirs} onKeep={() => keepTheirs(theirs)} />}
      <SaveBar busy={busy} label={saveLabel(!!entry, !!theirs)} onDelete={entry && (() => onDelete(entry))} />
    </form>
  );
}
