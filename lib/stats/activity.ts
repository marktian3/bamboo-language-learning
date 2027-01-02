import type { Passage, ReviewLogRow, Word } from '@/lib/db';

export type ActivityLevel = 0 | 1 | 2 | 3 | 4;

export interface DailyActivity {
  dateKey: string; // YYYY-MM-DD in local time
  reviewsCount: number;
  charsRead: number;
  passagesCompleted: number;
  points: number;
  level: ActivityLevel;
}

export interface ActivitySummary {
  currentStreak: number;
  totalCharsRead: number;
  totalWordsSaved: number;
  byDate: Map<string, DailyActivity>;
}

/**
 * Formats a Date or epoch timestamp into a local YYYY-MM-DD key.
 */
export function toLocalDateKey(input: Date | number): string {
  const d = typeof input === 'number' ? new Date(input) : input;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function countReadableChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export function pointsToActivityLevel(points: number): ActivityLevel {
  if (points <= 0) return 0;
  if (points < 10) return 1;
  if (points < 25) return 2;
  if (points < 50) return 3;
  return 4;
}

function stepLocalDay(date: Date, deltaDays: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + deltaDays);
}

/**
 * Computes daily activity buckets, consecutive daily streak, and headline totals
 * from completed passages, review logs, and saved words.
 */
export function computeActivitySummary(
  passages: Passage[],
  reviewLogs: ReviewLogRow[],
  words: Word[],
  now: Date = new Date()
): ActivitySummary {
  const byDate = new Map<string, DailyActivity>();

  const ensureDay = (dateKey: string): DailyActivity => {
    let entry = byDate.get(dateKey);
    if (!entry) {
      entry = {
        dateKey,
        reviewsCount: 0,
        charsRead: 0,
        passagesCompleted: 0,
        points: 0,
        level: 0,
      };
      byDate.set(dateKey, entry);
    }
    return entry;
  };

  for (const log of reviewLogs) {
    const key = toLocalDateKey(log.reviewedAt);
    const day = ensureDay(key);
    day.reviewsCount += 1;
  }

  let totalCharsRead = 0;
  for (const p of passages) {
    if (p.phase !== 'completed') continue;
    const chars = countReadableChars(p.text);
    totalCharsRead += chars;

    const timestamp = p.completedAt ?? p.updatedAt ?? p.createdAt;
    const key = toLocalDateKey(timestamp);
    const day = ensureDay(key);
    day.charsRead += chars;
    day.passagesCompleted += 1;
  }

  for (const day of byDate.values()) {
    const readingPoints =
      day.passagesCompleted > 0 ? Math.max(1, Math.round(day.charsRead / 50)) : 0;
    day.points = day.reviewsCount + readingPoints;
    day.level = pointsToActivityLevel(day.points);
  }

  // Consecutive daily streak: active if user practiced today OR yesterday (so morning opens don't show 0 before today's session)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDateKey(today);
  const yesterday = stepLocalDay(today, -1);
  const yesterdayKey = toLocalDateKey(yesterday);

  let currentStreak = 0;
  let cursor: Date | null = null;
  if ((byDate.get(todayKey)?.points ?? 0) > 0) {
    cursor = today;
  } else if ((byDate.get(yesterdayKey)?.points ?? 0) > 0) {
    cursor = yesterday;
  }

  while (cursor) {
    const key = toLocalDateKey(cursor);
    if ((byDate.get(key)?.points ?? 0) > 0) {
      currentStreak += 1;
      cursor = stepLocalDay(cursor, -1);
    } else {
      break;
    }
  }

  const totalWordsSaved = words.filter(
    w => w.status === 'active' || w.status === 'known'
  ).length;

  return {
    currentStreak,
    totalCharsRead,
    totalWordsSaved,
    byDate,
  };
}

export interface HeatmapWeek {
  days: {
    date: Date;
    dateKey: string;
    isFuture: boolean;
    activity: DailyActivity | null;
  }[];
  monthLabel?: string;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Builds a Sunday-aligned week grid ending in the current week (like GitHub's contribution graph).
 */
export function buildHeatmapWeeks(
  byDate: Map<string, DailyActivity>,
  weekCount: number,
  now: Date = new Date()
): HeatmapWeek[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOfWeek = today.getDay(); // 0 = Sunday .. 6 = Saturday
  const endOfCurrentWeek = stepLocalDay(today, 6 - dayOfWeek);
  const startDate = stepLocalDay(endOfCurrentWeek, -(weekCount * 7 - 1));

  const weeks: HeatmapWeek[] = [];
  let lastLabeledMonth = -1;

  for (let w = 0; w < weekCount; w++) {
    const days: HeatmapWeek['days'] = [];
    let monthLabel: string | undefined;

    for (let d = 0; d < 7; d++) {
      const cellDate = stepLocalDay(startDate, w * 7 + d);
      const dateKey = toLocalDateKey(cellDate);
      const isFuture = cellDate.getTime() > today.getTime();

      if (d === 0) {
        const m = cellDate.getMonth();
        if (m !== lastLabeledMonth && (w === 0 ? cellDate.getDate() <= 14 : cellDate.getDate() <= 7)) {
          monthLabel = SHORT_MONTHS[m];
          lastLabeledMonth = m;
        }
      }

      days.push({
        date: cellDate,
        dateKey,
        isFuture,
        activity: byDate.get(dateKey) ?? null,
      });
    }

    weeks.push({ days, monthLabel });
  }

  return weeks;
}
