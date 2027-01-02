import { memo, useDeferredValue, useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { ACTIVITIES, activityOf, describe, keyOf } from './activities';
import { dateOf } from './day';
import { DayList, NotSaved } from './DayList';
import type { Entry } from './db';
import { Foot } from './Foot';
import { counted, groupsOf, search, totals, type Group } from './groups';
import { linkTo, type Place } from './place';
import type { Log } from './useLog';

const PAGE = 100;

const rows = () => document.querySelectorAll('.library li');

/**
 * The first hundred, and a button for the next. Thousands at once would make a phone slow.
 * How many are shown is kept with the address, so Back finds the list as long as it was.
 */
function useSome<T>(all: T[], list: string) {
  const [count, setCount] = useState<number>(() => (history.state?.list === list ? history.state.count : PAGE));

  function showMore() {
    const before = new Set(rows());
    history.replaceState({ ...history.state, list, count: count + PAGE }, '');
    flushSync(() => setCount(count + PAGE));
    // To the first new one. It can be above others of its day, or be an episode in the last line.
    const now = [...rows()];
    const next = now.find((row) => !before.has(row)) ?? now.at(-1);
    next?.querySelector<HTMLElement>('.entry')?.focus();
  }
  const more = all.length > count && (
    <button type="button" className="more" onClick={showMore}>
      Show more
    </button>
  );
  return [all.slice(0, count), more] as const;
}

type Shared = { entries: Entry[]; today: string; onOpen: (entry: Entry) => void };

function shortDate(day: string, today: string) {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric';
  return dateOf(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year });
}

type BandProps = { entries: Entry[]; title: string; detail: string; today: string };

function Words({ entries, title, detail, today }: BandProps) {
  return (
    <>
      <span className="title">{title}</span>
      <span className="time">{entries[0] && shortDate(entries[0].date, today)}</span>
      <NotSaved entries={entries} />
      {detail && <span className="detail">{detail}</span>}
    </>
  );
}

function Activities({ entries, today }: Shared) {
  const known = Object.keys(ACTIVITIES);
  const types = [...new Set([...known, ...entries.map(({ type }) => type)])];
  return (
    <ul className="entries">
      {types.map((type) => {
        const own = entries.filter((entry) => entry.type === type);
        const { name, color } = activityOf(type);
        return (
          !!own.length && (
            <li key={type} className={color}>
              <a className="entry" href={linkTo(type)}>
                <Words entries={own} title={name} detail={counted(own.length)} today={today} />
              </a>
            </li>
          )
        );
      })}
    </ul>
  );
}

/** Something logged once under its own name opens straight away. */
const single = (type: string, { entries }: Group) =>
  activityOf(type).group || entries.length > 1 ? undefined : entries[0];

