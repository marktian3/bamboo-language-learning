import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { nanoid } from 'nanoid';
import { db, type Passage } from '@/lib/db';
import {
  fetchFeedItems,
  FEED_CATEGORY_LABELS,
  type FeedCategory,
  type FeedItem,
} from '@/lib/feed';
import { normalizeChineseText } from '@/lib/segment/normalize';
import { segmentTextWithDictionary } from '@/lib/segment/segmenter';
import { ArrowRight, Sparkles, PenLine } from 'lucide-react';
import { cn } from '@/lib/utils';

type SortOption = 'newest' | 'easiest' | 'hardest';
type StatusFilter = 'unread' | 'completed' | 'all';

export default function LibraryFeedPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | FeedCategory>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('unread');
  const [sortBy, setSortBy] = useState<SortOption>('easiest');

  useEffect(() => {
    fetchFeedItems()
      .then(data => {
        setItems(data);
        setLoading(false);
      })
      .catch(err => {
        setError(err instanceof Error ? err.message : 'Unable to load library');
        setLoading(false);
      });
  }, []);

  const passages = useLiveQuery(() => db.passages.toArray(), [], []);
  const activeWords = useLiveQuery(
    () => db.words.where('status').equals('active').toArray(),
    [],
    []
  );

  // Map feedId -> existing user Passage so clicking reopens progress instead of duplicating
  const passageByFeedId = useMemo(() => {
    const map = new Map<string, Passage>();
    for (const p of passages) {
      if (p.sourceFeedId) {
        map.set(p.sourceFeedId, p);
      }
    }
    return map;
  }, [passages]);

  const categoryItems = useMemo(
    () =>
      categoryFilter === 'all'
        ? items
        : items.filter(item => item.category === categoryFilter),
    [items, categoryFilter]
  );

  const completedInCategoryCount = useMemo(
    () =>
      categoryItems.filter(item => passageByFeedId.get(item.id)?.phase === 'completed').length,
    [categoryItems, passageByFeedId]
  );

  const filteredItems = useMemo(() => {
    const byStatus = categoryItems.filter(item => {
      const isCompleted = passageByFeedId.get(item.id)?.phase === 'completed';
      if (statusFilter === 'unread') return !isCompleted;
      if (statusFilter === 'completed') return isCompleted;
      return true;
    });

    return [...byStatus].sort((a, b) => {
      if (sortBy === 'easiest') {
        return a.difficulty - b.difficulty || b.publishedAt.localeCompare(a.publishedAt);
      }
      if (sortBy === 'hardest') {
        return b.difficulty - a.difficulty || b.publishedAt.localeCompare(a.publishedAt);
      }
      return b.publishedAt.localeCompare(a.publishedAt);
    });
  }, [categoryItems, passageByFeedId, statusFilter, sortBy]);

  const countRecycledWords = (text: string): number => {
    if (activeWords.length === 0) return 0;
    let count = 0;
    for (const w of activeWords) {
      if (text.includes(w.simplified)) count++;
    }
    return count;
  };

  const handleOpenFeedItem = async (item: FeedItem) => {
    if (openingId) return;

    const existing = passageByFeedId.get(item.id);
    if (existing) {
      navigate(`/read/${existing.id}`);
      return;
    }

    setOpeningId(item.id);
    try {
      const normalized = normalizeChineseText(item.text);
      const tokens = await segmentTextWithDictionary(normalized);
      const now = Date.now();
      const id = nanoid(10);

      const passage: Passage = {
        id,
        sourceFeedId: item.id,
        title: item.title,
        text: normalized,
        tokens,
        merges: [],
        phase: 'pass1',
        status: 'pass1',
        scrollY: 0,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
      };

      await db.passages.add(passage);
      navigate(`/read/${id}`);
    } finally {
      setOpeningId(null);
    }
  };

  const categories: { id: 'all' | FeedCategory; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'chengyu', label: FEED_CATEGORY_LABELS.chengyu },
    { id: 'phrases', label: FEED_CATEGORY_LABELS.phrases },
    { id: 'world', label: FEED_CATEGORY_LABELS.world },
    { id: 'classics', label: FEED_CATEGORY_LABELS.classics },
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)] font-serif">
            Library
          </h1>
          <p className="text-sm text-[var(--ink-muted)] mt-1">
            Curated everyday idioms, cultural expressions, and real-world Mandarin stories.
          </p>
        </div>

        <Link
          to="/"
          className="self-start sm:self-auto px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--ink)] transition flex items-center gap-1.5"
        >
          <PenLine className="w-3.5 h-3.5 text-[var(--primary)]" />
          <span>Paste your own text</span>
        </Link>
      </div>

      {/* Category Filter Pills, Status Filter & Sort */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {categories.map(cat => {
            const active = categoryFilter === cat.id;
            return (
              <button
                type="button"
                key={cat.id}
                onClick={() => setCategoryFilter(cat.id)}
                className={cn(
                  'px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer',
                  active
                    ? 'bg-[var(--primary)] text-white shadow-xs'
                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                )}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status segmented control */}
          <div className="inline-flex items-center p-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs">
            {(
              [
                { id: 'unread', label: 'To Read' },
                {
                  id: 'completed',
                  label:
                    completedInCategoryCount > 0
                      ? `Completed (${completedInCategoryCount})`
                      : 'Completed',
                },
                { id: 'all', label: 'All' },
              ] as const
            ).map(opt => {
              const active = statusFilter === opt.id;
              return (
                <button
                  type="button"
                  key={opt.id}
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-medium transition cursor-pointer',
                    active
                      ? 'bg-[var(--primary-tint)] text-[var(--primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)] shrink-0">
            <label htmlFor="library-sort">Sort:</label>
            <select
              id="library-sort"
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--focus)]"
            >
              <option value="easiest">Easiest → Hardest</option>
              <option value="newest">Newest first</option>
              <option value="hardest">Hardest → Easiest</option>
            </select>
          </div>
        </div>
      </div>

      {/* Feed Grid */}
      {loading ? (
        <div className="py-16 text-center text-sm text-[var(--ink-muted)]">
          Loading library...
        </div>
      ) : error ? (
        <div className="py-12 text-center text-sm text-[var(--danger)]">{error}</div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-[var(--surface)] p-10 rounded-2xl border border-[var(--border)] text-center space-y-3">
          <p className="text-sm font-semibold text-[var(--ink)]">
            {statusFilter === 'unread'
              ? 'You’ve completed every passage here!'
              : 'No completed passages here yet.'}
          </p>
          <p className="text-xs text-[var(--ink-muted)]">
            {statusFilter === 'unread'
              ? 'Pick another category or revisit a finished reading.'
              : 'Finish a passage in the reader and it will show up here.'}
          </p>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'unread' ? 'completed' : 'unread')}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--primary-tint)] text-[var(--primary)] hover:opacity-90 transition cursor-pointer"
          >
            {statusFilter === 'unread' ? 'Show completed' : 'Browse unread'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filteredItems.map(item => {
            const existing = passageByFeedId.get(item.id);
            const charCount = item.text.replace(/\s+/g, '').length;
            const recycledCount = countRecycledWords(item.text);
            const isOpening = openingId === item.id;

            return (
              <button
                type="button"
                key={item.id}
                onClick={() => handleOpenFeedItem(item)}
                disabled={Boolean(openingId)}
                className="group text-left bg-[var(--surface)] p-5 rounded-xl border border-[var(--border)] hover:border-[var(--primary)]/60 transition shadow-xs hover:shadow-sm cursor-pointer flex flex-col justify-between gap-4 disabled:opacity-60"
              >
                <div className="space-y-2">
                  {/* Top metadata badges */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--primary-tint)] text-[var(--primary)] font-semibold">
                        {item.hsk}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--surface-hover)] text-[var(--ink-muted)] font-medium">
                        {FEED_CATEGORY_LABELS[item.category]}
                      </span>
                    </div>

                    {existing && (
                      <span
                        className={cn(
                          'text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0',
                          existing.phase === 'completed'
                            ? 'bg-[var(--primary-tint)] text-[var(--primary)] font-semibold'
                            : 'bg-[var(--surface-hover)] text-[var(--ink-muted)]'
                        )}
                      >
                        {existing.phase === 'completed' ? '✓ Completed' : '○ In progress'}
                      </span>
                    )}
                  </div>

                  {/* Title & Subtitle */}
                  <div>
                    <h2 className="font-serif text-lg font-bold text-[var(--ink)] group-hover:text-[var(--primary)] transition leading-snug">
                      {item.title}
                    </h2>
                    {item.subtitle && item.category !== 'world' && (
                      <p className="text-xs font-serif text-[var(--ink-muted)] mt-0.5">
                        {item.subtitle}
                      </p>
                    )}
                  </div>

                  {/* Summary */}
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed line-clamp-2">
                    {item.summary}
                  </p>
                </div>

                {/* Footer */}
                <div className="pt-2.5 border-t border-[var(--border)]/70 flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                  <div className="flex items-center gap-2">
                    <span>{charCount} chars</span>
                    {recycledCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[var(--primary)] font-medium">
                        <Sparkles className="w-3 h-3" />
                        <span>
                          {recycledCount} {recycledCount === 1 ? 'word' : 'words'} you&apos;re learning
                        </span>
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--primary)]">
                    <span>
                      {isOpening
                        ? 'Opening...'
                        : existing
                        ? existing.phase === 'completed'
                          ? 'Read again'
                          : 'Continue'
                        : 'Read'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
