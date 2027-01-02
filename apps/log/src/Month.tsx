import { COLORS, activityOf } from './activities';
import { dateOf, daysIn, monthOf, shiftMonth } from './day';
import type { Entry } from './db';

const WEEKDAYS = Array.from({ length: 7 }, (_, i) => {
  const date = new Date(2026, 1, 1 + i, 12); // a Sunday
  return { short: date.toLocaleDateString(undefined, { weekday: 'narrow' }), long: String(i) };
});

/** How much of each color a day gets, in a fixed order so that days compare. */
function paint(entries: Entry[]) {
  return COLORS.map((color) => ({
    color,
    count: entries.filter((entry) => activityOf(entry.type).color === color).length,
  })).filter(({ count }) => count);
}

type DayProps = { day: string; entries: Entry[]; today: boolean; picked: boolean; onPick: () => void };

function Day({ day, entries, today, picked, onPick }: DayProps) {
  const name = dateOf(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const count = entries.length === 1 ? '1 entry' : `${entries.length || 'no'} entries`;
  return (
    <button
      type="button"
      className={entries.length ? 'day painted' : 'day'}
      aria-label={`${name}, ${count}`}
      aria-pressed={picked}
      aria-current={today ? 'date' : undefined}
      onClick={onPick}
    >
      {paint(entries).map(({ color, count }) => (
        <span key={color} className={color} style={{ flexGrow: count }} />
      ))}
      <span className="number">{Number(day.slice(8))}</span>
    </button>
  );
}

type Props = { day: string; today: string; entries: Entry[]; onPick: (day: string) => void };

export function Month({ day, today, entries, onPick }: Props) {
  const month = monthOf(day);
  const days = daysIn(month);
  const thisYear = month.slice(0, 4) === today.slice(0, 4);
  const title = dateOf(`${month}-01`).toLocaleDateString(
    undefined,
    thisYear ? { month: 'long' } : { month: 'short', year: 'numeric' },
  );
  /** Another month opens on its first day, and the current one on today. */
  const turn = (by: number) => {
    const to = shiftMonth(month, by);
    onPick(to === monthOf(today) ? today : `${to}-01`);
  };

  return (
    <section className="month" aria-label="Calendar">
      <div className="bar">
        <h1>{title}</h1>
        {day !== today && (
          <button type="button" onClick={() => onPick(today)}>
            Today
          </button>
        )}
        <button type="button" aria-label="Previous month" onClick={() => turn(-1)}>
          ‹
        </button>
        <button type="button" aria-label="Next month" onClick={() => turn(1)}>
          ›
        </button>
      </div>
      <div className="week" aria-hidden="true">
        {WEEKDAYS.map(({ short, long }) => (
          <span key={long}>{short}</span>
        ))}
      </div>
      <div className="days">
        {days.map((each, i) => (
          <div key={each} style={i ? undefined : { gridColumnStart: dateOf(each).getDay() + 1 }}>
            <Day
              day={each}
              entries={entries.filter((entry) => entry.date === each)}
              today={each === today}
              picked={each === day}
              onPick={() => onPick(each)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
