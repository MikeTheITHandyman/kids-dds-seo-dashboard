import { NextResponse } from 'next/server';
import {
  getLLMBudgetConfig,
  saveLLMBudgetConfig,
  loadQuestionStateMap,
  LLMPreset,
  LLMFrequency,
  PRESET_CONFIGS,
} from '@/lib/ai-harness/settings';
import { getActiveClientId, saveClientConfig } from '@/lib/clients';
import { canAccessClient, getSessionClientAccess } from '@/lib/client-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const access = await getSessionClientAccess();
  if (!access.authenticated) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const clientId = await getActiveClientId(searchParams.get('clientId'));

    if (!canAccessClient(access, clientId)) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have access to this client' },
        { status: 403 }
      );
    }

    const [config, stateMap] = await Promise.all([
      getLLMBudgetConfig(clientId),
      loadQuestionStateMap(clientId),
    ]);

    const entries = Object.values(stateMap);
    const masteredList = entries
      .filter(q => q.mastered)
      .map(q => ({
        key: q.key,
        location: q.location,
        topicName: q.topicName,
        lastTestedDate: q.lastTestedDate,
      }));

    return NextResponse.json({
      clientId,
      config,
      stats: {
        totalTracked: entries.length,
        masteredCount: masteredList.length,
        masteredList,
      },
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to load settings' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await getSessionClientAccess();
  if (!access.authenticated) {
    return NextResponse.json({ error: 'Unauthorized: Please log in' }, { status: 401 });
  }
  if (!access.isAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: Administrator role required to modify LLM settings' },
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

    const preset = body.preset as LLMPreset | undefined;

    let nextConfig: any = {};

    if (preset && preset !== 'custom' && PRESET_CONFIGS[preset]) {
      nextConfig = { ...PRESET_CONFIGS[preset] };
    } else {
      const validFrequencies: LLMFrequency[] = ['daily', 'every_other_day', 'weekly', 'monthly'];
      const frequency: LLMFrequency = validFrequencies.includes(body.frequency)
        ? body.frequency
        : 'every_other_day';
      const questionsPerRun = Math.max(1, Math.min(25, Number(body.questionsPerRun) || 6));
      const smartSkipMastered = Boolean(body.smartSkipMastered);
      const recheckDays = Math.max(7, Math.min(90, Number(body.recheckDays) || 30));

      let matchedPreset: LLMPreset = 'custom';
      for (const [key, val] of Object.entries(PRESET_CONFIGS)) {
        if (
          val.frequency === frequency &&
          val.questionsPerRun === questionsPerRun &&
          val.smartSkipMastered === smartSkipMastered
        ) {
          matchedPreset = key as LLMPreset;
          break;
        }
      }

      nextConfig = {
        preset: matchedPreset,
        frequency,
        questionsPerRun,
        smartSkipMastered,
        recheckDays,
      };
    }

    if (typeof body.autoFollowUpNotMentioned === 'boolean') {
      nextConfig.autoFollowUpNotMentioned = body.autoFollowUpNotMentioned;
    }
    if (typeof body.regionalRotationEnabled === 'boolean') {
      nextConfig.regionalRotationEnabled = body.regionalRotationEnabled;
    }
    if (typeof body.currentRegionIndex === 'number') {
      nextConfig.currentRegionIndex = Math.max(0, Math.floor(body.currentRegionIndex));
    }

    const saved = await saveLLMBudgetConfig(nextConfig, access.email, clientId);

    // Also keep regional settings synced on client config if passed
    if (
      typeof body.regionalRotationEnabled === 'boolean' ||
      typeof body.currentRegionIndex === 'number'
    ) {
      await saveClientConfig(clientId, {
        ...(typeof body.regionalRotationEnabled === 'boolean'
          ? { regionalRotationEnabled: body.regionalRotationEnabled }
          : {}),
        ...(typeof body.currentRegionIndex === 'number'
          ? { currentRegionIndex: nextConfig.currentRegionIndex }
          : {}),
      });
    }

    return NextResponse.json({ success: true, config: saved });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to save LLM settings' }, { status: 500 });
  }
}
