import { EngineClient, EngineQueryResult, ExecutionStatus } from './types';
import { classifyRefusal } from '../citations';

const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

export function createGeminiEngine(explicitApiKey?: string): EngineClient {
  const getKey = () =>
    explicitApiKey !== undefined ? explicitApiKey.trim() : (process.env.GEMINI_API_KEY || '').trim();

  return {
    name: 'Gemini',

    isConfigured(): boolean {
      return Boolean(getKey());
    },

    async preflight(): Promise<{ ok: boolean; model: string; error?: string }> {
      const apiKey = getKey();
      if (!apiKey) {
        return { ok: false, model: DEFAULT_MODEL, error: 'Gemini API key not configured for this client' };
      }

      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
          {
            signal: AbortSignal.timeout(6000),
          }
        );

        const data = await res.json();
        if (data.models && Array.isArray(data.models)) {
          return { ok: true, model: DEFAULT_MODEL };
        }
        return {
          ok: false,
          model: DEFAULT_MODEL,
          error: data.error?.message || 'Invalid API key or model response',
        };
      } catch (e: any) {
        return { ok: false, model: DEFAULT_MODEL, error: e.message };
      }
    },

    async query(prompt: string, timeoutMs: number = 90000): Promise<EngineQueryResult> {
      const startTime = Date.now();
      const model = DEFAULT_MODEL;
      const apiKey = getKey();

      if (!apiKey) {
        return {
          engine: 'Gemini',
          model,
          status: 'api_error',
          responseText: '',
          rawCitations: [],
          latencyMs: 0,
          errorMessage: 'Gemini API key not configured for this client',
        };
      }

      try {
        // Execute with Google Search grounding tool
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              tools: [{ google_search: {} }],
              generationConfig: {
                maxOutputTokens: 1000,
                thinkingConfig: {
                  thinkingBudget: 0,
                },
              },
            }),
            signal: AbortSignal.timeout(timeoutMs),
          }
        );

        const latencyMs = Date.now() - startTime;
        const data = await res.json();

        if (data.error) {
          const errorMsg = data.error.message || JSON.stringify(data.error);
          return {
            engine: 'Gemini',
            model,
            status: 'api_error',
            responseText: '',
            rawCitations: [],
            latencyMs,
            errorMessage: errorMsg,
          };
        }

        const candidate = data.candidates?.[0];
        const text = candidate?.content?.parts?.[0]?.text || '';

        if (!text.trim()) {
          return {
            engine: 'Gemini',
            model,
            status: 'empty',
            responseText: '',
            rawCitations: [],
            latencyMs,
          };
        }

        // Extract citation URLs from Google grounding metadata
        const rawCitations: string[] = [];
        const groundingChunks = candidate?.groundingMetadata?.groundingChunks || [];
        for (const chunk of groundingChunks) {
          if (chunk.web?.uri) {
            rawCitations.push(chunk.web.uri);
          }
        }

        const isRefusal = classifyRefusal(text);
        const status: ExecutionStatus = isRefusal ? 'refusal' : 'ok';

        return {
          engine: 'Gemini',
          model,
          status,
          responseText: text,
          rawCitations,
          latencyMs,
        };
      } catch (e: any) {
        const latencyMs = Date.now() - startTime;
        const isTimeout =
          e.name === 'TimeoutError' ||
          e.message?.toLowerCase().includes('timeout') ||
          e.message?.toLowerCase().includes('aborted');
        return {
          engine: 'Gemini',
          model,
          status: isTimeout ? 'timeout' : 'api_error',
          responseText: '',
          rawCitations: [],
          latencyMs,
          errorMessage: e.message,
        };
      }
    },
  };
}

export const geminiEngine: EngineClient = createGeminiEngine();
