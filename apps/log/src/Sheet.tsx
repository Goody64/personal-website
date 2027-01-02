import { useEffect, useRef, type ReactNode } from 'react';

/** A dialog that asks before throwing away something typed. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const typed = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close(); // gives focus back to what opened it
  }, []);

  const leave = () => {
    if (!typed.current || confirm('Discard what you typed?')) onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="sheet-title"
      onInput={() => {
        typed.current = true;
      }}
      onCancel={(event) => {
        event.preventDefault();
        leave();
      }}
      onClose={() => {
        if (dialog.current && !dialog.current.open) onClose(); // a browser may close it without asking
      }}
    >
      <div className="bar">
        <h2 id="sheet-title">{title}</h2>
        <button type="button" onClick={leave}>
          Cancel
        </button>
      </div>
      {children}
    </dialog>
  );
}
