import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { DEFAULT_CLIENT_ID, getActiveClientId, getClientConfig } from '@/lib/clients';
import { canAccessClient, getSessionClientAccess } from '@/lib/client-auth';
import { generateRunAISummary } from '@/lib/ai-harness/summarizer';

export const maxDuration = 60;

export async function POST(request: Request) {
  const access = await getSessionClientAccess();
  if (!access.authenticated) {
    return NextResponse.json({ error: 'Unauthorized: Please log in' }, { status: 401 });
  }
  if (!access.canRunInteractiveAI) {
    return NextResponse.json(
      { error: 'Forbidden: Analyst or Administrator role required to generate AI summaries' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const runId = String(body.runId || '').trim();
    if (!runId) {
      return NextResponse.json({ error: 'runId is required' }, { status: 400 });
    }

    const clientId = await getActiveClientId(body.clientId);
    if (!canAccessClient(access, clientId)) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have access to this client' },
        { status: 403 }
      );
    }

    if (!adminDb || !adminDb.collection) {
      return NextResponse.json({ error: 'Database unavailable' }, { status: 500 });
    }

    const runRef = adminDb.collection('cron_logs').doc(runId);
    const runSnap = await runRef.get();
    if (!runSnap.exists) {
      return NextResponse.json({ error: 'Run log not found' }, { status: 404 });
    }

    const runData = runSnap.data() || {};
    const runClientId = runData.clientId || DEFAULT_CLIENT_ID;
    if (runClientId !== clientId) {
      return NextResponse.json(
        { error: 'Forbidden: Run log does not belong to the active client' },
        { status: 403 }
      );
    }

    const logs = Array.isArray(runData.logs) ? runData.logs : [];
    if (logs.length === 0) {
      return NextResponse.json(
        { error: 'No Q&A results found in this run to summarize.' },
        { status: 400 }
      );
    }

    const client = await getClientConfig(clientId);
    const { summary, error } = await generateRunAISummary(client, logs);

    if (!summary) {
      return NextResponse.json(
        { error: error || 'Failed to generate AI summary' },
        { status: 400 }
      );
    }

    await runRef.update({ aiSummary: summary });

    return NextResponse.json({
      success: true,
      runId,
      aiSummary: summary,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || 'Failed to generate AI summary' },
      { status: 500 }
    );
  }
}
