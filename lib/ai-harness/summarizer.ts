import type { ClientConfig } from '../clients';
import { getClientEngines } from './preflight';
import { extractEngineOutcome, EngineKey } from './changes';

export interface EngineSummaryBlock {
  summary: string;
  recommendedActions: string[];
  mentionedCount: number;
  totalTested: number;
}

export interface RunAISummary {
  generatedAt: string;
  generatedByEngine: string;
  chatgpt: EngineSummaryBlock;
  claude: EngineSummaryBlock;
  gemini: EngineSummaryBlock;
}

function buildEngineDigest(logs: any[], engine: EngineKey): {
  mentionedCount: number;
  totalTested: number;
  digestText: string;
} {
  let mentionedCount = 0;
  let totalTested = 0;
  const lines: string[] = [];

  for (const log of logs) {
    const outcome = extractEngineOutcome(log, engine);
    if (!outcome.hasResponse) continue;
    totalTested++;
    if (outcome.mentioned) mentionedCount++;

    const rawResp =
      engine === 'chatgpt'
        ? log.chatgptResponse || log.engines?.OpenAI?.response || ''
        : engine === 'claude'
        ? log.claudeResponse || log.engines?.Claude?.response || ''
        : log.geminiResponse || log.engines?.Gemini?.response || '';

    const followUp =
      engine === 'chatgpt'
        ? log.chatgptFollowUp || log.engines?.OpenAI?.followUp || ''
        : engine === 'claude'
        ? log.claudeFollowUp || log.engines?.Claude?.followUp || ''
        : log.geminiFollowUp || log.engines?.Gemini?.followUp || '';

    const snippet = String(rawResp).replace(/\s+/g, ' ').slice(0, 320);
    const fuSnippet = followUp ? ` | Follow-up reason: ${String(followUp).replace(/\s+/g, ' ').slice(0, 200)}` : '';
    const statusLabel = outcome.mentioned
      ? `MENTIONED${outcome.position ? ` (Rank #${outcome.position})` : ''}`
      : 'NOT MENTIONED';

    lines.push(
      `- [${log.location || 'General'} | ${log.topic || 'Question'}] ${statusLabel}\n  Q: ${log.prompt}\n  Excerpt: ${snippet}${fuSnippet}`
    );
  }

  return {
    mentionedCount,
    totalTested,
    digestText: lines.length > 0 ? lines.join('\n') : '(No responses recorded for this engine in this run)',
  };
}

/**
 * Generates an actionable executive summary + recommended actions for all 3 LLMs
 * in a single low-cost API call using ONLY that client's configured API key.
 */
export async function generateRunAISummary(
  client: ClientConfig,
  logs: any[]
): Promise<{ summary?: RunAISummary; error?: string }> {
  if (!Array.isArray(logs) || logs.length === 0) {
    return { error: 'No Q&A logs available in this run to summarize.' };
  }

  const clientEngines = await getClientEngines(client.id);
  // Prefer Gemini (cheapest/fastest) -> OpenAI -> Claude, strictly from this client's keys
  const availableEngines = [clientEngines.gemini, clientEngines.openai, clientEngines.claude].filter(
    e => e.isConfigured()
  );

  if (availableEngines.length === 0) {
    return {
      error: `No LLM API keys are configured for ${client.name}. Add this client's API keys in Settings & Clients.`,
    };
  }

  const gptDigest = buildEngineDigest(logs, 'chatgpt');
  const claudeDigest = buildEngineDigest(logs, 'claude');
  const geminiDigest = buildEngineDigest(logs, 'gemini');

  const prompt = [
    `You are an AI Search Optimization (GEO / AEO) consultant analyzing an LLM visibility audit for "${client.name}" (${client.domain || 'website'}, ${client.primaryLocation || 'local market'}, category: ${client.businessType || 'local organization'}, services: ${client.services || 'core services'}).`,
    ``,
    `Below are the test results from a single audit run across ChatGPT, Claude, and Gemini:`,
    ``,
    `=== CHATGPT (${gptDigest.mentionedCount}/${gptDigest.totalTested} mentioned) ===`,
    gptDigest.digestText,
    ``,
    `=== CLAUDE (${claudeDigest.mentionedCount}/${claudeDigest.totalTested} mentioned) ===`,
    claudeDigest.digestText,
    ``,
    `=== GEMINI (${geminiDigest.mentionedCount}/${geminiDigest.totalTested} mentioned) ===`,
    geminiDigest.digestText,
    ``,
    `TASK:`,
    `For EACH of the 3 LLMs ("chatgpt", "claude", "gemini"), return:`,
    `1. "summary": A concise 2-3 sentence executive summary of how ${client.name} performed on that LLM (which cities/topics worked, which were missed, and which competitors showed up instead). If 0 questions were tested for that LLM, say so briefly.`,
    `2. "recommendedActions": An array of 2-4 specific, concrete, prioritized action items specifically focused on fixing the "NOT MENTIONED" responses (or moving up in rank if all were mentioned). Mention specific pages, local SEO/GBP signals, directory listings, reviews, or content topics to add on ${client.domain || 'the website'}. Avoid generic fluff.`,
    ``,
    `Return ONLY valid JSON with this exact shape (no markdown fences, no commentary):`,
    `{`,
    `  "chatgpt": { "summary": "...", "recommendedActions": ["...", "..."] },`,
    `  "claude": { "summary": "...", "recommendedActions": ["...", "..."] },`,
    `  "gemini": { "summary": "...", "recommendedActions": ["...", "..."] }`,
    `}`,
  ].join('\n');

  let rawText = '';
  let usedEngine = '';
  let lastError = '';

  for (const engine of availableEngines) {
    const res = await engine.query(prompt, 30000);
    if (res.responseText && res.status === 'ok') {
      rawText = res.responseText;
      usedEngine = engine.name;
      break;
    }
    lastError = res.errorMessage || `${engine.name} returned ${res.status}`;
  }

  if (!rawText) {
    return { error: lastError || 'Failed to generate AI summary from configured LLM engine.' };
  }

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return { error: 'Could not parse AI summary JSON response.' };
  }

  try {
    const parsed = JSON.parse(jsonMatch[0]);
    const normalizeBlock = (
      raw: any,
      stats: { mentionedCount: number; totalTested: number }
    ): EngineSummaryBlock => ({
      summary:
        typeof raw?.summary === 'string' && raw.summary.trim()
          ? raw.summary.trim()
          : stats.totalTested === 0
          ? 'No responses recorded for this engine in this run.'
          : `Mentioned in ${stats.mentionedCount} of ${stats.totalTested} tested questions.`,
      recommendedActions: Array.isArray(raw?.recommendedActions)
        ? raw.recommendedActions
            .map((a: any) => String(a || '').trim())
            .filter(Boolean)
            .slice(0, 5)
        : [],
      mentionedCount: stats.mentionedCount,
      totalTested: stats.totalTested,
    });

    return {
      summary: {
        generatedAt: new Date().toISOString(),
        generatedByEngine: usedEngine,
        chatgpt: normalizeBlock(parsed.chatgpt, gptDigest),
        claude: normalizeBlock(parsed.claude, claudeDigest),
        gemini: normalizeBlock(parsed.gemini, geminiDigest),
      },
    };
  } catch (e: any) {
    return { error: `Invalid JSON returned by AI summarizer: ${e.message}` };
  }
}
