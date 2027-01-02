// The 16 activities and their fields. Forms, lists and colors all read this.

export type Details = Record<string, unknown>;
export type Field = {
  key: string;
  label: string;
  kind: 'text' | 'number' | 'choice' | 'check';
  /** For a choice, what to pick from. For text, suggestions. */
  options?: string[];
  required?: boolean;
  /** How the value reads in a list. */
  show?: (value: unknown) => string;
  /** What the filled in values add up to in the library, or nothing. `count` is how many entries there are. */
  total?: (values: unknown[], count: number) => string;
};
export const COLORS = ['watch', 'play', 'move', 'read', 'out', 'work', 'other'] as const;
export type Activity = {
  name: string;
  color: (typeof COLORS)[number];
  /** The field that names the entry. It is kept as the title, not in the details. */
  title?: Field;
  /** What names an entry when that is left blank. */
  fallbacks?: string[];
  /** What one entry is called in the library, and several. */
  each?: [one: string, many: string];
  /** What the library groups by, if not the title. */
  group?: (details: Details) => string;
  /** Fields that stay the same when this is logged again. */
  keep?: string[];
  fields: Field[];
};

const text = (key: string, label: string, more: Partial<Field> = {}): Field => ({ key, label, kind: 'text', ...more });
const name = (key: string, label: string, options?: string[]) => text(key, label, { required: true, options });
const choice = (key: string, label: string, options: string[]): Field => ({ key, label, kind: 'choice', options });
const number = (key: string, label: string, show: Field['show'], required = false): Field => ({
  key,
  label,
  kind: 'number',
  show,
  required,
});

