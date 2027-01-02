import { useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';

type Props = {
  title: string;
  /** While saving, it cannot be closed, so a failure is always seen. */
  busy: boolean;
  onClose: () => void;
  onBack?: () => void;
  children: ReactNode;
};

/** A dialog that asks before throwing away something typed. */
export function Sheet({ title, busy, onClose, onBack, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const typed = useRef(false);

  // A layout effect, because focus only returns to what opened it while it is still on the page.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    typed.current = false;
    if (!dialog.current?.querySelector('form :focus')) heading.current?.focus();
  }, [title]);

  const leave = (to: () => void) => {
    if (!busy && (!typed.current || confirm('Discard what you typed?'))) to();
  };
  const tapOutside = ({ target, clientX, clientY }: MouseEvent) => {
    const box = dialog.current?.getBoundingClientRect();
    if (target !== dialog.current || !box) return;
    const inside = clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom;
    if (!inside) leave(onClose);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="sheet-title"
      onInput={() => {
        typed.current = true;
      }}
      onClick={tapOutside}
      onCancel={(event) => {
        event.preventDefault();
        leave(onClose);
      }}
      onClose={() => {
        // After Escape a few times in a row, browsers close it whatever was answered.
        if (dialog.current && !dialog.current.open) dialog.current.showModal();
      }}
    >
      <div className="bar">
        <h2 id="sheet-title" ref={heading} tabIndex={-1}>
          {title}
        </h2>
        {onBack && (
          <button type="button" disabled={busy} onClick={() => leave(onBack)}>
            Back
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => leave(onClose)}>
          Cancel
        </button>
      </div>
      {children}
    </dialog>
  );
}
