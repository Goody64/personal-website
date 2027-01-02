// Days are YYYY-MM-DD and months YYYY-MM, in the person's own time zone.
import { useEffect, useState } from 'react';

const two = (n: number) => String(n).padStart(2, '0');

/** The calendar day where the person is. */
export function localDay(date: Date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Midday, so a clock change cannot move it to another day. */
export function dateOf(day: string) {
  return new Date(`${day}T12:00`);
}

export const monthOf = (day: string) => day.slice(0, 7);

export function shiftMonth(month: string, by: number) {
  const date = dateOf(`${month}-01`);
  date.setMonth(date.getMonth() + by);
  return monthOf(localDay(date));
}

export function daysIn(month: string) {
  const end = dateOf(`${month}-01`);
  end.setMonth(end.getMonth() + 1, 0);
  const last = end.getDate();
  return Array.from({ length: last }, (_, i) => `${month}-${two(i + 1)}`);
}

/** Today, kept right while a tab stays open overnight. */
function useToday() {
  const [today, setToday] = useState(() => localDay(new Date()));
  useEffect(() => {
    const check = () => setToday(localDay(new Date()));
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}

function dayInAddress(today: string) {
  const day = location.hash.slice(1);
  const openedOn: unknown = history.state?.openedOn;
  if (openedOn && openedOn !== today) return null;
  return /^\d{4}-\d\d-\d\d$/.test(day) && localDay(dateOf(day)) === day ? day : null;
}

/**
 * The day on screen. Any day but today is kept in the address, so a reload stays there,
 * but only until midnight: the next day always opens on today. Another screen uses the address itself.
 */
export function useDay(isOnScreen: boolean) {
  const today = useToday();
  const [picked, setPicked] = useState(() => ({ day: dayInAddress(today), openedOn: today }));
  const [wasOnScreen, setWasOnScreen] = useState(isOnScreen);
  if (wasOnScreen !== isOnScreen) {
    setWasOnScreen(isOnScreen);
    if (isOnScreen) setPicked({ day: dayInAddress(today), openedOn: today }); // after Back, or the link to it
  }
  const day = (picked.openedOn === today && picked.day) || today;

  useEffect(() => {
    if (!isOnScreen) return;
    history.replaceState({ openedOn: today }, '', day === today ? location.pathname : `#${day}`);
  }, [day, today, isOnScreen]);
  return { today, day, pick: (to: string) => setPicked({ day: to, openedOn: today }) };
}
