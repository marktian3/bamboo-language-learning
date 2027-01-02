import React, { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ArrowRight, BookOpen, X } from 'lucide-react';
import { type Mark, type GlossItem, type Word } from '@/lib/db';
import { getWordPinyin } from '@/lib/dict/pinyin';

interface FinishModalProps {
  charCount: number;
  marks: Mark[];
  glosses: Map<string, GlossItem>;
  wordsMap: Map<string, Word>;
  backDestination?: '/' | '/library';
  backLabel?: string;
  onToggleMark: (markId: string, addToBank: boolean) => void;
  onSetAllMarks: (addToBank: boolean) => void;
  onClose: () => void;
  onConfirmFinish: () => Promise<void>;
}

export function FinishModal({
  charCount,
  marks,
  glosses,
  wordsMap,
  backDestination = '/',
  backLabel = 'Back to Read',
  onToggleMark,
  onSetAllMarks,
  onClose,
  onConfirmFinish,
}: FinishModalProps) {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = React.useState(false);

  const sortedMarks = useMemo(
    () => [...marks].sort((a, b) => a.start - b.start),
    [marks]
  );

  const selectedCount = useMemo(
    () => sortedMarks.filter(m => m.addToBank).length,
    [sortedMarks]
  );

  const allSelected = sortedMarks.length > 0 && selectedCount === sortedMarks.length;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitting]);

  const handleFinishAndGo = async (destination: '/' | '/library' | '/review') => {
    setSubmitting(true);
    await onConfirmFinish();
    navigate(destination);
  };

  return (
    <div
      onClick={() => !submitting && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Finish reading passage"
        onClick={e => e.stopPropagation()}
        className="relative bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-5 animate-in zoom-in-95"
      >
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close"
          className="absolute right-4 top-4 p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Completion header */}
        <div className="text-center space-y-1.5 pt-1">
          <div className="w-11 h-11 mx-auto rounded-full bg-[var(--primary-tint)] text-[var(--primary)] flex items-center justify-center">
            <Check className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold font-serif text-[var(--ink)]">
            Nice work!
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            Completed · <span className="font-mono font-semibold text-[var(--ink)]">{charCount.toLocaleString()}</span> characters read
          </p>
        </div>

        {/* Word Bank Curation Checklist */}
        {sortedMarks.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--ink)]">
                Add to Word Bank ({selectedCount} of {sortedMarks.length})
              </span>
              <button
                type="button"
                onClick={() => onSetAllMarks(!allSelected)}
                className="text-[var(--primary)] hover:underline font-medium"
              >
                {allSelected ? 'Select none' : 'Select all'}
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] divide-y divide-[var(--border)]/60">
              {sortedMarks.map(mark => {
                const gloss = glosses.get(mark.id);
                const pinyin = gloss?.pinyin || getWordPinyin(mark.surface);
                const existing = wordsMap.has(mark.surface);

                return (
                  <label
                    key={mark.id}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-[var(--surface-hover)]/60 transition"
                  >
                    <input
                      type="checkbox"
                      checked={mark.addToBank}
                      onChange={e => onToggleMark(mark.id, e.target.checked)}
                      className="rounded accent-[var(--primary)] w-4 h-4 shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-serif font-bold text-sm text-[var(--ink)] shrink-0">
                          {mark.surface}
                        </span>
                        <span className="text-xs font-serif text-[var(--ink-muted)] shrink-0">
                          {pinyin}
                        </span>
                        {existing && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--primary-tint)] text-[var(--primary)] font-medium shrink-0">
                            Review sooner
                          </span>
                        )}
                      </div>
                      {gloss?.gloss && (
                        <p className="text-xs text-[var(--ink-muted)] truncate mt-0.5">
                          {gloss.gloss}
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {selectedCount > 0 ? (
            <>
              <button
                type="button"
                onClick={() => handleFinishAndGo(backDestination)}
                disabled={submitting}
                className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-hover)] text-[var(--ink)] transition flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <BookOpen className="w-4 h-4" />
                <span>Save {selectedCount} &amp; Done</span>
              </button>

              <button
                type="button"
                onClick={() => handleFinishAndGo('/review')}
                disabled={submitting}
                className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white transition shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <span>Save &amp; Review</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleFinishAndGo(backDestination)}
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white transition shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <BookOpen className="w-4 h-4" />
              <span>
                {sortedMarks.length > 0 ? 'Done (no words saved)' : backLabel}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
