import React, { useMemo, useState } from 'react';
import { Flame } from 'lucide-react';
import {
  buildHeatmapWeeks,
  toLocalDateKey,
  type ActivityLevel,
  type ActivitySummary,
  type DailyActivity,
  type HeatmapWeek,
} from '@/lib/stats/activity';
import { cn } from '@/lib/utils';

interface ActivityHeatmapProps {
  summary: ActivitySummary;
}

const LEVEL_BACKGROUNDS: Record<ActivityLevel, string> = {
  0: 'var(--surface-hover)',
  1: 'color-mix(in srgb, var(--primary) 28%, var(--surface-hover))',
  2: 'color-mix(in srgb, var(--primary) 54%, var(--surface-hover))',
  3: 'color-mix(in srgb, var(--primary) 78%, var(--surface-hover))',
  4: 'var(--primary)',
};

function formatDayCaption(date: Date, activity: DailyActivity | null): string {
  const dateStr = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  if (!activity || activity.points === 0) {
    return `${dateStr} · No reading or reviews`;
  }

  const parts: string[] = [dateStr];
  if (activity.charsRead > 0) {
    parts.push(`${activity.charsRead.toLocaleString()} chars read`);
  }
  if (activity.reviewsCount > 0) {
    parts.push(
      `${activity.reviewsCount} ${activity.reviewsCount === 1 ? 'card' : 'cards'} reviewed`
    );
  }
  return parts.join(' · ');
}

function HeatmapGrid({
  weeks,
  selectedDateKey,
  todayKey,
  onSelectDay,
}: {
  weeks: HeatmapWeek[];
  selectedDateKey: string | null;
  todayKey: string;
  onSelectDay: (date: Date, dateKey: string, activity: DailyActivity | null) => void;
}) {
  return (
    <div className="space-y-1">
      {/* Month labels */}
      <div
        className="grid gap-[3px] text-[10px] text-[var(--ink-muted)] leading-none h-3.5 select-none"
        style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
      >
        {weeks.map((week, wIdx) => (
          <div key={wIdx} className="overflow-visible whitespace-nowrap">
            {week.monthLabel || ''}
          </div>
        ))}
      </div>

      {/* Week columns × 7 days */}
      <div
        className="grid gap-[3px]"
        style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
      >
        {weeks.map((week, wIdx) => (
          <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
            {week.days.map(day => {
              if (day.isFuture) {
                return <div key={day.dateKey} className="aspect-square rounded-[2px] opacity-0" />;
              }

              const level: ActivityLevel = day.activity?.level ?? 0;
              const isSelected = selectedDateKey === day.dateKey;
              const isToday = day.dateKey === todayKey;
              const label = formatDayCaption(day.date, day.activity);

              return (
                <button
                  type="button"
                  key={day.dateKey}
                  title={label}
                  aria-label={label}
                  onMouseEnter={() => onSelectDay(day.date, day.dateKey, day.activity)}
                  onFocus={() => onSelectDay(day.date, day.dateKey, day.activity)}
                  onClick={() => onSelectDay(day.date, day.dateKey, day.activity)}
                  style={{ backgroundColor: LEVEL_BACKGROUNDS[level] }}
                  className={cn(
                    'aspect-square w-full rounded-[2px] transition-transform focus:outline-none cursor-pointer',
                    (isSelected || (selectedDateKey === null && isToday)) &&
                      'ring-1 ring-[var(--ink)]/50'
                  )}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ActivityHeatmap({ summary }: ActivityHeatmapProps) {
  const now = useMemo(() => new Date(), []);
  const today = useMemo(
    () => new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    [now]
  );
  const todayKey = useMemo(() => toLocalDateKey(today), [today]);

  const desktopWeeks = useMemo(
    () => buildHeatmapWeeks(summary.byDate, 52, now),
    [summary.byDate, now]
  );
  const mobileWeeks = useMemo(
    () => buildHeatmapWeeks(summary.byDate, 24, now),
    [summary.byDate, now]
  );

  const [inspected, setInspected] = useState<{
    date: Date;
    dateKey: string;
    activity: DailyActivity | null;
  } | null>(null);

  const activeCaption = inspected
    ? formatDayCaption(inspected.date, summary.byDate.get(inspected.dateKey) ?? inspected.activity)
    : formatDayCaption(today, summary.byDate.get(todayKey) ?? null);

  return (
    <section
      aria-label="Reading and review activity"
      onMouseLeave={() => setInspected(null)}
      className="bg-[var(--surface)] p-5 sm:p-6 rounded-2xl border border-[var(--border)] shadow-xs space-y-4"
    >
      {/* Top Row: 3 Core Metrics */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-6 sm:gap-8">
          <div>
            <div className="text-[11px] font-medium text-[var(--ink-muted)]">Streak</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Flame
                className={cn(
                  'w-4 h-4',
                  summary.currentStreak > 0
                    ? 'text-orange-500 fill-orange-500'
                    : 'text-[var(--ink-faint)]'
                )}
              />
              <span className="text-lg font-bold font-mono text-[var(--ink)]">
                {summary.currentStreak}
              </span>
              <span className="text-xs text-[var(--ink-muted)]">
                {summary.currentStreak === 1 ? 'day' : 'days'}
              </span>
            </div>
          </div>

          <div className="h-7 w-px bg-[var(--border)]" />

          <div>
            <div className="text-[11px] font-medium text-[var(--ink-muted)]">Characters Read</div>
            <div className="text-lg font-bold font-mono text-[var(--ink)] mt-0.5">
              {summary.totalCharsRead.toLocaleString()}
            </div>
          </div>

          <div className="h-7 w-px bg-[var(--border)]" />

          <div>
            <div className="text-[11px] font-medium text-[var(--ink-muted)]">Words Saved</div>
            <div className="text-lg font-bold font-mono text-[var(--ink)] mt-0.5">
              {summary.totalWordsSaved.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Subtle Legend */}
        <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)] select-none">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as ActivityLevel[]).map(lvl => (
            <span
              key={lvl}
              style={{ backgroundColor: LEVEL_BACKGROUNDS[lvl] }}
              className="w-2.5 h-2.5 rounded-[2px] inline-block"
            />
          ))}
          <span>More</span>
        </div>
      </div>

      {/* Responsive Heatmap Grid (24 weeks on mobile, 52 weeks on desktop) */}
      <div className="sm:hidden">
        <HeatmapGrid
          weeks={mobileWeeks}
          selectedDateKey={inspected?.dateKey ?? null}
          todayKey={todayKey}
          onSelectDay={(date, dateKey, activity) => setInspected({ date, dateKey, activity })}
        />
      </div>
      <div className="hidden sm:block">
        <HeatmapGrid
          weeks={desktopWeeks}
          selectedDateKey={inspected?.dateKey ?? null}
          todayKey={todayKey}
          onSelectDay={(date, dateKey, activity) => setInspected({ date, dateKey, activity })}
        />
      </div>

      {/* Quiet 1-line Day Caption + Mobile Legend */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)] pt-0.5">
        <span className="truncate">{activeCaption}</span>

        <div className="flex sm:hidden items-center gap-1 shrink-0 select-none">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as ActivityLevel[]).map(lvl => (
            <span
              key={lvl}
              style={{ backgroundColor: LEVEL_BACKGROUNDS[lvl] }}
              className="w-2.5 h-2.5 rounded-[2px] inline-block"
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </section>
  );
}
