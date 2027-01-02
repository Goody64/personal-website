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
};
export const COLORS = ['watch', 'play', 'move', 'read', 'out', 'work', 'other'] as const;
export type Activity = {
  name: string;
  color: (typeof COLORS)[number];
  /** The field that names the entry. It is kept as the title, not in the details. */
  title?: Field;
  /** What names an entry when that is left blank. */
  fallbacks?: string[];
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

const minutes = number('duration', 'Minutes', (v) => `${v} min`);
const dollars = (required = false) => number('amount', 'Amount ($)', (v) => `$${Number(v).toFixed(2)}`, required);
const repeat = (word: string, label: string) => number('repeat', label, (v) => `${word} ${v === true ? 1 : v}`);

const WORK_KINDS = ['Meeting', 'Coding', 'Admin', 'Email', 'Review', 'Planning', 'Documentation', 'Interview'];
const SCHOOL_KINDS = ['Assignment', 'Exam', 'Lecture', 'Study', 'Reading', 'Lab', 'Research', 'Group project'];
const OWN_KINDS = ['Side project', 'Hobby', 'Learning', 'Building', 'Writing', 'Design', 'Other'];

export const ACTIVITIES: Record<string, Activity> = {
  tv: {
    name: 'TV show',
    color: 'watch',
    title: name('show', 'Show'),
    fields: [
      number('season', 'Season', (v) => `Season ${v}`),
      number('episode', 'Episode', (v) => `episode ${v}`),
      repeat('Rewatch', 'Times watched before'),
    ],
  },
  movie: {
    name: 'Movie',
    color: 'watch',
    title: name('title', 'Movie'),
    fields: [number('rating', 'Rating out of 10', (v) => `${v}/10`), repeat('Rewatch', 'Times watched before')],
  },
  sports: {
    name: 'Sports',
    color: 'watch',
    title: name('event', 'Event or match'),
    fallbacks: ['sport'],
    keep: ['sport'],
    fields: [
      name('sport', 'Sport'),
      choice('venue', 'How', ['In Person', 'TV', 'Stream', 'Online']),
      text('location', 'Location or platform'),
      text('teams', 'Teams'),
    ],
  },
  game: {
    name: 'Gaming',
    color: 'play',
    title: name('game', 'Game'),
    fields: [minutes, repeat('Replay', 'Times played before')],
  },
  golf: {
    name: 'Golf',
    color: 'move',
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
    title: name('location', 'Gym or place'),
    fields: [minutes, text('hardestGrade', 'Hardest grade')],
  },
  workout: { name: 'Workout', color: 'move', title: name('type', 'Workout'), fields: [minutes] },
  run: { name: 'Run', color: 'move', fields: [number('distance', 'Miles', (v) => `${v} mi`, true), minutes] },
  book: {
    name: 'Reading',
    color: 'read',
    title: name('title', 'Book'),
    fields: [
      number('pages', 'Pages read', (v) => `${v} pages`),
      minutes,
      { key: 'finished', label: 'Finished it', kind: 'check', show: () => 'Finished' },
      repeat('Re-read', 'Times read before'),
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
    title: name('title', 'What you worked on'),
    fallbacks: ['project', 'subtype'],
    keep: ['category', 'subtype', 'project'],
    fields: [
      choice('category', 'Category', ['Job', 'School', 'Personal']),
      text('subtype', 'Kind', { options: [...WORK_KINDS, ...SCHOOL_KINDS, ...OWN_KINDS] }),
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
export const activityOf = (type: string): Activity => ACTIVITIES[type] ?? { name: type, color: 'other', fields: [] };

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

const isBlank = (value: unknown) => value == null || value === '' || value === false || Number(value) === 0;

/** One line of details, such as "Season 2, episode 5". */
export function describe({ type, title, details }: { type: string; title: string; details: Details }) {
  return activityOf(type)
    .fields.filter(({ key }) => !isBlank(details[key]) && details[key] !== title)
    .map(({ key, show = String }) => show(details[key]))
    .join(', ');
}
