import { db, getSettings, type AppSettings, type GlossItem, type Mark, type Passage } from '@/lib/db';
import { buildDictionaryFallbackGloss } from '@/lib/dict/cedict';
import { DeepSeekProvider } from '@/lib/llm/deepseek';
import { GLOSS_SYSTEM_PROMPT, TRANSLATE_SYSTEM_PROMPT } from '@/lib/llm/prompts';
import { GlossResponseSchema, TranslateResponseSchema } from '@/lib/llm/schemas';

// Simple fast string hash for cache keys
export function generateHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36);
}

export function getGlossCacheKey(word: string, sentence: string): string {
  return generateHash(`${word}|${sentence}`);
}

export function getTranslationCacheKey(sentence: string): string {
  return generateHash(sentence);
}

/**
 * Extracts appropriate context window for LLM prompt (§7.1)
 */
export function extractPassageContext(passageText: string, words: string[]): string {
  if (passageText.length <= 4000) {
    return passageText;
  }

  const paragraphs = passageText.split('\n');
  const relevantIndices = new Set<number>();

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    if (words.some(w => p.includes(w))) {
      if (i > 0) relevantIndices.add(i - 1);
      relevantIndices.add(i);
      if (i < paragraphs.length - 1) relevantIndices.add(i + 1);
    }
  }

  const sorted = Array.from(relevantIndices).sort((a, b) => a - b);
  return sorted.map(idx => paragraphs[idx]).join('\n\n');
}

/**
 * Tests connection to the configured LLM provider.
 * Calls the provider directly from the browser by default; routes via /api/llm/ping only if useCorsProxy is enabled.
 */
export async function testLlmConnection(
  settings: Pick<AppSettings, 'apiKey' | 'baseUrl' | 'model' | 'useCorsProxy'>
): Promise<{ ok: boolean; model?: string; error?: string }> {
  const apiKey = settings.apiKey.trim();
  const baseUrl = (settings.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
  const model = settings.model || 'deepseek-chat';

  if (!apiKey) {
    return { ok: false, error: 'No API key provided. Please enter a valid API key.' };
  }

  if (settings.useCorsProxy) {
    const res = await fetch('/api/llm/ping', {
      method: 'POST',
      headers: {
        'x-user-api-key': apiKey,
        'x-llm-base-url': baseUrl,
        'x-llm-model': model,
      },
    });
    return (await res.json()) as { ok: boolean; model?: string; error?: string };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Ping' }],
        max_tokens: 5,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      let errorMsg = `Provider error (${res.status})`;
      try {
        const parsed = JSON.parse(errText);
        errorMsg = parsed.error?.message || parsed.message || errorMsg;
      } catch {
        errorMsg = errText.slice(0, 200) || errorMsg;
      }
      return { ok: false, error: errorMsg };
    }

    return { ok: true, model };
  } catch (err: unknown) {
    const message =
      err instanceof TypeError
        ? 'Network or CORS error. If this provider blocks direct browser requests, enable "Use CORS proxy".'
        : err instanceof Error
        ? err.message
        : 'Connection failed';
    return { ok: false, error: message };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches contextual glosses for marks.
 * Checks Dexie cache first, batches LLM calls (direct from browser by default, or via Worker proxy), and falls back to CC-CEDICT.
 */
export async function fetchGlossesForMarks(
  passage: Passage,
  marks: Mark[],
  options: { forceRefresh?: boolean } = {}
): Promise<Map<string, GlossItem>> {
  const result = new Map<string, GlossItem>();
  const settings = await getSettings();
  const hasKey = Boolean(settings.apiKey?.trim());

  const marksNeedingFetch: Mark[] = [];

  // 1. Check local LLM cache first
  for (const mark of marks) {
    const fullKey = mark.glossKey || getGlossCacheKey(mark.surface, mark.surface);

    if (!options.forceRefresh) {
      const cached = await db.glossCache.get(fullKey);
      if (cached && !cached.data.isDictionaryFallback) {
        result.set(mark.id, cached.data);
        continue;
      }
    }
    marksNeedingFetch.push(mark);
  }

  if (marksNeedingFetch.length === 0) {
    return result;
  }

  // 2. If no API key is provided, use offline dictionary fallback (do not persist in LLM glossCache)
  if (!hasKey) {
    for (const mark of marksNeedingFetch) {
      const fallback = await buildDictionaryFallbackGloss(mark.surface);
      result.set(mark.id, fallback);
    }
    return result;
  }

  // 3. Batch LLM requests (max 25 per request)
  const BATCH_SIZE = 25;
  const batches: Mark[][] = [];
  for (let i = 0; i < marksNeedingFetch.length; i += BATCH_SIZE) {
    batches.push(marksNeedingFetch.slice(i, i + BATCH_SIZE));
  }

  for (const batch of batches) {
    const words = batch.map(m => m.surface);
    const context = extractPassageContext(passage.text, words);

    const items = batch.map(m => {
      const token = passage.tokens.find(t => t.start === m.start);
      const sentenceText = token
        ? passage.text.slice(Math.max(0, m.start - 20), Math.min(passage.text.length, m.end + 20))
        : m.surface;
      return {
        id: m.id,
        word: m.surface,
        sentence: sentenceText,
      };
    });

    try {
      let responseItems: GlossItem[] | undefined;

      if (settings.useCorsProxy) {
        const res = await fetch('/api/llm/gloss', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-api-key': settings.apiKey,
            'x-llm-base-url': settings.baseUrl,
            'x-llm-model': settings.model,
          },
          body: JSON.stringify({
            passageTitle: passage.title,
            context,
            items,
          }),
        });

        if (!res.ok) {
          throw new Error('Gloss API responded with error');
        }
        const json = await res.json();
        if (json.ok && json.data?.items) {
          responseItems = json.data.items;
        }
      } else {
        const provider = new DeepSeekProvider({
          apiKey: settings.apiKey,
          baseUrl: settings.baseUrl || 'https://api.deepseek.com',
          model: settings.model || 'deepseek-chat',
        });

        const userMessageContent = `Passage: ${passage.title || 'Untitled'}
Passage context:
"""
${context || ''}
"""

Please explain the following ${items.length} words in context:
${JSON.stringify(items, null, 2)}`;

        const parsed = await provider.chatJSON(
          [
            { role: 'system', content: GLOSS_SYSTEM_PROMPT },
            { role: 'user', content: userMessageContent },
          ],
          GlossResponseSchema
        );
        responseItems = parsed.items;
      }

      if (responseItems) {
        for (const item of responseItems) {
          const mark = batch.find(m => m.id === item.id) || batch.find(m => m.surface === item.word);
          if (mark) {
            const key = getGlossCacheKey(mark.surface, item.word);
            result.set(mark.id, item);
            await db.glossCache.put({ key, data: item, createdAt: Date.now() });
          }
        }
      }
    } catch (err) {
      console.warn('LLM gloss fetch failed, falling back to dictionary for batch:', err);
      for (const mark of batch) {
        if (!result.has(mark.id)) {
          const fallback = await buildDictionaryFallbackGloss(mark.surface);
          result.set(mark.id, fallback);
        }
      }
    }
  }

  return result;
}

