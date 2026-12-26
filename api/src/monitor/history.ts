export const HISTORY_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
// shortcut: os dias viram à meia-noite de Brasília (UTC-3) para todo mundo, trocar por fuso da conta se houver uso fora do país
const OFFSET_MS = 3 * 60 * 60 * 1000;

export interface Outage {
  startedAt: Date;
  endedAt: Date | null;
}

export interface History {
  days: (number | null)[];
  uptime: number | null;
}

const startOfDay = (time: number) => Math.floor((time - OFFSET_MS) / DAY_MS) * DAY_MS + OFFSET_MS;

export const historyStart = (now: Date) => new Date(startOfDay(now.getTime()) - (HISTORY_DAYS - 1) * DAY_MS);

export function readHistory(outages: Outage[], since: Date, now: Date): History {
  const firstDay = historyStart(now).getTime();
  const watchedFrom = Math.max(since.getTime(), firstDay);
  const secondsDown = (from: number, to: number) =>
    outages.reduce((total, { startedAt, endedAt }) => {
      const start = Math.max(startedAt.getTime(), from);
      const end = Math.min((endedAt ?? now).getTime(), to);
      return total + Math.max(0, end - start) / 1000;
    }, 0);

  const days = Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const from = firstDay + index * DAY_MS;
    return from + DAY_MS <= since.getTime() ? null : Math.round(secondsDown(from, from + DAY_MS));
  });
  const watchedSeconds = (now.getTime() - watchedFrom) / 1000;
  return {
    days,
    uptime: watchedSeconds > 0 ? 1 - secondsDown(watchedFrom, now.getTime()) / watchedSeconds : null,
  };
}
