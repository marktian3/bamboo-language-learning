import React from 'react';
import { type Mark, type GlossItem, type Word } from '@/lib/db';
import { Volume2, AlertCircle, X } from 'lucide-react';
import { speakChinese } from '@/lib/tts/speak';
import { parsePinyinSyllables, getToneColor } from '@/lib/dict/pinyin';
import { getRevealSnippet, type SentenceSpan } from '@/lib/segment/sentences';
import { cn } from '@/lib/utils';

interface RevealItemProps {
  mark: Mark;
  passageText: string;
  sentences?: SentenceSpan[];
  glossItem?: GlossItem | null;
  existingWord?: Word | null;
  hasApiKey: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onToggleAddToBank: (checked: boolean) => void;
  onUnmark?: () => void;
  onApplySegmentation?: (suggested: string) => void;
  onHover: (hovered: boolean) => void;
  toneColorsEnabled: boolean;
  ttsVoice?: string;
  ttsSpeed?: number;
}

export const RevealItem = React.forwardRef<HTMLDivElement, RevealItemProps>(
  function RevealItem(
    {
      mark,
      passageText,
      sentences,
      glossItem,
      existingWord,
      hasApiKey,
      isSelected,
      onSelect,
      onToggleAddToBank,
      onUnmark,
      onApplySegmentation,
      onHover,
      toneColorsEnabled,
      ttsVoice,
      ttsSpeed,
    },
    ref
  ) {
    const snippet = getRevealSnippet(passageText, mark.start, mark.end, 26, sentences);

    const handlePlayAudio = (e: React.MouseEvent) => {
      e.stopPropagation();
      speakChinese(mark.surface, { voiceName: ttsVoice, rate: ttsSpeed });
    };

    const pinyinStr = glossItem?.pinyin || mark.surface;
    const syllables = parsePinyinSyllables(pinyinStr);

    const isName = glossItem?.type === 'name';
    const addToBankChecked = mark.addToBank ?? !isName;
    const showFallbackBadge = hasApiKey && Boolean(glossItem?.isDictionaryFallback);
    const showBreakdown =
      mark.surface.length > 1 && Boolean(glossItem?.breakdown && glossItem.breakdown.length > 0);

    return (
      <div
        ref={ref}
        onClick={onSelect}
        onMouseEnter={() => onHover(true)}
        onMouseLeave={() => onHover(false)}
        className={cn(
          'p-3.5 rounded-xl border transition-all text-xs space-y-2 bg-[var(--surface)] cursor-pointer',
          isSelected ? 'border-[var(--primary)] ring-1 ring-[var(--primary)] shadow-sm' : 'border-[var(--border)]',
          'hover:border-[var(--primary)]/50'
        )}
      >
        {/* Row 1: Hanzi + Pinyin + Audio on left; Save/Review + Unmark on right */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 flex-wrap min-w-0">
            <span className="font-serif text-xl font-bold text-[var(--ink)] leading-none">
              {mark.surface}
            </span>

            <div className="inline-flex flex-wrap items-baseline gap-1 font-serif text-sm font-semibold">
              {syllables.map((s, idx) => (
                <span
                  key={idx}
                  style={{
                    color: toneColorsEnabled ? getToneColor(s.tone) : 'var(--ink-muted)',
                  }}
                >
                  {s.syllable}
                </span>
              ))}
            </div>

            <button
              type="button"
              onClick={handlePlayAudio}
              className="p-1 -my-1 rounded text-[var(--ink-muted)] hover:text-[var(--primary)] hover:bg-[var(--surface-hover)] transition self-center"
              title="Play pronunciation"
              aria-label={`Play pronunciation for ${mark.surface}`}
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>

            {showFallbackBadge && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--peek-bg)] text-[var(--peek)] font-semibold self-center">
                dictionary
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
            <label
              className="flex items-center gap-1.5 cursor-pointer text-xs font-medium text-[var(--ink)] select-none"
              title={
                existingWord
                  ? 'Already in Word Bank — check to review sooner'
                  : 'Add to Word Bank on finish'
              }
            >
              <input
                type="checkbox"
                checked={addToBankChecked}
                onChange={e => onToggleAddToBank(e.target.checked)}
                className="rounded accent-[var(--primary)] w-3.5 h-3.5 cursor-pointer"
              />
              <span>{existingWord ? 'Review' : 'Save'}</span>
            </label>
            {onUnmark && (
              <button
                type="button"
                onClick={onUnmark}
                className="p-1 rounded text-[var(--ink-faint)] hover:text-[var(--danger)] hover:bg-[var(--surface-hover)] transition"
                title="Unmark word"
                aria-label={`Unmark ${mark.surface}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Suggested Segmentation Banner (AI mode) */}
        {glossItem?.segmentation && !glossItem.segmentation.ok && glossItem.segmentation.suggested && (
          <div
            onClick={e => e.stopPropagation()}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--peek-bg)]/60 border border-[var(--peek)]/40 flex items-center justify-between gap-2 text-xs text-[var(--ink)]"
          >
            <span className="flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 text-[var(--peek)] shrink-0" />
              <span>Did you mean <strong>{glossItem.segmentation.suggested}</strong>?</span>
            </span>
            {onApplySegmentation && (
              <button
                type="button"
                onClick={() => onApplySegmentation(glossItem.segmentation!.suggested!)}
                className="px-2 py-0.5 rounded bg-[var(--primary)] text-white text-[11px] font-semibold hover:opacity-90"
              >
                Apply
              </button>
            )}
          </div>
        )}

        {/* Row 2: Gloss (inline secondary senses for dictionary; contextual box reserved for AI) */}
        <div className="text-sm leading-snug text-[var(--ink)]">
          <span className="font-bold">{glossItem?.gloss || 'Loading definition...'}</span>
          {glossItem?.isDictionaryFallback && glossItem.inContext && (
            <span className="text-xs font-normal text-[var(--ink-muted)]">
              {' · '}
              {glossItem.inContext}
            </span>
          )}
        </div>

        {!glossItem?.isDictionaryFallback && glossItem?.inContext && (
          <div className="text-xs text-[var(--ink)] leading-relaxed bg-[var(--bg)] px-2.5 py-1.5 rounded-lg border border-[var(--border)]">
            <span className="font-semibold text-[var(--ink-muted)]">Here: </span>
            {glossItem.inContext}
          </div>
        )}

        {/* Row 3: Per-character breakdown & optional AI meta chips */}
        {(showBreakdown || glossItem?.pos || glossItem?.register || glossItem?.type) && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
            {showBreakdown &&
              glossItem!.breakdown.map((b, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 bg-[var(--surface-hover)] px-1.5 py-0.5 rounded"
                >
                  <strong className="text-[var(--ink)] font-serif">{b.char}</strong>
                  <span>{b.meaning}</span>
                </span>
              ))}
            {glossItem?.pos && (
              <span className="px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--ink-muted)]">
                {glossItem.pos}
              </span>
            )}
            {glossItem?.register && (
              <span className="px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--ink-muted)]">
                {glossItem.register}
              </span>
            )}
            {glossItem?.type && (
              <span className="px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--ink-muted)]">
                {glossItem.type}
              </span>
            )}
          </div>
        )}

        {glossItem?.note && (
          <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed">
            Note: {glossItem.note}
          </p>
        )}

        {/* Row 4: Clean non-italic Chinese sentence context */}
        <p className="font-serif text-xs text-[var(--ink-muted)] leading-snug line-clamp-1 pt-0.5">
          “{snippet.hasLeadingEllipsis ? '…' : ''}
          {snippet.prefix}
          <span className="font-semibold text-[var(--mark)]">{mark.surface}</span>
          {snippet.suffix}
          {snippet.hasTrailingEllipsis ? '…' : ''}”
        </p>
      </div>
    );
  }
);