/**
 * Fetches sentence translation with caching (§7.3)
 */
export async function fetchSentenceTranslation(
  sentenceText: string,
  passageContext: string
): Promise<string> {
  const cacheKey = getTranslationCacheKey(sentenceText);
  const cached = await db.translationCache.get(cacheKey);
  if (cached) {
    return cached.translation;
  }

  const settings = await getSettings();
  if (!settings.apiKey?.trim()) {
    return 'Add DeepSeek API key in Settings for automatic translations.';
  }

  try {
    let translation: string | undefined;

    if (settings.useCorsProxy) {
      const res = await fetch('/api/llm/translate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-api-key': settings.apiKey,
          'x-llm-base-url': settings.baseUrl,
          'x-llm-model': settings.model,
        },
        body: JSON.stringify({
          context: passageContext.slice(0, 2000),
          sentences: [{ id: 's_0', text: sentenceText }],
        }),
      });

      if (res.ok) {
        const json = await res.json();
        translation = json.data?.items?.[0]?.translation;
      }
    } else {
      const provider = new DeepSeekProvider({
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl || 'https://api.deepseek.com',
        model: settings.model || 'deepseek-chat',
      });

      const userMessageContent = `Passage Context:
"""
${passageContext.slice(0, 2000)}
"""

Translate these sentence(s) to natural English:
${JSON.stringify([{ id: 's_0', text: sentenceText }], null, 2)}`;

      const parsed = await provider.chatJSON(
        [
          { role: 'system', content: TRANSLATE_SYSTEM_PROMPT },
          { role: 'user', content: userMessageContent },
        ],
        TranslateResponseSchema
      );
      translation = parsed.items?.[0]?.translation;
    }

    if (translation) {
      await db.translationCache.put({
        key: cacheKey,
        translation,
        createdAt: Date.now(),
      });
      return translation;
    }
  } catch (err) {
    console.error('Translation error:', err);
  }

  return 'Translation currently unavailable.';
}
