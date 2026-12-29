import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { type Mark, type GlossItem, type Word } from '@/lib/db';
import { RevealItem } from './RevealItem';
import { splitSentences } from '@/lib/segment/sentences';
import { AlertCircle, Maximize2, Minimize2, X, BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RevealPanelProps {
  marks: Mark[];
  passageText: string;
  glosses: Map<string, GlossItem>;
  wordsMap: Map<string, Word>;
  isOpen: boolean;
  hasApiKey: boolean;
  onClose: () => void;
  onUpdateMark: (markId: string, updates: Partial<Mark>) => void;
  onUnmark: (markId: string) => void;
  onApplySegmentation?: (markId: string, suggested: string) => void;
  onHoverMark: (markId: string | null) => void;
  selectedMarkId?: string | null;
  onSelectMark: (markId: string | null, options?: { scrollPassage?: boolean }) => void;
  toneColorsEnabled: boolean;
  ttsVoice?: string;
  ttsSpeed?: number;
}

export function RevealPanel({
  marks,
  passageText,
  glosses,
  wordsMap,
  isOpen,
  hasApiKey,
  onClose,
  onUpdateMark,
  onUnmark,
  onApplySegmentation,
  onHoverMark,
  selectedMarkId,
  onSelectMark,
  toneColorsEnabled,
  ttsVoice,
  ttsSpeed,
}: RevealPanelProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Always present marked words in reading order
  const sortedMarks = useMemo(
    () => [...marks].sort((a, b) => a.start - b.start),
    [marks]
  );

  const sentences = useMemo(() => splitSentences(passageText), [passageText]);

  // Smoothly scroll the selected card into view inside the drawer
  useEffect(() => {
    if (!isOpen || !selectedMarkId) return;
    const cardEl = cardRefs.current.get(selectedMarkId);
    if (cardEl) {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isOpen, selectedMarkId]);

  // Keyboard navigation: J/K next/prev item in reading order, A toggle save to bank, Escape closes
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        return;
      }

      if (e.key === 'Escape') {
        onClose();
        return;
      }

      if (sortedMarks.length === 0) return;

      const currentIndex = selectedMarkId
        ? sortedMarks.findIndex(m => m.id === selectedMarkId)
        : -1;

      if (e.key === 'j' || e.key === 'J') {
        const nextIdx = Math.min(sortedMarks.length - 1, currentIndex + 1);
        onSelectMark(sortedMarks[nextIdx].id, { scrollPassage: true });
      } else if (e.key === 'k' || e.key === 'K') {
        const prevIdx = Math.max(0, currentIndex <= 0 ? 0 : currentIndex - 1);
        onSelectMark(sortedMarks[prevIdx].id, { scrollPassage: true });
      } else if ((e.key === 'a' || e.key === 'A') && selectedMarkId) {
        const target = sortedMarks.find(m => m.id === selectedMarkId);
        if (target) {
          onUpdateMark(selectedMarkId, { addToBank: !target.addToBank });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, sortedMarks, selectedMarkId, onSelectMark, onUpdateMark, onClose]);

  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop on mobile */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/30 backdrop-blur-xs z-30 lg:hidden"
      />

      {/* Main Panel */}
      <aside
        className={cn(
          'fixed right-0 bottom-0 z-40 bg-[var(--surface)] border-l border-[var(--border)] flex flex-col shadow-2xl transition-all duration-200 ease-out',
          // Desktop: side panel
          'lg:top-14 lg:h-[calc(100vh-3.5rem)]',
          isMaximized ? 'w-full lg:w-[600px]' : 'w-full lg:w-[400px]',
          // Mobile: bottom sheet
          'max-lg:h-[75vh] max-lg:rounded-t-2xl max-lg:border-t'
        )}
      >
        {/* Panel Header */}
        <div className="p-4 border-b border-[var(--border)] flex items-center justify-between shrink-0 bg-[var(--surface)] rounded-t-2xl lg:rounded-none">
          <div className="flex items-center gap-2">
            <span className="font-bold text-base text-[var(--ink)]">
              {sortedMarks.length} marked {sortedMarks.length === 1 ? 'word' : 'words'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              className="hidden lg:flex p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]"
              title={isMaximized ? 'Restore size' : 'Expand width'}
            >
              {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]"
              title="Close panel"
              aria-label="Close words panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Compact 1-line Dictionary mode banner if no key */}
        {!hasApiKey && (
          <div className="px-3.5 py-1.5 bg-[var(--peek-bg)]/40 border-b border-[var(--peek)]/25 text-[11px] text-[var(--ink-muted)] flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-[var(--peek)] shrink-0" />
            <span className="truncate">
              <strong className="text-[var(--ink)]">Dictionary mode</strong> · Add an API key in{' '}
              <Link to="/settings" className="underline text-[var(--ink)] hover:text-[var(--primary)]">
                Settings
              </Link>{' '}
              for AI context
            </span>
          </div>
        )}

        {/* Items List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {sortedMarks.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--ink-muted)] space-y-1">
              <p className="font-medium text-[var(--ink)]">No words marked yet</p>
              <p>Tap or drag across unfamiliar words in the passage to highlight them.</p>
            </div>
          ) : (
            sortedMarks.map(mark => {
              const gloss = glosses.get(mark.id);
              const existingWord = wordsMap.get(mark.surface);
              const isSelected = selectedMarkId === mark.id;

              return (
                <RevealItem
                  key={mark.id}
                  ref={el => {
                    if (el) cardRefs.current.set(mark.id, el);
                    else cardRefs.current.delete(mark.id);
                  }}
                  mark={mark}
                  passageText={passageText}
                  sentences={sentences}
                  glossItem={gloss}
                  existingWord={existingWord}
                  hasApiKey={hasApiKey}
                  isSelected={isSelected}
                  onSelect={() => onSelectMark(mark.id, { scrollPassage: true })}
                  onToggleAddToBank={checked => onUpdateMark(mark.id, { addToBank: checked })}
                  onUnmark={() => onUnmark(mark.id)}
                  onApplySegmentation={suggested => onApplySegmentation?.(mark.id, suggested)}
                  onHover={hovered => onHoverMark(hovered ? mark.id : null)}
                  toneColorsEnabled={toneColorsEnabled}
                  ttsVoice={ttsVoice}
                  ttsSpeed={ttsSpeed}
                />
              );
            })
          )}
        </div>

        {/* Mobile/tablet footer: gently returns eyes to the Chinese passage */}
        <div className="p-3 border-t border-[var(--border)] shrink-0 bg-[var(--surface)] lg:hidden">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-hover)] transition flex items-center justify-center gap-2"
          >
            <BookOpen className="w-4 h-4" />
            <span>Back to passage</span>
          </button>
        </div>
      </aside>
    </>
  );
}
