// Pure change/delta computation for repeated LLM questions across runs

export type EngineKey = 'chatgpt' | 'claude' | 'gemini';
export type ChangeType = 'gained' | 'lost' | 'rank_up' | 'rank_down' | 'unchanged' | 'new';

export interface EngineOutcome {
  mentioned: boolean;
  position: number | null;
  hasResponse: boolean;
}

export interface QuestionChangeItem {
  id: string;
  questionKey: string;
  prompt: string;
  topic: string;
  location: string;
  engine: EngineKey;
  changeType: Exclude<ChangeType, 'unchanged' | 'new'>;
  previousDate: string;
  currentDate: string;
  prevMentioned: boolean;
  currMentioned: boolean;
  prevPosition: number | null;
  currPosition: number | null;
  summaryLabel: string;
}

export interface RunDeltaSummary {
  runId: string;
  changes: QuestionChangeItem[];
  /** Map of `${questionKey}::${engine}` -> QuestionChangeItem for inline badges */
  byQuestionEngine: Record<string, QuestionChangeItem>;
  countsByEngine: Record<
    EngineKey,
    { gained: number; lost: number; rankUp: number; rankDown: number }
  >;
}

/**
 * Normalizes a question identity across runs so the exact same question asked
 * on different dates is matched reliably even if minor whitespace differs.
 */
export function getQuestionMatchKey(log: any): string {
  if (log?.key && typeof log.key === 'string') {
    return log.key.toLowerCase().trim();
  }
  const promptNorm = String(log?.prompt || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (promptNorm) return promptNorm;
  const loc = String(log?.location || '').toLowerCase().trim();
  const topic = String(log?.topic || '').toLowerCase().trim();
  return `${loc}::${topic}`;
}

export function extractEngineOutcome(log: any, engine: EngineKey): EngineOutcome {
  if (engine === 'chatgpt') {
    const engObj = log?.engines?.OpenAI;
    const response = log?.chatgptResponse ?? engObj?.response ?? '';
    const mentioned = Boolean(log?.chatgptMentioned ?? engObj?.mentioned ?? false);
    const pos =
      typeof engObj?.listPosition === 'number'
        ? engObj.listPosition
        : typeof log?.chatgptPosition === 'number'
        ? log.chatgptPosition
        : null;
    return { mentioned, position: mentioned ? pos : null, hasResponse: Boolean(String(response).trim()) };
  }
  if (engine === 'claude') {
    const engObj = log?.engines?.Claude;
    const response = log?.claudeResponse ?? engObj?.response ?? '';
    const mentioned = Boolean(log?.claudeMentioned ?? engObj?.mentioned ?? false);
    const pos =
      typeof engObj?.listPosition === 'number'
        ? engObj.listPosition
        : typeof log?.claudePosition === 'number'
        ? log.claudePosition
        : null;
    return { mentioned, position: mentioned ? pos : null, hasResponse: Boolean(String(response).trim()) };
  }
  const engObj = log?.engines?.Gemini;
  const response = log?.geminiResponse ?? engObj?.response ?? '';
  const mentioned = Boolean(log?.geminiMentioned ?? engObj?.mentioned ?? false);
  const pos =
    typeof engObj?.listPosition === 'number'
      ? engObj.listPosition
      : typeof log?.geminiPosition === 'number'
      ? log.geminiPosition
      : null;
  return { mentioned, position: mentioned ? pos : null, hasResponse: Boolean(String(response).trim()) };
}

export function classifyOutcomeChange(
  prev: EngineOutcome,
  curr: EngineOutcome
): { type: ChangeType; label: string } {
  if (!prev.mentioned && curr.mentioned) {
    const posStr = curr.position ? ` (#${curr.position})` : '';
    return { type: 'gained', label: `Not Mentioned → Mentioned${posStr}` };
  }
  if (prev.mentioned && !curr.mentioned) {
    const posStr = prev.position ? ` (#${prev.position})` : '';
    return { type: 'lost', label: `Mentioned${posStr} → Not Mentioned` };
  }
  if (
    prev.mentioned &&
    curr.mentioned &&
    prev.position !== null &&
    curr.position !== null &&
    prev.position !== curr.position
  ) {
    if (curr.position < prev.position) {
      return { type: 'rank_up', label: `Rank Up: #${prev.position} → #${curr.position}` };
    }
    return { type: 'rank_down', label: `Rank Down: #${prev.position} → #${curr.position}` };
  }
  return { type: 'unchanged', label: 'No Change' };
}

/**
 * Given runs ordered newest-first (`runs[0]` is latest), computes for every run
 * how each question+engine changed compared to the MOST RECENT PRIOR run that asked the same question.
 */
export function computeAllRunDeltas(runsNewestFirst: any[]): Record<string, RunDeltaSummary> {
  const result: Record<string, RunDeltaSummary> = {};
  // Walk chronologically (oldest -> newest) so we track the latest prior outcome for each question+engine
  const chronological = [...runsNewestFirst].reverse();
  const lastSeen: Record<string, { date: string; outcome: EngineOutcome }> = {};

  const engines: EngineKey[] = ['chatgpt', 'claude', 'gemini'];

  for (const run of chronological) {
    const runId = String(run.id || '');
    const runDate = String(run.date || 'Recent');
    const logs = Array.isArray(run.logs) ? run.logs : [];

    const changes: QuestionChangeItem[] = [];
    const byQuestionEngine: Record<string, QuestionChangeItem> = {};
    const countsByEngine: RunDeltaSummary['countsByEngine'] = {
      chatgpt: { gained: 0, lost: 0, rankUp: 0, rankDown: 0 },
      claude: { gained: 0, lost: 0, rankUp: 0, rankDown: 0 },
      gemini: { gained: 0, lost: 0, rankUp: 0, rankDown: 0 },
    };

    for (const log of logs) {
      const qKey = getQuestionMatchKey(log);

      for (const engine of engines) {
        const currOutcome = extractEngineOutcome(log, engine);
        if (!currOutcome.hasResponse) continue;

        const stateKey = `${qKey}::${engine}`;
        const previous = lastSeen[stateKey];

        if (previous) {
          const { type, label } = classifyOutcomeChange(previous.outcome, currOutcome);
          if (type === 'gained' || type === 'lost' || type === 'rank_up' || type === 'rank_down') {
            const item: QuestionChangeItem = {
              id: `${runId}-${stateKey}`,
              questionKey: qKey,
              prompt: String(log.prompt || ''),
              topic: String(log.topic || 'General'),
              location: String(log.location || ''),
              engine,
              changeType: type,
              previousDate: previous.date,
              currentDate: runDate,
              prevMentioned: previous.outcome.mentioned,
              currMentioned: currOutcome.mentioned,
              prevPosition: previous.outcome.position,
              currPosition: currOutcome.position,
              summaryLabel: label,
            };
            changes.push(item);
            byQuestionEngine[stateKey] = item;

            if (type === 'gained') countsByEngine[engine].gained++;
            else if (type === 'lost') countsByEngine[engine].lost++;
            else if (type === 'rank_up') countsByEngine[engine].rankUp++;
            else if (type === 'rank_down') countsByEngine[engine].rankDown++;
          }
        }

        // Update lastSeen for future runs
        lastSeen[stateKey] = { date: runDate, outcome: currOutcome };
      }
    }

    result[runId] = {
      runId,
      changes,
      byQuestionEngine,
      countsByEngine,
    };
  }

  return result;
}
