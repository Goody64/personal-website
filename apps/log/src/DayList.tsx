import { activityOf, describe } from './activities';
import type { Entry } from './db';

/** Episodes of one season watched on one day read as a single line. */
function grouped(entries: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = entry.type === 'tv' ? `${entry.title.toLowerCase()} ${entry.details.season}` : entry.id;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups.values()].map((group) =>
    group.sort((a, b) => (Number(a.details.episode) || 0) - (Number(b.details.episode) || 0)),
  );
}

function episodes(group: Entry[]) {
  const numbers = [...new Set(group.map((entry) => Number(entry.details.episode)).filter(Boolean))];
  const first = numbers[0] ?? 0;
  const last = numbers.at(-1) ?? 0;
  const season = group[0]?.details.season;
  const inARow = numbers.length > 2 && last - first === numbers.length - 1;
  const which = inARow ? `${first} to ${last}` : new Intl.ListFormat().format(numbers.map(String));
  const words = numbers.length < 2 ? `${group.length} episodes` : `episodes ${which}`;
  return season ? `Season ${season}, ${words}` : words;
}

const timeOf = (entry: Entry) =>
  entry.start_time &&
  new Date(`2000-01-01T${entry.start_time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function NotSaved({ entries }: { entries: Entry[] }) {
  const states = entries.map((entry) => entry.waiting);
  if (!states.some(Boolean)) return null;
  return <strong className="detail">{states.includes('refused') ? 'Could not be saved' : 'Not saved yet'}</strong>;
}

function Words({ title, detail, entry }: { title: string; detail: string; entry: Entry }) {
  return (
    <>
      <span className="title">{title}</span>
      <span className="time">{timeOf(entry)}</span>
      <NotSaved entries={[entry]} />
      {detail && <span className="detail">{detail}</span>}
      {entry.notes && <span className="detail notes">{entry.notes}</span>}
    </>
  );
}

export function DayList({ entries, onOpen }: { entries: Entry[]; onOpen: (entry: Entry) => void }) {
  const one = (entry: Entry, title = entry.title) => {
    const { name } = activityOf(entry.type);
    // The kind is always in words too, so the color is never the only sign of it.
    const kind = entry.type === 'tv' || name === title ? '' : name;
    const detail = [kind, describe(entry)].filter(Boolean).join(', ') || name;
    return (
      <button type="button" className="entry" onClick={() => onOpen(entry)}>
        <Words title={title} detail={title === detail ? '' : detail} entry={entry} />
      </button>
    );
  };

  return (
    <ul className="entries">
      {grouped(entries).map(([first, ...more]) => {
        if (!first) return null;
        const group = [first, ...more];
        return (
          <li key={first.id} className={activityOf(first.type).color}>
            {more.length ? (
              <details>
                <summary className="entry">
                  <span className="title">{first.title}</span>
                  <NotSaved entries={group} />
                  <span className="detail">{episodes(group)}</span>
                </summary>
                {group.map((entry) => (
                  <div key={entry.id}>{one(entry, describe(entry) || entry.title)}</div>
                ))}
              </details>
            ) : (
              one(first)
            )}
          </li>
        );
      })}
    </ul>
  );
}
