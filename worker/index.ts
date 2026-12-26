import { DeepSeekProvider } from '../lib/llm/deepseek';
import { GLOSS_SYSTEM_PROMPT, TRANSLATE_SYSTEM_PROMPT } from '../lib/llm/prompts';
import { GlossResponseSchema, TranslateResponseSchema } from '../lib/llm/schemas';

export interface Env {
  DEEPSEEK_API_KEY?: string;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Basic SSRF protection for user-supplied LLM base URLs.
 * Only permits public HTTPS origins.
 */
function validateBaseUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Invalid LLM base URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'LLM base URL must use HTTPS.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { ok: false, error: 'Private or local LLM base URLs are not permitted via proxy.' };
  }

  return { ok: true, url: rawUrl.replace(/\/+$/, '') };
}

function extractLlmConfig(request: Request, env: Env) {
  const userApiKey = request.headers.get('x-user-api-key') || '';
  const userBaseUrl = request.headers.get('x-llm-base-url') || 'https://api.deepseek.com';
  const userModel = request.headers.get('x-llm-model') || 'deepseek-chat';
  const apiKey = userApiKey || env.DEEPSEEK_API_KEY || '';

  return { apiKey, userBaseUrl, userModel };
}

async function handlePing(request: Request, env: Env): Promise<Response> {
  try {
    const { apiKey, userBaseUrl, userModel } = extractLlmConfig(request, env);

    if (!apiKey) {
      return jsonResponse(
        { ok: false, error: 'No API key provided. Please enter a valid API key in Settings.' },
        400
      );
    }

    const validated = validateBaseUrl(userBaseUrl);
    if (!validated.ok) {
      return jsonResponse({ ok: false, error: validated.error }, 400);
    }

    const url = `${validated.url}/chat/completions`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: userModel,
        messages: [{ role: 'user', content: 'Ping' }],
        max_tokens: 5,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      const errText = await res.text();
      let errorMsg = `Provider error (${res.status})`;
      try {
        const parsed = JSON.parse(errText);
        errorMsg = parsed.error?.message || parsed.message || errorMsg;
      } catch {
        errorMsg = errText.slice(0, 200) || errorMsg;
      }
      return jsonResponse({ ok: false, error: errorMsg }, res.status);
    }

    return jsonResponse({ ok: true, model: userModel });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Connection failed';
    return jsonResponse({ ok: false, error: message }, 500);
  }
}

async function handleGloss(request: Request, env: Env): Promise<Response> {
  try {
    const { apiKey, userBaseUrl, userModel } = extractLlmConfig(request, env);

    if (!apiKey) {
      return jsonResponse(
        { ok: false, error: 'No API key provided. Please configure your key in Settings.' },
        400
      );
    }

    const validated = validateBaseUrl(userBaseUrl);
    if (!validated.ok) {
      return jsonResponse({ ok: false, error: validated.error }, 400);
    }

    const body = (await request.json()) as {
      passageTitle?: string;
      context?: string;
      items?: unknown[];
    };
    const { passageTitle, context, items } = body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return jsonResponse({ ok: false, error: 'No items provided' }, 400);
    }

    const provider = new DeepSeekProvider({
      apiKey,
      baseUrl: validated.url,
      model: userModel,
    });

    const userMessageContent = `Passage: ${passageTitle || 'Untitled'}
Passage context:
"""
${context || ''}
"""

Please explain the following ${items.length} words in context:
${JSON.stringify(items, null, 2)}`;

    const response = await provider.chatJSON(
      [
        { role: 'system', content: GLOSS_SYSTEM_PROMPT },
        { role: 'user', content: userMessageContent },
      ],
      GlossResponseSchema
    );

    return jsonResponse({ ok: true, data: response });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate contextual gloss';
    return jsonResponse({ ok: false, error: message }, 500);
  }
}

async function handleTranslate(request: Request, env: Env): Promise<Response> {
  try {
    const { apiKey, userBaseUrl, userModel } = extractLlmConfig(request, env);

    if (!apiKey) {
      return jsonResponse({ ok: false, error: 'No API key provided' }, 400);
    }

    const validated = validateBaseUrl(userBaseUrl);
    if (!validated.ok) {
      return jsonResponse({ ok: false, error: validated.error }, 400);
    }

    const body = (await request.json()) as {
      sentences?: unknown[];
      context?: string;
    };
    const { sentences, context } = body;

    if (!sentences || !Array.isArray(sentences) || sentences.length === 0) {
      return jsonResponse({ ok: false, error: 'No sentences provided' }, 400);
    }

    const provider = new DeepSeekProvider({
      apiKey,
      baseUrl: validated.url,
      model: userModel,
    });

    const userMessageContent = `Passage Context:
"""
${context || ''}
"""

Translate these sentence(s) to natural English:
${JSON.stringify(sentences, null, 2)}`;

    const response = await provider.chatJSON(
      [
        { role: 'system', content: TRANSLATE_SYSTEM_PROMPT },
        { role: 'user', content: userMessageContent },
      ],
      TranslateResponseSchema
    );

    return jsonResponse({ ok: true, data: response });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Translation failed';
    return jsonResponse({ ok: false, error: message }, 500);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'POST') {
      if (url.pathname === '/api/llm/ping') {
        return handlePing(request, env);
      }
      if (url.pathname === '/api/llm/gloss') {
        return handleGloss(request, env);
      }
      if (url.pathname === '/api/llm/translate') {
        return handleTranslate(request, env);
      }
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404);
  },
};
