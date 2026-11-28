import { EngineClient } from './engines/types';
import { createOpenAIEngine } from './engines/openai';
import { createGeminiEngine } from './engines/gemini';
import { createClaudeEngine } from './engines/claude';
import { DEFAULT_CLIENT_ID } from '../clients';
import { getEffectiveClientLLMKeys } from '../client-secrets';

export interface PreflightReport {
  timestamp: string;
  clientId: string;
  activeEngines: EngineClient[];
  abortedEngines: { name: string; model: string; reason: string }[];
  isDegraded: boolean;
  alertNeeded: boolean;
  alertMessage?: string;
}

/**
 * Returns client-scoped engine instances backed strictly by that client's API keys.
 * Non-default clients NEVER fall back to Kids Dentist's environment keys.
 */
export async function getClientEngines(clientId: string = DEFAULT_CLIENT_ID): Promise<{
  openai: EngineClient;
  claude: EngineClient;
  gemini: EngineClient;
  all: EngineClient[];
}> {
  const keys = await getEffectiveClientLLMKeys(clientId);
  const openai = createOpenAIEngine(keys.openaiApiKey || '');
  const claude = createClaudeEngine(keys.anthropicApiKey || '', keys.anthropicWorkspaceId || '');
  const gemini = createGeminiEngine(keys.geminiApiKey || '');

  return {
    openai,
    claude,
    gemini,
    all: [openai, claude, gemini],
  };
}

export async function runPreflightChecks(
  clientId: string = DEFAULT_CLIENT_ID
): Promise<PreflightReport> {
  const { all: allEngines } = await getClientEngines(clientId);

  const activeEngines: EngineClient[] = [];
  const abortedEngines: { name: string; model: string; reason: string }[] = [];

  for (const engine of allEngines) {
    if (!engine.isConfigured()) {
      abortedEngines.push({
        name: engine.name,
        model: 'N/A',
        reason: 'API key not configured for this client',
      });
      continue;
    }

    const check = await engine.preflight();
    if (check.ok) {
      activeEngines.push(engine);
    } else {
      abortedEngines.push({
        name: engine.name,
        model: check.model,
        reason: check.error || 'Preflight test failed',
      });
    }
  }

  // A run is degraded if any configured engine failed its preflight check
  const configuredFailed = abortedEngines.filter(
    e => e.reason !== 'API key not configured for this client'
  );
  const isDegraded = configuredFailed.length > 0;
  const alertNeeded = isDegraded || activeEngines.length === 0;

  let alertMessage: string | undefined;
  if (configuredFailed.length > 0) {
    alertMessage = `AI Visibility Preflight Warning: ${configuredFailed
      .map(e => `${e.name} (${e.model}: ${e.reason})`)
      .join(', ')}`;
  } else if (activeEngines.length === 0) {
    alertMessage = `No LLM API keys are configured for this client. Add OpenAI, Claude, or Gemini API keys in Settings & Clients.`;
  }

  return {
    timestamp: new Date().toISOString(),
    clientId,
    activeEngines,
    abortedEngines,
    isDegraded,
    alertNeeded,
    alertMessage,
  };
}
