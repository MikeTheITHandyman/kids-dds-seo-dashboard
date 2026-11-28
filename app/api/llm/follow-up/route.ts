import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { DEFAULT_CLIENT_ID, getActiveClientId, getClientConfig } from '@/lib/clients';
import { canAccessClient, getSessionClientAccess } from '@/lib/client-auth';
import { buildWhyNotMentionedPrompt } from '@/lib/ai-harness/settings';
import { getClientEngines } from '@/lib/ai-harness/preflight';
import type { EngineClient } from '@/lib/ai-harness/engines/types';

export const maxDuration = 60;

export async function POST(request: Request) {
  const access = await getSessionClientAccess();
  if (!access.authenticated) {
    return NextResponse.json({ error: 'Unauthorized: Please log in' }, { status: 401 });
  }
  if (!access.canRunInteractiveAI) {
    return NextResponse.json(
      { error: 'Forbidden: Analyst or Administrator role required to run LLM follow-ups' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const {
      runId,
      logIndex,
      prompt,
      originalResponse,
      engine: engineKey,
      clientId: rawClientId,
    } = body;

    if (!prompt || !originalResponse || !engineKey) {
      return NextResponse.json(
        { error: 'prompt, originalResponse, and engine are required' },
        { status: 400 }
      );
    }

    const clientId = await getActiveClientId(rawClientId);
    if (!canAccessClient(access, clientId)) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have access to this client' },
        { status: 403 }
      );
    }

    const client = await getClientConfig(clientId);
    const clientEngines = await getClientEngines(clientId);

    const engineMap: Record<string, EngineClient> = {
      chatgpt: clientEngines.openai,
      openai: clientEngines.openai,
      claude: clientEngines.claude,
      gemini: clientEngines.gemini,
    };

    const selectedEngine = engineMap[String(engineKey).toLowerCase()];
    if (!selectedEngine) {
      return NextResponse.json({ error: `Unsupported engine: ${engineKey}` }, { status: 400 });
    }

    if (!selectedEngine.isConfigured()) {
      return NextResponse.json(
        {
          error: `${selectedEngine.name} API key is not configured for ${client.name}. Add this client's own API key in Settings & Clients.`,
        },
        { status: 400 }
      );
    }

    // If runId is provided, verify it belongs to the authorized clientId BEFORE running the LLM query
    let runRef: any = null;
    let runSnap: any = null;
    if (runId && adminDb && adminDb.collection) {
      runRef = adminDb.collection('cron_logs').doc(runId);
      runSnap = await runRef.get();
      if (runSnap.exists) {
        const runClientId = runSnap.data()?.clientId || DEFAULT_CLIENT_ID;
        if (runClientId !== clientId) {
          return NextResponse.json(
            { error: 'Forbidden: Audit log does not belong to the requested client' },
            { status: 403 }
          );
        }
      }
    }

    const followUpPrompt = buildWhyNotMentionedPrompt(prompt, originalResponse, client);
    const result = await selectedEngine.query(followUpPrompt, 25000);

    if (!result.responseText || result.status === 'api_error' || result.status === 'timeout') {
      return NextResponse.json(
        {
          error:
            result.errorMessage ||
            `${selectedEngine.name} failed to generate a follow-up response (${result.status})`,
        },
        { status: 502 }
      );
    }

    const followUpText = result.responseText.trim();

    // Persist follow-up response into Firestore cron_logs if runId is provided and verified
    if (runRef && runSnap && runSnap.exists) {
      try {
        const data = runSnap.data() || {};
        const logs = Array.isArray(data.logs) ? [...data.logs] : [];
        const targetIdx =
          typeof logIndex === 'number' && logs[logIndex]?.prompt === prompt
            ? logIndex
            : logs.findIndex((l: any) => l.prompt === prompt);

        if (targetIdx !== -1 && logs[targetIdx]) {
          const fieldMap: Record<string, string> = {
            OpenAI: 'chatgptFollowUp',
            Claude: 'claudeFollowUp',
            Gemini: 'geminiFollowUp',
          };
          const fieldName = fieldMap[selectedEngine.name] || 'followUp';
          logs[targetIdx] = {
            ...logs[targetIdx],
            [fieldName]: followUpText,
            engines: {
              ...(logs[targetIdx].engines || {}),
              [selectedEngine.name]: {
                ...(logs[targetIdx].engines?.[selectedEngine.name] || {}),
                followUp: followUpText,
              },
            },
          };
          await runRef.update({ logs });
        }
      } catch (persistErr) {
        console.error('Failed to persist follow-up to cron_logs:', persistErr);
      }
    }

    return NextResponse.json({
      success: true,
      engine: selectedEngine.name,
      followUpPrompt,
      followUpResponse: followUpText,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || 'Failed to execute follow-up query' },
      { status: 500 }
    );
  }
}
