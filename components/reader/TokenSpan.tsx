import React from 'react';
import { type Token, type Mark } from '@/lib/db';
import { parsePinyinSyllables, getToneColor } from '@/lib/dict/pinyin';
import { cn } from '@/lib/utils';

interface TokenSpanProps {
  token: Token;
  tokenIdx: number;
  mark?: Mark;
  showPinyin: boolean;
  isInWordBank?: boolean;
  isFocused?: boolean;
  isPanelHighlighted?: boolean;
  isDragSelected?: boolean;
  pinyinDisplay: 'off' | 'marked' | 'all';
  toneColorsEnabled: boolean;
  tokenPinyin?: string;
  onPointerDown?: (e: React.PointerEvent<HTMLSpanElement>) => void;
  onPointerEnter?: (e: React.PointerEvent<HTMLSpanElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLSpanElement>) => void;
}

export const TokenSpan = React.forwardRef<HTMLSpanElement, TokenSpanProps>(
  function TokenSpan(
    {
      token,
      tokenIdx,
      mark,
      showPinyin,
      isInWordBank = false,
      isFocused = false,
      isPanelHighlighted = false,
      isDragSelected = false,
      pinyinDisplay,
      toneColorsEnabled,
      tokenPinyin,
      onPointerDown,
      onPointerEnter,
      onKeyDown,
    },
    ref
  ) {
    if (!token.isWord) {
      return <span className="select-text">{token.text}</span>;
    }

    const isMarked = Boolean(mark);
    const isPeeked = mark?.peek === 'pinyin' || mark?.peek === 'meaning';

    const showRuby =
      showPinyin &&
      Boolean(tokenPinyin) &&
      (pinyinDisplay === 'all' || (pinyinDisplay === 'marked' && isMarked));

    const syllables = showRuby && tokenPinyin ? parsePinyinSyllables(tokenPinyin) : [];

    const content = showRuby ? (
      <ruby className="inline-flex flex-col items-center">
        <span>{token.text}</span>
        <rt className="select-none text-[0.44em] leading-none mb-0.5 tracking-normal">
          {syllables.map((s, idx) => (
            <span
              key={idx}
              style={{
                color: toneColorsEnabled ? getToneColor(s.tone) : 'var(--ink-muted)',
              }}
            >
              {s.syllable}{idx < syllables.length - 1 ? ' ' : ''}
            </span>
          ))}
        </rt>
      </ruby>
    ) : (
      token.text
    );

    return (
      <span
        ref={ref}
        role="button"
        tabIndex={0}
        aria-pressed={isMarked}
        lang="zh-CN"
        data-token-idx={tokenIdx}
        onPointerDown={onPointerDown}
        onPointerEnter={onPointerEnter}
        onKeyDown={onKeyDown}
        onContextMenu={e => {
          // Prevent mobile long-press context menu from hijacking the 400ms Pinyin peek
          e.preventDefault();
        }}
        style={{ textIndent: 0, touchAction: 'pan-y' }}
        className={cn(
          'relative inline-block cursor-pointer select-none transition-colors duration-150 rounded -my-1 py-1 focus:outline-none',
          'hover:bg-[var(--surface-hover)]',
          // Only add subtle horizontal breathing room when highlighted so unmarked text reads as continuous Chinese
          (isMarked || isDragSelected) && 'px-0.5 mx-[0.5px]',
          // Live drag highlight preview
          isDragSelected && 'bg-[var(--mark-bg)] border-b-2 border-[var(--mark)] ring-1 ring-[var(--mark)]/60',
          // Marked state
          !isDragSelected && isMarked && !isPeeked && 'bg-[var(--mark-bg)] border-b-2 border-[var(--mark)]',
          // Peeked state
          !isDragSelected && isPeeked && 'bg-[var(--peek-bg)] border-b-2 border-dashed border-[var(--peek)]',
          // In Word Bank (not marked)
          !isDragSelected && isInWordBank && !isMarked && 'border-b border-dotted border-[var(--ink-faint)]',
          // Focus ring
          isFocused && 'ring-2 ring-[var(--focus)] ring-offset-1',
          // Panel highlight link
          isPanelHighlighted && 'ring-2 ring-[var(--mark)] ring-offset-2'
        )}
      >
        {content}
      </span>
    );
  }
);
