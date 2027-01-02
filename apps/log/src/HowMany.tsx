import type { Draft } from './db';

const MOST_EPISODES = 50;

/** A run of episodes becomes one entry each. */
export const inARow = (draft: Draft, count: number): Draft[] =>
  Array.from({ length: count }, (_, i) =>
    i ? { ...draft, details: { ...draft.details, episode: Number(draft.details.episode) + i } } : draft,
  );

export function HowMany({ count, setCount }: { count: number; setCount: (count: number) => void }) {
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
