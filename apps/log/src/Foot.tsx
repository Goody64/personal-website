import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { dateOf } from './day';
import type { Entry } from './db';
import { counted } from './groups';
import type { Log, Notice } from './useLog';

function Message({ notice }: { notice: Notice | null }) {
  return (
    <div className={notice?.failed ? 'message problem' : 'message'} role="status">
      {notice && <span>{notice.text}</span>}
      {notice?.action && (
        <button type="button" onClick={notice.action.run}>
          {notice.action.label}
        </button>
      )}
    </div>
  );
}

/** What is not saved, whatever day it is on. */
function NotSaved({ waiting }: { waiting: Entry[] }) {
  const late = waiting.filter((entry) => entry.waiting === 'late');
  const refused = waiting.find((entry) => entry.waiting === 'refused');
  const day = refused && dateOf(refused.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  return (
    <>
      {!!late.length && <p>{counted(late.length)} not saved yet</p>}
      {refused && (
        <p role="alert">
          {refused.title} on {day} could not be saved. Open it and correct it.
        </p>
      )}
    </>
  );
}

type Heading = RefObject<HTMLHeadingElement | null>;

/** Says that the entries may have changed since. Focus goes to the heading when the button goes away with it. */
function Old({ log, heading }: { log: Log; heading: Heading }) {
  const refresh = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = refresh.current;
    const title = heading.current;
    return () => {
      if (button === document.activeElement) title?.focus({ preventScroll: true });
    };
  }, [heading]);
  return (
    <>
      <span>{log.isRefreshing ? 'Refreshing…' : 'Could not refresh, so this may be out of date.'}</span>
      <button ref={refresh} type="button" onClick={log.retry}>
        Refresh
      </button>
    </>
  );
}

/** What just happened and what still waits, always in view. */
export function Foot({ log, heading, children }: { log: Log; heading: Heading; children?: ReactNode }) {
  return (
    <div className="foot">
      <div className="message" role="status">
        {log.isOld && <Old log={log} heading={heading} />}
      </div>
      <NotSaved waiting={log.waiting} />
      <Message notice={log.notice} />
      {children}
    </div>
  );
}
