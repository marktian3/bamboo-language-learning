import { describe, it, expect } from 'vitest';
import {
  computeActivitySummary,
  pointsToActivityLevel,
  buildHeatmapWeeks,
} from '@/lib/stats/activity';
import type { Passage, ReviewLogRow, Word } from '@/lib/db';

const makePassage = (overrides: Partial<Passage>): Passage => ({
  id: 'p1',
  title: 'Test',
  text: '你好世界'.repeat(100), // 400 chars -> 8 pts
  tokens: [],
  merges: [],
  phase: 'completed',
  status: 'completed',
  scrollY: 0,
  createdAt: 0,
  updatedAt: 0,
  lastOpenedAt: 0,
  ...overrides,
});

const makeReview = (reviewedAt: number, id = 'r1'): ReviewLogRow => ({
  id,
  cardId: 'c1',
  rating: 3,
  reviewedAt,
  durationMs: 1200,
  prevCard: {
    wordId: 'w1',
    type: 'recognition',
    due: 0,
    stability: 1,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: 1,
    learning_steps: 0,
    reps: 1,
    lapses: 0,
    state: 2,
    nextContextIdx: 0,
  },
});

describe('Activity stats and heatmap helpers', () => {
  it('maps daily points to 5 intensity levels', () => {
    expect(pointsToActivityLevel(0)).toBe(0);
    expect(pointsToActivityLevel(7)).toBe(1);
    expect(pointsToActivityLevel(15)).toBe(2);
    expect(pointsToActivityLevel(30)).toBe(3);
    expect(pointsToActivityLevel(60)).toBe(4);
  });

  it('combines completed passages and review logs into consecutive daily streaks', () => {
    const today = new Date(2027, 0, 5, 14, 0, 0);
    const yesterday = new Date(2027, 0, 4, 20, 0, 0).getTime();
    const twoDaysAgo = new Date(2027, 0, 3, 9, 0, 0).getTime();
    const fiveDaysAgo = new Date(2027, 0, 0, 9, 0, 0).getTime();

    const passages: Passage[] = [
      makePassage({ id: 'p1', completedAt: yesterday }),
      makePassage({ id: 'p2', phase: 'pass1', updatedAt: today.getTime() }), // incomplete: excluded
    ];
    const reviews: ReviewLogRow[] = [
      makeReview(twoDaysAgo, 'r1'),
      makeReview(fiveDaysAgo, 'r2'), // gap before twoDaysAgo
    ];
    const words: Word[] = [
      {
        id: 'w1',
        simplified: '顺其自然',
        pinyin: 'shùn qí zì rán',
        gloss: 'let nature take its course',
        breakdown: [],
        tags: [],
        status: 'active',
        encounters: 1,
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'w2',
        simplified: '暂停',
        pinyin: 'zàn tíng',
        gloss: 'pause',
        breakdown: [],
        tags: [],
        status: 'suspended',
        encounters: 1,
        createdAt: 0,
        updatedAt: 0,
      },
    ];

    // Before practicing on Jan 5, streak from Jan 3 + Jan 4 is still alive (2 days)
    const summary = computeActivitySummary(passages, reviews, words, today);
    expect(summary.currentStreak).toBe(2);
    expect(summary.totalCharsRead).toBe(400);
    expect(summary.totalWordsSaved).toBe(1); // suspended excluded

    // Once user reviews a card today (Jan 5), streak advances to 3 days
    const updated = computeActivitySummary(
      passages,
      [...reviews, makeReview(today.getTime(), 'r3')],
      words,
      today
    );
    expect(updated.currentStreak).toBe(3);
  });

  it('builds Sunday-aligned week columns ending in the current week', () => {
    const now = new Date(2027, 0, 5, 12, 0, 0); // Tuesday Jan 5, 2027
    const weeks = buildHeatmapWeeks(new Map(), 24, now);
    expect(weeks).toHaveLength(24);
    expect(weeks[0].days).toHaveLength(7);
    expect(weeks[0].days[0].date.getDay()).toBe(0); // Sunday
    // Wednesday..Saturday of current week are marked as future
    const lastWeek = weeks[weeks.length - 1];
    expect(lastWeek.days[2].isFuture).toBe(false); // Tue
    expect(lastWeek.days[3].isFuture).toBe(true); // Wed
  });
});
