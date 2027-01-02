import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  db,
  getSettings,
  updateSettings,
  type Passage,
  type Mark,
  type Token,
  type GlossItem,
  type AppSettings,
  type Word,
  type Context,
} from '@/lib/db';
import { ReaderHeader } from '@/components/reader/ReaderHeader';
import { TokenSpan } from '@/components/reader/TokenSpan';
import { PeekPopover } from '@/components/reader/PeekPopover';
import { RevealPanel } from '@/components/reader/RevealPanel';
import { SentenceTranslation } from '@/components/reader/SentenceTranslation';
import { FinishModal } from '@/components/reader/FinishModal';
import { fetchGlossesForMarks } from '@/lib/llm/client';
import { segmentTextWithDictionary } from '@/lib/segment/segmenter';
import { splitSentences, getSentenceContext } from '@/lib/segment/sentences';
import { getWordPinyin } from '@/lib/dict/pinyin';
import { createNewCard } from '@/lib/srs/fsrs';
import { speakChinese, stopSpeaking } from '@/lib/tts/speak';
import { nanoid } from 'nanoid';
import { Play, Square, Check, BookMarked } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ActivePeekState {
  markId: string;
  tokenId: string;
  anchorRect: DOMRect;
}

interface GestureState {
  pointerId: number;
  pointerType: string;
  startTokenIdx: number;
  currentTokenIdx: number;
  startParagraphIdx: number;
  startX: number;
  startY: number;
  isDragging: boolean;
  longPressFired: boolean;
  longPressTimer: number | null;
}

const LONG_PRESS_MS = 400;
const DRAG_THRESHOLD_PX = 8;

