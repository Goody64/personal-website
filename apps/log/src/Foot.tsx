import type { ReactNode } from 'react';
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

/** What just happened and what still waits, always in view. */
export function Foot({ log, children }: { log: Log; children?: ReactNode }) {
  return (
    <div className="foot">
      <div className="message" role="status">
        {log.isOld && (
          <>
            <span>Could not refresh, so this may be out of date.</span>
            <button type="button" onClick={log.retry}>
              Refresh
            </button>
          </>
        )}
      </div>
      <NotSaved waiting={log.waiting} />
      <Message notice={log.notice} />
      {children}
    </div>
  );
}