function Groups({ type, groups, today, onOpen }: Omit<Shared, 'entries'> & { type: string; groups: Group[] }) {
  const [some, more] = useSome(groups, type);
  const { color, name } = activityOf(type);
  return (
    <>
      <ul className="entries">
        {some.map((group) => {
          const one = single(type, group);
          const detail = one ? describe(one) || one.notes : totals(type, group.entries, today.slice(0, 4));
          const words = <Words entries={group.entries} title={group.name} detail={detail || name} today={today} />;
          return (
            <li key={one?.id ?? group.key} className={color}>
              {one ? (
                <button type="button" className="entry" onClick={() => onOpen(one)}>
                  {words}
                </button>
              ) : (
                <a className="entry" href={linkTo(type, group.name)}>
                  {words}
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {more}
    </>
  );
}

/** Entries under the day they are on, newest first. */
const Days = memo(function Days({ entries, list, onOpen }: Omit<Shared, 'today'> & { list: string }) {
  const [some, more] = useSome(entries, list);
  const days = new Map<string, Entry[]>();
  for (const entry of some) days.set(entry.date, [entry, ...(days.get(entry.date) ?? [])]);
  return (
    <>
      {[...days].map(([day, onDay]) => (
        <section key={day}>
          <h2>
            {dateOf(day).toLocaleDateString(undefined, {
              weekday: 'short',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </h2>
          <DayList entries={onDay} onOpen={onOpen} />
        </section>
      ))}
      {more}
    </>
  );
});

function Everything(props: Shared & { isLoaded: boolean; typed: string; setTyped: (typed: string) => void }) {
  const { entries, isLoaded, typed, setTyped, onOpen } = props;
  const query = useDeferredValue(typed).trim();
  const found = useMemo(() => search(entries, query), [entries, query]);
  return (
    <>
      <search>
        <input
          type="search"
          aria-label="Search everything"
          placeholder="Search titles, notes and places"
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </search>
      <p role="status">
        {query && !!found.length && `${counted(found.length)} found`}
        {query && !found.length && isLoaded && `Nothing found for “${query}”.`}
      </p>
      {query ? (
        <Days key={query} list={`search ${query}`} entries={found} onOpen={onOpen} />
      ) : (
        <Activities {...props} />
      )}
    </>
  );
}

type Heading = RefObject<HTMLHeadingElement | null>;

function Title({ children, heading, up }: { children: string; heading: Heading; up?: Place }) {
  useEffect(() => {
    const before = document.title;
    document.title = `${children}, ${before}`;
    return () => {
      document.title = before;
    };
  }, [children]);
  return (
    <div className="bar">
      <h1 ref={heading} tabIndex={-1}>
        {children}
      </h1>
      {up && <a href={up.type ? linkTo(up.type) : linkTo()}>{up.type ? activityOf(up.type).name : 'All activities'}</a>}
    </div>
  );
}

/** Starts a page at its top, read out from its heading. Going back keeps where it was scrolled to. */
function useArrival({ type, group }: Place, heading: Heading) {
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (history.state?.seen) return;
    history.replaceState({ seen: true }, '');
    scrollTo(0, 0);
  }, [type, group, heading]);
}

function Loading({ log }: { log: Log }) {
  if (log.entries === undefined) return <p role="status">Loading…</p>;
  return (
    <div role="alert">
      <p>Your library could not be loaded.</p>
      <button type="button" onClick={log.retry}>
        Try again
      </button>
    </div>
  );
}

type Props = {
  log: Log;
  place: Place;
  today: string;
  heading: Heading;
  typed: string;
  setTyped: (typed: string) => void;
  onOpen: (entry: Entry) => void;
};

export function Library({ log, place, today, heading, typed, setTyped, onOpen }: Props) {
  const { type, group } = place;
  useArrival(place, heading);
  const known = log.entries ?? log.waiting; // what waits is here even if the rest cannot be loaded
  const entries = useMemo(() => [...known].reverse(), [known]); // newest first
  const groups = useMemo(() => (type ? groupsOf(type, entries) : []), [type, entries]);
  const shown = groups.find(({ key }) => group !== undefined && key === keyOf(group));
  const shared = { entries, today, onOpen };

  const page = (title: string, up: Place | undefined, isEmpty: boolean, content: ReactNode) => (
    <>
      <Title heading={heading} up={up}>
        {title}
      </Title>
      {!log.entries && <Loading log={log} />}
      {isEmpty
        ? log.entries && <p className="quiet">{group ? `Nothing is left in ${title}.` : 'Nothing logged.'}</p>
        : content}
    </>
  );
  const pages = () => {
    if (!type) {
      const all = <Everything {...shared} isLoaded={!!log.entries} typed={typed} setTyped={setTyped} />;
      return page('Library', undefined, !entries.length, all);
    }
    if (group === undefined) {
      const all = <Groups key={type} {...shared} type={type} groups={groups} />;
      return page(activityOf(type).name, {}, !groups.length, all);
    }
    const days = shown && (
      <>
        <p>{totals(type, shown.entries, today.slice(0, 4))}</p>
        <Days key={shown.key} list={shown.key} entries={shown.entries} onOpen={onOpen} />
      </>
    );
    return page(shown?.name ?? group, { type }, !shown, days);
  };

  return (
    <main className="library">
      {pages()}
      <Foot log={log} heading={heading} />
    </main>
  );
}
