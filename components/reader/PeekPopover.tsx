import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { parsePinyinSyllables, getToneColor } from '@/lib/dict/pinyin';
import { type GlossItem } from '@/lib/db';

interface PeekPopoverProps {
  word: string;
  pinyinStr: string;
  glossItem?: GlossItem | null;
  anchorRect: DOMRect;
  onShowMeaning: () => void;
  onClose: () => void;
  toneColorsEnabled: boolean;
}

export function PeekPopover({
  word,
  pinyinStr,
  glossItem,
  anchorRect,
  onShowMeaning,
  onClose,
  toneColorsEnabled,
}: PeekPopoverProps) {
  const [hasRevealedMeaning, setHasRevealedMeaning] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const syllables = parsePinyinSyllables(pinyinStr);

  // Compute viewport-clamped position so the card never clips edges or overlaps the word
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    const margin = 12;
    const gap = 10;
    const headerClearance = 64;
    const rect = el.getBoundingClientRect();

    const preferredLeft = anchorRect.left + anchorRect.width / 2 - rect.width / 2;
    const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    const left = Math.min(Math.max(margin, preferredLeft), maxLeft);

    const aboveTop = anchorRect.top - rect.height - gap;
    const belowTop = anchorRect.bottom + gap;
    const top =
      aboveTop >= headerClearance
        ? aboveTop
        : Math.min(belowTop, Math.max(headerClearance, window.innerHeight - rect.height - margin));

    setCoords({ top, left, ready: true });
  }, [anchorRect, hasRevealedMeaning, glossItem]);

  // Dismiss on outside tap/click or Escape
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    // Defer binding by one tick so the originating long-press pointerup doesn't immediately dismiss
    const timer = window.setTimeout(() => {
      window.addEventListener('pointerdown', handlePointerDown, true);
      window.addEventListener('keydown', handleKeyDown);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleReveal = (e: React.MouseEvent) => {
    e.stopPropagation();
    setHasRevealedMeaning(true);
    onShowMeaning();
  };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={`Pinyin for ${word}`}
      onClick={e => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: coords.top,
        left: coords.left,
        visibility: coords.ready ? 'visible' : 'hidden',
      }}
      className="z-50 p-3 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl min-w-[200px] max-w-[min(280px,calc(100vw-24px))] text-xs space-y-2 animate-in fade-in zoom-in-95"
    >
      {/* Header: Pinyin and Close */}
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-[11px] font-serif text-[var(--ink-muted)]">{word}</div>
          <div className="flex flex-wrap gap-1 font-serif text-base font-semibold leading-snug">
            {syllables.map((s, idx) => (
              <span
                key={idx}
                style={{
                  color: toneColorsEnabled ? getToneColor(s.tone) : 'var(--ink)',
                }}
              >
                {s.syllable}
              </span>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 -mr-1 -mt-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition"
          aria-label="Close peek"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Meaning: hidden until explicitly tapped */}
      {hasRevealedMeaning ? (
        <div className="pt-1.5 border-t border-[var(--border)] space-y-1">
          <p className="font-semibold text-sm text-[var(--ink)] leading-snug">
            {glossItem?.gloss || 'Loading definition...'}
          </p>
          {glossItem?.inContext && (
            <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed">
              {glossItem.inContext}
            </p>
          )}
          {glossItem?.isDictionaryFallback && (
            <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-[var(--peek-bg)] text-[var(--peek)] font-medium">
              dictionary
            </span>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={handleReveal}
          className="w-full py-1.5 px-3 rounded-lg bg-[var(--surface-hover)] hover:bg-[var(--border)] text-[var(--ink)] font-medium transition text-center"
        >
          Show meaning
        </button>
      )}
    </div>
  );
}