export default function ReaderPage() {
  const params = useParams();
  const passageId = params?.passageId as string;
  const navigate = useNavigate();

  // Core state
  const [passage, setPassage] = useState<Passage | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [glosses, setGlosses] = useState<Map<string, GlossItem>>(new Map());
  const [wordsMap, setWordsMap] = useState<Map<string, Word>>(new Map());

  // Modeless reader UI state (infer-first defaults: drawer closed, pinyin off)
  const [isWordsOpen, setIsWordsOpen] = useState(false);
  const [hasViewedWords, setHasViewedWords] = useState(false);
  const [showPinyin, setShowPinyin] = useState(false);
  const [activePeek, setActivePeek] = useState<ActivePeekState | null>(null);
  const [selectedPanelMarkId, setSelectedPanelMarkId] = useState<string | null>(null);
  const [hoveredMarkId, setHoveredMarkId] = useState<string | null>(null);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [dragRange, setDragRange] = useState<[number, number] | null>(null);

  // Read aloud (TTS) state
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [currentSentenceIdx, setCurrentSentenceIdx] = useState<number | null>(null);

  // Refs for scroll sync, positioning, and pointer gestures
  const tokenRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const idleTimerRef = useRef<number | null>(null);
  const gestureRef = useRef<GestureState | null>(null);
  const readAloudSessionRef = useRef(0);

  // Keep latest state accessible in window pointer handlers
  const passageRef = useRef(passage);
  const marksRef = useRef(marks);
  const isWordsOpenRef = useRef(isWordsOpen);

  useEffect(() => {
    passageRef.current = passage;
    marksRef.current = marks;
    isWordsOpenRef.current = isWordsOpen;
  }, [passage, marks, isWordsOpen]);

  // 1. Load passage, marks, settings, and existing word bank
  useEffect(() => {
    async function loadData() {
      const p = await db.passages.get(passageId);
      if (!p) {
        navigate('/');
        return;
      }

      const validatedTokens = await segmentTextWithDictionary(p.text, p.merges);
      const now = Date.now();
      await db.passages.update(passageId, { tokens: validatedTokens, lastOpenedAt: now });
      p.tokens = validatedTokens;
      p.lastOpenedAt = now;
      setPassage(p);

      const rawMarks = await db.marks.where('passageId').equals(passageId).toArray();
      const tokenByStart = new Map(validatedTokens.map(t => [t.start, t]));
      const syncedMarks: Mark[] = [];
      for (const mark of rawMarks) {
        const matchingToken = tokenByStart.get(mark.start);
        if (matchingToken && (matchingToken.end !== mark.end || matchingToken.text !== mark.surface)) {
          const updatedMark: Mark = {
            ...mark,
            end: matchingToken.end,
            surface: matchingToken.text,
          };
          await db.marks.update(mark.id, { end: matchingToken.end, surface: matchingToken.text });
          syncedMarks.push(updatedMark);
        } else {
          syncedMarks.push(mark);
        }
      }
      setMarks(syncedMarks);

      const s = await getSettings();
      setSettings(s);

      const allWords = await db.words.toArray();
      const map = new Map<string, Word>();
      for (const w of allWords) {
        map.set(w.simplified, w);
      }
      setWordsMap(map);

      if (p.scrollY > 0) {
        window.scrollTo({ top: p.scrollY });
      }
    }
    loadData();

    return () => {
      readAloudSessionRef.current += 1;
      stopSpeaking();
    };
  }, [passageId, navigate]);

  // Save scroll position on scroll
  useEffect(() => {
    const handleScroll = () => {
      if (passage) {
        db.passages.update(passageId, { scrollY: window.scrollY });
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [passage, passageId]);

  // Prefetch glosses immediately when Words drawer or Peek is open; otherwise after 3s idle
  useEffect(() => {
    if (!passage || marks.length === 0) return;

    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    const delay = isWordsOpen || activePeek ? 0 : 3000;
    idleTimerRef.current = window.setTimeout(async () => {
      try {
        const fetched = await fetchGlossesForMarks(passage, marks);
        setGlosses(prev => new Map([...prev, ...fetched]));
      } catch {
        // silent prefetch error
      }
    }, delay);

    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [passage, marks, isWordsOpen, activePeek]);

  // Marks lookup map by start offset
  const marksByStart = useMemo(() => {
    const map = new Map<number, Mark>();
    for (const m of marks) {
      map.set(m.start, m);
    }
    return map;
  }, [marks]);

  // Group tokens into paragraphs while preserving their global token index
  const paragraphs = useMemo(() => {
    if (!passage) return [];
    const pMap = new Map<number, { token: Token; globalIdx: number }[]>();
    passage.tokens.forEach((t, idx) => {
      const list = pMap.get(t.paragraphIdx) || [];
      list.push({ token: t, globalIdx: idx });
      pMap.set(t.paragraphIdx, list);
    });
    return Array.from(pMap.values());
  }, [passage]);

  // Unmark a word (and restore default word boundaries if it was a custom drag-merged span)
  const handleUnmark = useCallback(async (markId: string) => {
    const currentPassage = passageRef.current;
    const target = marksRef.current.find(m => m.id === markId);
    if (!target) return;

    if (activePeek?.markId === markId) {
      setActivePeek(null);
    }
    if (selectedPanelMarkId === markId) {
      setSelectedPanelMarkId(null);
    }

    if (currentPassage) {
      const hasCustomMerge = currentPassage.merges.some(
        m => m.start === target.start && m.end === target.end
      );
      if (hasCustomMerge) {
        const remainingMerges = currentPassage.merges.filter(
          m => !(m.start === target.start && m.end === target.end)
        );
        const resegmented = await segmentTextWithDictionary(currentPassage.text, remainingMerges);
        await db.transaction('rw', [db.passages, db.marks], async () => {
          await db.passages.update(currentPassage.id, {
            tokens: resegmented,
            merges: remainingMerges,
            updatedAt: Date.now(),
          });
          await db.marks.delete(markId);
        });
        setPassage({ ...currentPassage, tokens: resegmented, merges: remainingMerges });
        setMarks(prev => prev.filter(m => m.id !== markId));
        return;
      }
    }

    await db.marks.delete(markId);
    setMarks(prev => prev.filter(m => m.id !== markId));
  }, [activePeek?.markId, selectedPanelMarkId]);

  // Create a new mark for a single token
  const createMarkForToken = useCallback(
    async (token: Token, initialPeek: Mark['peek'] = 'none'): Promise<Mark | null> => {
      const currentPassage = passageRef.current;
      if (!currentPassage) return null;

      const newMark: Mark = {
        id: nanoid(10),
        passageId: currentPassage.id,
        start: token.start,
        end: token.end,
        surface: token.text,
        sentenceIdx: token.sentenceIdx,
        peek: initialPeek,
        addToBank: true,
        createdAt: Date.now(),
      };
      await db.marks.add(newMark);
      setMarks(prev => [...prev, newMark]);
      return newMark;
    },
    []
  );

  // Single tap on a token:
  // - Unmarked -> mark immediately (no popup)
  // - Marked + drawer closed -> unmark immediately
  // - Marked + drawer open -> select & scroll drawer to that word's card
  const handleTapToken = useCallback(
    async (token: Token) => {
      setActivePeek(null);
      const existing = marksRef.current.find(m => m.start === token.start);

      if (existing) {
        if (isWordsOpenRef.current) {
          setSelectedPanelMarkId(existing.id);
        } else {
          await handleUnmark(existing.id);
        }
      } else {
        const created = await createMarkForToken(token, 'none');
        if (created && isWordsOpenRef.current) {
          setSelectedPanelMarkId(created.id);
        }
      }
    },
    [createMarkForToken, handleUnmark]
  );

  // Horizontal drag across tokens: merge & mark that exact character range
  const handleMarkRange = useCallback(async (startIdx: number, endIdx: number) => {
    const currentPassage = passageRef.current;
    if (!currentPassage) return;

    const minIdx = Math.max(0, Math.min(startIdx, endIdx));
    const maxIdx = Math.min(currentPassage.tokens.length - 1, Math.max(startIdx, endIdx));

    // Trim leading/trailing non-word punctuation from the dragged span
    let firstWordIdx = minIdx;
    while (firstWordIdx <= maxIdx && !currentPassage.tokens[firstWordIdx].isWord) {
      firstWordIdx++;
    }
    let lastWordIdx = maxIdx;
    while (lastWordIdx >= firstWordIdx && !currentPassage.tokens[lastWordIdx].isWord) {
      lastWordIdx--;
    }
    if (firstWordIdx > lastWordIdx) return;

    const newStart = currentPassage.tokens[firstWordIdx].start;
    const newEnd = currentPassage.tokens[lastWordIdx].end;
    const newSurface = currentPassage.text.slice(newStart, newEnd);
    const sentenceIdx = currentPassage.tokens[firstWordIdx].sentenceIdx;

    // Replace any overlapping custom merges and marks within [newStart, newEnd)
    const remainingMerges = currentPassage.merges.filter(
      m => m.end <= newStart || m.start >= newEnd
    );
    const updatedMerges = [...remainingMerges, { start: newStart, end: newEnd }];
    const resegmented = await segmentTextWithDictionary(currentPassage.text, updatedMerges);

    const overlappingMarks = marksRef.current.filter(
      m => !(m.end <= newStart || m.start >= newEnd)
    );
    const overlappingIds = overlappingMarks.map(m => m.id);

    const newMark: Mark = {
      id: nanoid(10),
      passageId: currentPassage.id,
      start: newStart,
      end: newEnd,
      surface: newSurface,
      sentenceIdx,
      peek: 'none',
      addToBank: true,
      createdAt: Date.now(),
    };

    await db.transaction('rw', [db.passages, db.marks], async () => {
      await db.passages.update(currentPassage.id, {
        tokens: resegmented,
        merges: updatedMerges,
        updatedAt: Date.now(),
      });
      if (overlappingIds.length > 0) {
        await db.marks.bulkDelete(overlappingIds);
      }
      await db.marks.add(newMark);
    });

    const removedSet = new Set(overlappingIds);
    setPassage({ ...currentPassage, tokens: resegmented, merges: updatedMerges });
    setMarks(prev => [...prev.filter(m => !removedSet.has(m.id)), newMark]);
    if (isWordsOpenRef.current) {
      setSelectedPanelMarkId(newMark.id);
    }
  }, []);

  // Triggered on 400ms long-press: auto-mark + show Pinyin-only PeekPopover
  const handleLongPressToken = useCallback(
    async (token: Token) => {
      const tokenEl = tokenRefs.current.get(token.id);
      if (!tokenEl) return;

      let mark = marksRef.current.find(m => m.start === token.start);
      if (!mark) {
        const created = await createMarkForToken(token, 'pinyin');
        if (!created) return;
        mark = created;
      } else if (mark.peek === 'none') {
        await db.marks.update(mark.id, { peek: 'pinyin' });
        mark = { ...mark, peek: 'pinyin' };
        setMarks(prev => prev.map(m => (m.id === mark!.id ? { ...m, peek: 'pinyin' } : m)));
      }

      setActivePeek({
        markId: mark.id,
        tokenId: token.id,
        anchorRect: tokenEl.getBoundingClientRect(),
      });
    },
    [createMarkForToken]
  );

  // Pointer down on a word token starts tap / horizontal-drag / long-press detection
  const handleTokenPointerDown = useCallback(
    (e: React.PointerEvent<HTMLSpanElement>, token: Token, tokenIdx: number) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      // Cancel any stale gesture
      if (gestureRef.current?.longPressTimer) {
        window.clearTimeout(gestureRef.current.longPressTimer);
      }

      const timer = window.setTimeout(() => {
        const g = gestureRef.current;
        if (!g || g.isDragging) return;
        g.longPressFired = true;
        g.longPressTimer = null;
        handleLongPressToken(token);
      }, LONG_PRESS_MS);

      gestureRef.current = {
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startTokenIdx: tokenIdx,
        currentTokenIdx: tokenIdx,
        startParagraphIdx: token.paragraphIdx,
        startX: e.clientX,
        startY: e.clientY,
        isDragging: false,
        longPressFired: false,
        longPressTimer: timer,
      };
    },
    [handleLongPressToken]
  );

  // Window pointermove / pointerup listeners for drag-highlighting and tap resolution
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId || g.longPressFired) return;

      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      const dist = Math.hypot(dx, dy);

      if (dist > DRAG_THRESHOLD_PX) {
        if (g.longPressTimer) {
          window.clearTimeout(g.longPressTimer);
          g.longPressTimer = null;
        }

        // On touch devices, let vertical scrolling win naturally
        if (!g.isDragging && g.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx)) {
          gestureRef.current = null;
          setDragRange(null);
          return;
        }

        g.isDragging = true;

        const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-token-idx]');
        if (targetEl && passageRef.current) {
          const idx = Number(targetEl.dataset.tokenIdx);
          const hoveredToken = passageRef.current.tokens[idx];
          if (hoveredToken && hoveredToken.paragraphIdx === g.startParagraphIdx) {
            g.currentTokenIdx = idx;
            setDragRange([
              Math.min(g.startTokenIdx, idx),
              Math.max(g.startTokenIdx, idx),
            ]);
          }
        }
      }
    };

    const handlePointerEnd = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;

      if (g.longPressTimer) {
        window.clearTimeout(g.longPressTimer);
        g.longPressTimer = null;
      }

      gestureRef.current = null;
      setDragRange(null);

      if (g.longPressFired || e.type === 'pointercancel') {
        return;
      }

      const currentPassage = passageRef.current;
      if (!currentPassage) return;

      if (g.isDragging && g.startTokenIdx !== g.currentTokenIdx) {
        handleMarkRange(g.startTokenIdx, g.currentTokenIdx);
      } else {
        const startToken = currentPassage.tokens[g.startTokenIdx];
        if (startToken) {
          handleTapToken(startToken);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [handleMarkRange, handleTapToken]);

  // Two-way scroll sync: selecting a card in RevealPanel scrolls the passage to that token
  const handleSelectPanelMark = useCallback(
    (markId: string | null, options?: { scrollPassage?: boolean }) => {
      setSelectedPanelMarkId(markId);
      if (markId && options?.scrollPassage && passageRef.current) {
        const mark = marksRef.current.find(m => m.id === markId);
        if (mark) {
          const token = passageRef.current.tokens.find(t => t.start === mark.start);
          if (token) {
            const el = tokenRefs.current.get(token.id);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }
    },
    []
  );

  // Finish Reading & Persist Word Bank with clean full-sentence contexts
  const handleConfirmFinish = async () => {
    if (!passage) return;

    const sentences = splitSentences(passage.text);

    await db.transaction('rw', [db.passages, db.words, db.contexts, db.cards], async () => {
      const now = Date.now();

      for (const mark of marks) {
        if (!mark.addToBank) continue;

        const gloss = glosses.get(mark.id);
        const existing = await db.words.where('simplified').equals(mark.surface).first();

        let wordId = existing?.id;

        if (existing) {
          await db.words.update(existing.id, {
            encounters: (existing.encounters || 1) + 1,
            updatedAt: now,
          });

          const card = await db.cards.where('wordId').equals(existing.id).first();
          if (card) {
            await db.cards.update(card.id, { due: now });
          }
        } else {
          wordId = nanoid(10);
          const newWord: Word = {
            id: wordId,
            simplified: mark.surface,
            pinyin: gloss?.pinyin || getWordPinyin(mark.surface),
            gloss: gloss?.gloss || 'definition',
            breakdown: gloss?.breakdown || [],
            pos: gloss?.pos,
            register: gloss?.register,
            type: gloss?.type,
            note: gloss?.note,
            tags: [],
            status: 'active',
            encounters: 1,
            createdAt: now,
            updatedAt: now,
          };
          await db.words.add(newWord);

          const card = createNewCard(wordId);
          await db.cards.add(card);
        }

        // Attach clean full-sentence context (deduplicated by wordId + passageId + sentenceIdx)
        if (wordId) {
          const existingCtx = await db.contexts
            .where('[wordId+passageId+sentenceIdx]')
            .equals([wordId, passage.id, mark.sentenceIdx])
            .first();

          if (!existingCtx) {
            const fullSentence = getSentenceContext(passage.text, mark.start, mark.end, sentences);

            const contextRecord: Context = {
              id: nanoid(10),
              wordId,
              passageId: passage.id,
              sentence: fullSentence,
              sentenceIdx: mark.sentenceIdx,
              inContext: gloss?.inContext,
              createdAt: now,
            };
            await db.contexts.add(contextRecord);
          }
        }
      }

      await db.passages.update(passage.id, {
        phase: 'completed',
        status: 'completed',
        completedAt: passage.completedAt ?? now,
      });
    });
  };

  // Read aloud TTS sentence by sentence using splitSentences (stays in sync with token.sentenceIdx)
  const handleToggleReadAloud = () => {
    if (isPlayingAudio) {
      readAloudSessionRef.current += 1;
      stopSpeaking();
      setIsPlayingAudio(false);
      setCurrentSentenceIdx(null);
      return;
    }

    if (!passage) return;
    const sentences = splitSentences(passage.text);
    if (sentences.length === 0) return;

    const session = ++readAloudSessionRef.current;
    setIsPlayingAudio(true);
    let idx = 0;

    const playNext = () => {
      if (readAloudSessionRef.current !== session) return;

      if (idx >= sentences.length) {
        setIsPlayingAudio(false);
        setCurrentSentenceIdx(null);
        return;
      }
      const sentence = sentences[idx];
      setCurrentSentenceIdx(sentence.index);
      speakChinese(sentence.text, {
        rate: settings?.ttsSpeed ?? 0.9,
        voiceName: settings?.ttsVoice,
        onEnd: () => {
          if (readAloudSessionRef.current !== session) return;
          idx++;
          playNext();
        },
        onError: () => {
          if (readAloudSessionRef.current !== session) return;
          setIsPlayingAudio(false);
          setCurrentSentenceIdx(null);
        },
      });
    };

    playNext();
  };

  if (!passage || !settings) {
    return (
      <div className="min-h-screen flex items-center justify-center text-[var(--ink-muted)]">
        Loading passage...
      </div>
    );
  }

  // Summary counts for finish modal
  const wordsToSaveCount = marks.filter(m => m.addToBank).length;
  const newWordsCount = marks.filter(m => m.addToBank && !wordsMap.has(m.surface)).length;
  const reviewSoonerCount = marks.filter(m => m.addToBank && wordsMap.has(m.surface)).length;
  const emphasizeReviewWords = marks.length > 0 && !isWordsOpen && !hasViewedWords;
  const emphasizeFinish = marks.length > 0 && hasViewedWords;

  const activePeekMark = activePeek ? marks.find(m => m.id === activePeek.markId) : null;
  const activePeekGloss = activePeekMark ? glosses.get(activePeekMark.id) : null;
  const activePeekPinyin = activePeekMark
    ? activePeekGloss?.pinyin || getWordPinyin(activePeekMark.surface)
    : '';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Slim Modeless Header */}
      <ReaderHeader
        passage={passage}
        settings={settings}
        onUpdateTitle={title => {
          db.passages.update(passage.id, { title });
          setPassage({ ...passage, title });
        }}
        onUpdateSettings={async (key, val) => {
          setSettings({ ...settings, [key]: val });
          await updateSettings({ [key]: val });
        }}
        showPinyin={showPinyin}
        onTogglePinyin={() => setShowPinyin(prev => !prev)}
      />

      {/* Main Reading Surface */}
      <div className="flex-1 flex justify-center px-4 sm:px-6 py-8 relative">
        <main
          className={cn(
            'w-full transition-all duration-200 ease-out max-w-[34em]',
            isWordsOpen && 'lg:mr-[400px]'
          )}
          style={{
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight === 'compact' ? 1.8 : settings.lineHeight === 'airy' ? 2.6 : 2.2,
            fontFamily:
              settings.fontFamily === 'LXGW WenKai'
                ? 'var(--font-wenkai)'
                : settings.fontFamily === 'Noto Sans SC'
                ? 'var(--font-noto-sans-sc)'
                : 'var(--font-noto-serif-sc)',
          }}
        >
          {paragraphs.map((entriesInPara, pIdx) => (
            <div
              key={pIdx}
              role="paragraph"
              className="mb-6 text-justify relative"
              style={{ letterSpacing: '0.04em' }}
            >
              <span className="inline-block w-[2em] select-none" aria-hidden="true" />
              {entriesInPara.map(({ token, globalIdx }) => {
                const mark = marksByStart.get(token.start);
                const gloss = mark ? glosses.get(mark.id) : null;
                const tokenPinyin = gloss?.pinyin || getWordPinyin(token.text);
                const isSentencePlaying = currentSentenceIdx === token.sentenceIdx;
                const isDragSelected =
                  dragRange !== null &&
                  globalIdx >= dragRange[0] &&
                  globalIdx <= dragRange[1] &&
                  token.isWord;

                return (
                  <span
                    key={token.id}
                    className={cn(
                      'relative inline',
                      isSentencePlaying && 'bg-[var(--surface-hover)] rounded'
                    )}
                  >
                    <TokenSpan
                      ref={el => {
                        if (el) tokenRefs.current.set(token.id, el);
                        else tokenRefs.current.delete(token.id);
                      }}
                      token={token}
                      tokenIdx={globalIdx}
                      mark={mark}
                      showPinyin={showPinyin}
                      isInWordBank={settings.underlineWordBank && wordsMap.has(token.text)}
                      isPanelHighlighted={
                        Boolean(mark) && (hoveredMarkId === mark?.id || selectedPanelMarkId === mark?.id)
                      }
                      isDragSelected={isDragSelected}
                      pinyinDisplay={settings.pinyinDisplay}
                      toneColorsEnabled={settings.toneColors}
                      tokenPinyin={tokenPinyin}
                      onPointerDown={e => handleTokenPointerDown(e, token, globalIdx)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleTapToken(token);
                        }
                      }}
                    />
                  </span>
                );
              })}

              {/* Paragraph/sentence translation helper when Pinyin / Re-read aids are toggled on */}
              {showPinyin && (
                <SentenceTranslation
                  sentenceText={entriesInPara.map(e => e.token.text).join('')}
                  passageContext={passage.text}
                />
              )}
            </div>
          ))}
        </main>
      </div>

      {/* Viewport-Safe Long-Press Pinyin Peek Card (no audio) */}
      {activePeek && activePeekMark && (
        <PeekPopover
          key={activePeekMark.id}
          word={activePeekMark.surface}
          pinyinStr={activePeekPinyin}
          glossItem={activePeekGloss}
          anchorRect={activePeek.anchorRect}
          onShowMeaning={() => {
            db.marks.update(activePeekMark.id, { peek: 'meaning' });
            setMarks(prev =>
              prev.map(m => (m.id === activePeekMark.id ? { ...m, peek: 'meaning' } : m))
            );
          }}
          onClose={() => setActivePeek(null)}
          toneColorsEnabled={settings.toneColors}
        />
      )}

      {/* Single Consistent Bottom Action Bar */}
      <footer className="sticky bottom-0 z-30 w-full border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md px-4 sm:px-6 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          {/* Left: Words drawer toggle + Read aloud */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setActivePeek(null);
                setIsWordsOpen(prev => {
                  const next = !prev;
                  if (next) setHasViewedWords(true);
                  return next;
                });
              }}
              aria-expanded={isWordsOpen}
              className={cn(
                'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center gap-1.5',
                emphasizeReviewWords
                  ? 'bg-[var(--primary)] text-white hover:bg-[var(--primary-hover)] shadow-sm'
                  : isWordsOpen
                  ? 'border border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                  : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-hover)]'
              )}
            >
              <BookMarked className="w-4 h-4" />
              <span>
                {emphasizeReviewWords ? `Review Words (${marks.length})` : `Words (${marks.length})`}
              </span>
            </button>

            <button
              type="button"
              onClick={handleToggleReadAloud}
              className={cn(
                'px-3 py-2 rounded-xl text-xs sm:text-sm font-medium border transition flex items-center gap-1.5',
                isPlayingAudio
                  ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]'
              )}
              title={isPlayingAudio ? 'Stop reading aloud' : 'Read passage aloud'}
            >
              {isPlayingAudio ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isPlayingAudio ? 'Stop' : 'Read aloud'}</span>
            </button>

            {marks.length === 0 && (
              <span className="hidden md:inline text-xs text-[var(--ink-muted)]">
                Tap or drag unfamiliar words · hold to peek pinyin
              </span>
            )}
          </div>

          {/* Right: Finish & Save (secondary until user has reviewed marked words) */}
          <button
            type="button"
            onClick={() => {
              if (marks.length === 0) {
                const completedAt = passage.completedAt ?? Date.now();
                db.passages.update(passage.id, {
                  phase: 'completed',
                  status: 'completed',
                  completedAt,
                });
                setPassage({ ...passage, phase: 'completed', status: 'completed', completedAt });
                navigate(passage.sourceFeedId ? '/library' : '/');
              } else {
                setShowFinishModal(true);
              }
            }}
            className={cn(
              'px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center gap-1.5 shrink-0',
              emphasizeFinish
                ? 'bg-[var(--primary)] text-white hover:bg-[var(--primary-hover)] shadow-sm'
                : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-hover)]'
            )}
          >
            <Check className="w-4 h-4" />
            <span>
              {wordsToSaveCount > 0 ? `Finish & Save (${wordsToSaveCount})` : 'Finish'}
            </span>
          </button>
        </div>
      </footer>

      {/* Toggleable Words Drawer / Mobile Bottom Sheet */}
      <RevealPanel
        marks={marks}
        passageText={passage.text}
        glosses={glosses}
        wordsMap={wordsMap}
        isOpen={isWordsOpen}
        hasApiKey={Boolean(settings.apiKey)}
        onClose={() => setIsWordsOpen(false)}
        onUpdateMark={async (markId, updates) => {
          await db.marks.update(markId, updates);
          setMarks(prev => prev.map(m => (m.id === markId ? { ...m, ...updates } : m)));
        }}
        onUnmark={handleUnmark}
        onApplySegmentation={async (markId, suggested) => {
          const mark = marks.find(m => m.id === markId);
          if (!mark) return;
          const sOffset = passage.text.indexOf(suggested, Math.max(0, mark.start - 10));
          if (sOffset !== -1) {
            const eOffset = sOffset + suggested.length;
            const remainingMerges = passage.merges.filter(
              m => m.end <= sOffset || m.start >= eOffset
            );
            const newMerges = [...remainingMerges, { start: sOffset, end: eOffset }];
            const resegmented = await segmentTextWithDictionary(passage.text, newMerges);
            await db.passages.update(passage.id, { tokens: resegmented, merges: newMerges });
            await db.marks.update(markId, { start: sOffset, end: eOffset, surface: suggested });
            setPassage({ ...passage, tokens: resegmented, merges: newMerges });
            setMarks(prev =>
              prev.map(m =>
                m.id === markId ? { ...m, start: sOffset, end: eOffset, surface: suggested } : m
              )
            );
          }
        }}
        onHoverMark={id => setHoveredMarkId(id)}
        selectedMarkId={selectedPanelMarkId}
        onSelectMark={handleSelectPanelMark}
        toneColorsEnabled={settings.toneColors}
        ttsVoice={settings.ttsVoice}
        ttsSpeed={settings.ttsSpeed}
      />

      {/* Finish Modal */}
      {showFinishModal && (
        <FinishModal
          charCount={passage.text.length}
          newWordsCount={newWordsCount}
          reviewSoonerCount={reviewSoonerCount}
          backDestination={passage.sourceFeedId ? '/library' : '/'}
          backLabel={passage.sourceFeedId ? 'Back to Library' : 'Back to Read'}
          onClose={() => setShowFinishModal(false)}
          onConfirmFinish={handleConfirmFinish}
        />
      )}
    </div>
  );
}