/** Rounded, because adding up decimals leaves crumbs such as 5.300000000000001. */
const sum = (values: unknown[]) => Math.round(values.reduce((all: number, v) => all + (Number(v) || 0), 0) * 10) / 10;
function time(values: unknown[]) {
  const all = sum(values);
  const hours = sum([all / 60]);
  if (!all) return '';
  return all < 60 ? `${all} min` : `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}
/** Phones type a curly apostrophe. */
export const straight = (text: string) => text.replace(/[‘’]/g, "'");

/** Names that differ only in case, spaces or the kind of apostrophe are the same. */
export const keyOf = (name: string) => straight(name).trim().replace(/\s+/g, ' ').toLowerCase();

/** How often each value comes up, such as "Coding 3, Email 1". */
function tally(values: unknown[], count: number) {
  const counts = new Map<string, { name: string; times: number }>();
  if (!values.length) return '';
  const blank = Array<string>(count - values.length).fill('Other');
  for (const value of [...values, ...blank]) {
    const name = String(value).trim();
    const found = counts.get(keyOf(name));
    if (found) found.times++;
    else counts.set(keyOf(name), { name, times: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.times - a.times)
    .map(({ name, times }) => `${name} ${times}`)
    .join(', ');
}
/** An episode without a season counts as the first. */
function seasons(values: unknown[], count: number) {
  const { size } = new Set([...values.map(Number), ...(count > values.length ? [1] : [])]);
  return size === 1 ? '1 season' : `${size} seasons`;
}
/** The sum with its unit, if there is one. */
const adding = (unit: string) => (values: unknown[]) => (sum(values) ? `${sum(values)} ${unit}` : '');
function attended(venues: unknown[], count: number) {
  const inPerson = venues.filter((venue) => venue === 'In Person').length;
  return [inPerson && `${inPerson} in person`, count > inPerson && `${count - inPerson} watched`]
    .filter(Boolean)
    .join(', ');
}

const minutes = { ...number('duration', 'Minutes', (v) => `${v} min`), total: time };
const dollars = (required = false) => number('amount', 'Amount ($)', (v) => `$${Number(v).toFixed(2)}`, required);
const repeat = (word: string, many: string, label: string): Field => ({
  ...number('repeat', label, (v) => `${word} ${v === true ? 1 : v}`),
  total: ({ length }) => (length ? `${length} ${length === 1 ? word.toLowerCase() : many}` : ''),
});

const WORK_KINDS = ['Meeting', 'Coding', 'Admin', 'Email', 'Review', 'Planning', 'Documentation', 'Interview'];
const SCHOOL_KINDS = ['Assignment', 'Exam', 'Lecture', 'Study', 'Reading', 'Lab', 'Research', 'Group project'];
const OWN_KINDS = ['Side project', 'Hobby', 'Learning', 'Building', 'Writing', 'Design', 'Other'];

const SESSIONS: Activity['each'] = ['session', 'sessions'];
const filled = (value: unknown) => String(value ?? '').trim();

export const ACTIVITIES: Record<string, Activity> = {
  tv: {
    name: 'TV show',
    color: 'watch',
    each: ['episode', 'episodes'],
    title: name('show', 'Show'),
    fields: [
      {
        ...number('season', 'Season', (v) => `Season ${v}`),
        total: seasons,
      },
      number('episode', 'Episode', (v) => `episode ${v}`),
      repeat('Rewatch', 'rewatches', 'Times watched before'),
    ],
  },
  movie: {
    name: 'Movie',
    color: 'watch',
    title: name('title', 'Movie'),
    fields: [
      number('rating', 'Rating out of 10', (v) => `${v}/10`),
      repeat('Rewatch', 'rewatches', 'Times watched before'),
    ],
  },
  sports: {
    name: 'Sports',
    color: 'watch',
    each: ['event', 'events'],
    group: ({ sport }) => filled(sport) || 'Other',
    title: name('event', 'Event or match'),
    fallbacks: ['sport'],
    keep: ['sport'],
    fields: [
      name('sport', 'Sport'),
      { ...choice('venue', 'How', ['In Person', 'TV', 'Stream', 'Online']), total: attended },
      text('location', 'Location or platform'),
      text('teams', 'Teams'),
    ],
  },
  game: {
    name: 'Gaming',
    color: 'play',
    each: SESSIONS,
    title: name('game', 'Game'),
    fields: [minutes, repeat('Replay', 'replays', 'Times played before')],
  },
  golf: {
    name: 'Golf',
    color: 'move',
    each: ['round', 'rounds'],
    title: name('course', 'Course'),
    keep: ['holes'],
    fields: [
      number('score', 'Score', (v) => `Shot ${v}`),
      { ...choice('holes', 'Holes', ['18', '9']), show: (v) => `${v} holes` },
    ],
  },
  climbing: {
    name: 'Climbing',
    color: 'move',
    each: SESSIONS,
    title: name('location', 'Gym or place'),
    fields: [minutes, text('hardestGrade', 'Hardest grade')],
  },
  workout: {
    name: 'Workout',
    color: 'move',
    each: ['workout', 'workouts'],
    title: name('type', 'Workout'),
    fields: [minutes],
  },
  run: {
    name: 'Run',
    color: 'move',
    each: ['run', 'runs'],
    fields: [{ ...number('distance', 'Miles', (v) => `${v} mi`, true), total: adding('mi') }, minutes],
  },
  book: {
    name: 'Reading',
    color: 'read',
    each: SESSIONS,
    title: name('title', 'Book'),
    fields: [
      { ...number('pages', 'Pages read', (v) => `${v} pages`), total: adding('pages') },
      minutes,
      {
        key: 'finished',
        label: 'Finished it',
        kind: 'check',
        show: () => 'Finished',
        total: ({ length }) => (length ? 'Finished' : ''),
      },
      repeat('Re-read', 're-reads', 'Times read before'),
    ],
  },
  meal: {
    name: 'Meal',
    color: 'out',
    title: text('description', 'What you ate'),
    fallbacks: ['restaurant', 'meal'],
    keep: ['restaurant'],
    fields: [
      choice('meal', 'Meal', ['Breakfast', 'Lunch', 'Dinner', 'Snack']),
      text('restaurant', 'Restaurant'),
      dollars(),
    ],
  },
  social: {
    name: 'Social',
    color: 'out',
    title: name('people', 'Who'),
    fallbacks: ['activity'],
    fields: [text('activity', 'What'), text('location', 'Where')],
  },
  event: { name: 'Event', color: 'out', title: name('title', 'Event'), fields: [text('location', 'Where')] },
  work: {
    name: 'Work',
    color: 'work',
    each: SESSIONS,
    group: ({ category, project }) => [filled(category) || 'Job', filled(project)].filter(Boolean).join(', '),
    title: name('title', 'What you worked on'),
    fallbacks: ['project', 'subtype'],
    keep: ['category', 'subtype', 'project'],
    fields: [
      choice('category', 'Category', ['Job', 'School', 'Personal']),
      text('subtype', 'Kind', { options: [...WORK_KINDS, ...SCHOOL_KINDS, ...OWN_KINDS], total: tally }),
      text('project', 'Project or course'),
      minutes,
    ],
  },
  purchase: {
    name: 'Purchase',
    color: 'other',
    title: name('item', 'Item'),
    keep: ['store'],
    fields: [dollars(true), text('store', 'Store')],
  },
  health: {
    name: 'Health',
    color: 'other',
    title: name('metric', 'What you measured', ['Weight', 'Steps', 'Sleep (hrs)', 'Water (glasses)', 'Calories']),
    fields: [{ ...name('value', 'Value'), kind: 'number' }],
  },
  note: { name: 'Note', color: 'other', title: name('title', 'Title'), fields: [] },
};

/** An activity this version does not know still shows, with its title and notes. */
export const activityOf = (type: string): Activity =>
  (Object.hasOwn(ACTIVITIES, type) && ACTIVITIES[type]) || { name: type, color: 'other', fields: [] };

type Named = { type: string; title: string; details: Details };

/** What the title box shows. A name kept in the details was blank, and a fallback named the entry. */
export function typedTitle({ type, title, details }: Named) {
  const field = activityOf(type).title;
  return field && field.key in details ? String(details[field.key] ?? '') : title;
}

/** The name of an entry without a title. One that already had none keeps its name until those details change. */
function fallbackTitle(start: Named, key: string, details: Details) {
  const { name, fallbacks = [] } = activityOf(start.type);
  const from = (each: Details) => fallbacks.map((key) => String(each[key] ?? '').trim()).find(Boolean) ?? name;
  const same = start.title && key in start.details && from(details) === from(start.details);
  return same ? start.title : from(details);
}

/** The title and details to save. What was not touched keeps the exact form it was saved in. */
export function named(start: Named, typed: string, details: Details) {
  const key = activityOf(start.type).title?.key;
  if (!key) return { title: start.title || activityOf(start.type).name, details };
  const untouched = typed === typedTitle(start);
  if (untouched && start.title && !(key in start.details)) return { title: start.title, details };
  if (!untouched && typed.trim()) {
    const rest = { ...details };
    delete rest[key];
    return { title: typed.trim(), details: rest };
  }
  const blank = untouched && key in start.details ? start.details[key] : '';
  return { title: fallbackTitle(start, key, details), details: { ...details, [key]: blank } };
}

export const isBlank = (value: unknown) => value == null || value === '' || value === false || Number(value) === 0;

/** One line of details, such as "Season 2, episode 5". */
export function describe({ type, title, details }: { type: string; title: string; details: Details }) {
  return activityOf(type)
    .fields.filter(({ key }) => !isBlank(details[key]) && details[key] !== title)
    .map(({ key, show = String }) => show(details[key]))
    .join(', ');
}
