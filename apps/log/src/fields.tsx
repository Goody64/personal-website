// One form control per field, and reading them back.
import { useId } from 'react';
import type { Details, Field } from './activities';

function asText(value: unknown) {
  if (value == null || value === false) return '';
  return value === true ? '1' : String(value);
}

/** An old value that is not a number, such as "120/80", is kept and edited as text. */
const isNumber = (field: Field, value: unknown) => field.kind === 'number' && !Number.isNaN(Number(asText(value)));

export function Control({ field, value }: { field: Field; value: unknown }) {
  const list = useId();
  const { key, label, options, required } = field;
  if (field.kind === 'check') {
    return (
      <label className="check">
        <input type="checkbox" name={key} defaultChecked={!!value} />
        {label}
      </label>
    );
  }
  if (field.kind === 'choice') {
    const choices = new Set(['', ...(options ?? []), asText(value)]); // an old value outside the list stays
    return (
      <label>
        {label}
        <select name={key} defaultValue={asText(value)}>
          {[...choices].map((choice) => (
            <option key={choice} value={choice}>
              {choice || 'Not set'}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const kind = isNumber(field, value) ? ({ type: 'number', step: 'any', inputMode: 'decimal' } as const) : {};
  return (
    <label>
      {label}
      <input
        name={key}
        {...kind}
        defaultValue={asText(value)}
        required={required}
        list={options && list}
        autoComplete="off"
      />
      {options && (
        <datalist id={list}>
          {options.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      )}
    </label>
  );
}

function readField(field: Field, form: FormData, old: unknown) {
  if (field.kind === 'check') {
    const checked = form.has(field.key);
    return checked === !!old ? old : checked;
  }
  const typed = String(form.get(field.key) ?? '').trim();
  if (typed === asText(old)) return old; // untouched values keep the exact form they were saved in
  if (!typed) return undefined;
  return field.kind === 'number' && !Number.isNaN(Number(typed)) ? Number(typed) : typed;
}

/** The details after an edit. Anything this form does not show is kept. */
export function readDetails(fields: Field[], form: FormData, old: Details): Details {
  const details = { ...old };
  for (const field of fields) {
    const value = readField(field, form, old[field.key]);
    if (value === undefined) delete details[field.key];
    else details[field.key] = value;
  }
  return details;
}
