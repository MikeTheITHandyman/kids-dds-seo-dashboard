import { NextResponse } from 'next/server';
import { getActiveClientId } from '@/lib/clients';
import { canAccessClient, getSessionClientAccess } from '@/lib/client-auth';
import { getClientLLMKeysStatus, saveClientLLMKeys } from '@/lib/client-secrets';
import { runPreflightChecks } from '@/lib/ai-harness/preflight';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: Request) {
  const access = await getSessionClientAccess();
  if (!access.authenticated) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!access.isAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: Administrator role required to view API key status' },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const clientId = await getActiveClientId(searchParams.get('clientId'));

    if (!canAccessClient(access, clientId)) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have admin access to this client' },
        { status: 403 }
      );
    }

    const status = await getClientLLMKeysStatus(clientId);
    return NextResponse.json({ status });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || 'Failed to load client API key status' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const access = await getSessionClientAccess();
  if (!access.authenticated) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!access.isAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: Administrator role required to manage client API keys' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const clientId = await getActiveClientId(body.clientId);

    if (!canAccessClient(access, clientId)) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have admin access to this client' },
        { status: 403 }
      );
    }

    if (body.action === 'test') {
      const report = await runPreflightChecks(clientId);
      return NextResponse.json({
        success: true,
        activeEngines: report.activeEngines.map(e => e.name),
        abortedEngines: report.abortedEngines,
        alertMessage: report.alertMessage || null,
      });
    }

    const status = await saveClientLLMKeys(
      clientId,
      {
        openaiApiKey: typeof body.openaiApiKey === 'string' ? body.openaiApiKey : undefined,
        anthropicApiKey: typeof body.anthropicApiKey === 'string' ? body.anthropicApiKey : undefined,
        anthropicWorkspaceId:
          typeof body.anthropicWorkspaceId === 'string' ? body.anthropicWorkspaceId : undefined,
        geminiApiKey: typeof body.geminiApiKey === 'string' ? body.geminiApiKey : undefined,
        clearOpenai: Boolean(body.clearOpenai),
        clearAnthropic: Boolean(body.clearAnthropic),
        clearGemini: Boolean(body.clearGemini),
      },
      access.email
    );

    return NextResponse.json({ success: true, status });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || 'Failed to save client API keys' },
      { status: 500 }
    );
  }
}
