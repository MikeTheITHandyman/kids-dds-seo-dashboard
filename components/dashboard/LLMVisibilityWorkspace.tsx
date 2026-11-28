'use client';

import { useState, useMemo } from 'react';
import {
  Sparkles,
  Bot,
  Calendar,
  RefreshCw,
  Loader2,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  CheckCircle2,
  ListChecks,
  FileText,
  Lightbulb,
  Filter,
  Eye,
  AlertCircle,
} from 'lucide-react';
import LLMDetailViewer, { CronRunLog } from './LLMDetailViewer';
import type { RunAISummary, EngineSummaryBlock } from '@/lib/ai-harness/summarizer';
import type { RunDeltaSummary, EngineKey, QuestionChangeItem } from '@/lib/ai-harness/changes';

export interface EnrichedCronRunLog extends CronRunLog {
  aiSummary?: RunAISummary | null;
}

interface Props {
  runs: EnrichedCronRunLog[];
  deltasByRunId: Record<string, RunDeltaSummary>;
  clientId: string;
  clientName: string;
  canRunInteractiveAI: boolean;
}

const ENGINE_META: {
  key: EngineKey;
  label: string;
  sublabel: string;
  accentBg: string;
  accentBorder: string;
  accentText: string;
  badgeBg: string;
  dotColor: string;
}[] = [
  {
    key: 'chatgpt',
    label: 'ChatGPT',
    sublabel: 'OpenAI',
    accentBg: 'bg-emerald-50/60',
    accentBorder: 'border-emerald-200',
    accentText: 'text-emerald-700',
    badgeBg: 'bg-emerald-100 text-emerald-800',
    dotColor: 'bg-emerald-500',
  },
  {
    key: 'claude',
    label: 'Claude',
    sublabel: 'Anthropic',
    accentBg: 'bg-amber-50/60',
    accentBorder: 'border-amber-200',
    accentText: 'text-amber-700',
    badgeBg: 'bg-amber-100 text-amber-800',
    dotColor: 'bg-amber-500',
  },
  {
    key: 'gemini',
    label: 'Gemini',
    sublabel: 'Google',
    accentBg: 'bg-blue-50/60',
    accentBorder: 'border-blue-200',
    accentText: 'text-blue-700',
    badgeBg: 'bg-blue-100 text-blue-800',
    dotColor: 'bg-blue-500',
  },
];

export default function LLMVisibilityWorkspace({
  runs: initialRuns,
  deltasByRunId,
  clientId,
  clientName,
  canRunInteractiveAI,
}: Props) {
  const [runs, setRuns] = useState<EnrichedCronRunLog[]>(initialRuns);
  const [activeTab, setActiveTab] = useState<'summary' | 'detail'>('summary');
  const [selectedRunId, setSelectedRunId] = useState<string>(initialRuns[0]?.id || '');
  const [detailSearchSeed, setDetailSearchSeed] = useState<string>('');
  const [detailLlmSeed, setDetailLlmSeed] = useState<'all' | EngineKey>('all');

  // Change feed filters
  const [changeLlmFilter, setChangeLlmFilter] = useState<'all' | EngineKey>('all');
  const [changeTypeFilter, setChangeTypeFilter] = useState<
    'all' | 'gained' | 'lost' | 'rank_up' | 'rank_down'
  >('all');

  // On-demand AI summary generation state
  const [isGenerating, setIsGenerating] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  const currentRun = useMemo(
    () => runs.find(r => r.id === selectedRunId) || runs[0] || null,
    [runs, selectedRunId]
  );

  const currentDelta: RunDeltaSummary | null = currentRun
    ? deltasByRunId[currentRun.id] || null
    : null;

  const filteredChanges = useMemo(() => {
    const list = currentDelta?.changes || [];
    return list.filter(c => {
      if (changeLlmFilter !== 'all' && c.engine !== changeLlmFilter) return false;
      if (changeTypeFilter !== 'all' && c.changeType !== changeTypeFilter) return false;
      return true;
    });
  }, [currentDelta, changeLlmFilter, changeTypeFilter]);

  const handleGenerateSummary = async () => {
    if (!currentRun || isGenerating || !canRunInteractiveAI) return;
    setIsGenerating(true);
    setSummaryError('');

    try {
      const res = await fetch('/api/llm/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: currentRun.id,
          clientId,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to generate AI summary');
      }

      setRuns(prev =>
        prev.map(r => (r.id === currentRun.id ? { ...r, aiSummary: data.aiSummary } : r))
      );
    } catch (e: any) {
      setSummaryError(e.message || 'Error generating AI summary');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleInspectQuestion = (change: QuestionChangeItem) => {
    setDetailSearchSeed(change.prompt.slice(0, 48));
    setDetailLlmSeed(change.engine);
    setActiveTab('detail');
  };

  const renderChangeBadge = (change: QuestionChangeItem) => {
    if (change.changeType === 'gained') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
          <TrendingUp className="h-3 w-3" /> Gained
        </span>
      );
    }
    if (change.changeType === 'lost') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
          <TrendingDown className="h-3 w-3" /> Lost
        </span>
      );
    }
    if (change.changeType === 'rank_up') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800">
          <ArrowUpRight className="h-3 w-3" /> Rank Up
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
        <ArrowDownRight className="h-3 w-3" /> Rank Down
      </span>
    );
  };

  if (!runs || runs.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center shadow-xs">
        <Sparkles className="h-8 w-8 text-slate-300 mx-auto mb-3" />
        <h3 className="text-base font-semibold text-slate-700">No LLM Audit Runs Recorded Yet</h3>
        <p className="text-sm text-slate-500 mt-1">
          Configure API keys for {clientName} in <strong>Settings &amp; Clients</strong> and run your first batch to see AI summaries, recommended actions, and ranking changes.
        </p>
      </div>
    );
  }

  const aiSummary = currentRun?.aiSummary || null;
  const totalChangesCount = currentDelta?.changes.length || 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Workspace Bar: Tabs + Run Selector */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Tabs */}
        <div className="flex items-center bg-slate-100 p-1 rounded-lg w-full lg:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`flex-1 lg:flex-initial inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              activeTab === 'summary'
                ? 'bg-white text-[#6B4BC8] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>AI Summary &amp; Changes</span>
            {totalChangesCount > 0 && (
              <span className="text-[10px] font-bold bg-purple-100 text-[#6B4BC8] px-1.5 py-0.5 rounded-full">
                {totalChangesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setDetailSearchSeed('');
              setDetailLlmSeed('all');
              setActiveTab('detail');
            }}
            className={`flex-1 lg:flex-initial inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              activeTab === 'detail'
                ? 'bg-white text-[#6B4BC8] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>Daily Q&amp;A Detail</span>
            <span className="text-[10px] font-semibold bg-slate-200/80 text-slate-600 px-1.5 py-0.5 rounded-full">
              {currentRun?.logs?.length || 0} Qs
            </span>
          </button>
        </div>

        {/* Run Picker + Generate/Regenerate Summary */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
            <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedRunId}
              onChange={e => {
                setSelectedRunId(e.target.value);
                setSummaryError('');
              }}
              className="text-xs font-semibold text-slate-700 bg-transparent focus:outline-none cursor-pointer"
            >
              {runs.map((r, i) => (
                <option key={r.id} value={r.id}>
                  Run: {r.date} {i === 0 ? '(Latest)' : ''} — {r.logs?.length || 0} Qs
                </option>
              ))}
            </select>
          </div>

          {activeTab === 'summary' && canRunInteractiveAI && (
            <button
              type="button"
              onClick={handleGenerateSummary}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#6B4BC8] hover:bg-[#5a3da8] text-white transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Summarizing...
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  {aiSummary ? 'Regenerate AI Summary' : 'Generate AI Summary'}
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: AI SUMMARY & ACTIONABLE RECOMMENDATIONS + CHANGE TRACKER */}
      {activeTab === 'summary' && currentRun && (
        <div className="space-y-4 sm:space-y-6">
          {summaryError && (
            <div className="flex items-center gap-2 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs sm:text-sm font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{summaryError}</span>
            </div>
          )}

          {/* 3 Per-LLM AI Summary & Recommended Actions Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
            {ENGINE_META.map(meta => {
              const block: EngineSummaryBlock | undefined = aiSummary?.[meta.key];
              const deltaCounts = currentDelta?.countsByEngine[meta.key] || {
                gained: 0,
                lost: 0,
                rankUp: 0,
                rankDown: 0,
              };

              // Fallback mention stats directly from logs if summary hasn't been generated yet
              const logs = currentRun.logs || [];
              let fallbackMentioned = 0;
              let fallbackTotal = 0;
              for (const l of logs) {
                const resp =
                  meta.key === 'chatgpt'
                    ? l.chatgptResponse
                    : meta.key === 'claude'
                    ? l.claudeResponse
                    : l.geminiResponse;
                const ment =
                  meta.key === 'chatgpt'
                    ? l.chatgptMentioned
                    : meta.key === 'claude'
                    ? l.claudeMentioned
                    : l.geminiMentioned;
                if (resp && resp.trim()) {
                  fallbackTotal++;
                  if (ment) fallbackMentioned++;
                }
              }

              const mentionedCount = block ? block.mentionedCount : fallbackMentioned;
              const totalTested = block ? block.totalTested : fallbackTotal;
              const pct = totalTested > 0 ? Math.round((mentionedCount / totalTested) * 100) : 0;

              return (
                <div
                  key={meta.key}
                  className="bg-white rounded-xl border border-slate-200 shadow-xs flex flex-col overflow-hidden"
                >
                  {/* Card Header */}
                  <div className={`p-4 border-b ${meta.accentBorder} ${meta.accentBg}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Bot className={`h-4 w-4 ${meta.accentText}`} />
                        <div>
                          <h3 className="text-sm font-bold text-slate-800">
                            {meta.label}{' '}
                            <span className="font-normal text-slate-500 text-xs">
                              ({meta.sublabel})
                            </span>
                          </h3>
                        </div>
                      </div>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${meta.badgeBg}`}>
                        {mentionedCount}/{totalTested} ({pct}%)
                      </span>
                    </div>

                    {/* Delta Chips vs Previous Run */}
                    {(deltaCounts.gained > 0 ||
                      deltaCounts.lost > 0 ||
                      deltaCounts.rankUp > 0 ||
                      deltaCounts.rankDown > 0) && (
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {deltaCounts.gained > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            +{deltaCounts.gained} Gained
                          </span>
                        )}
                        {deltaCounts.lost > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                            -{deltaCounts.lost} Lost
                          </span>
                        )}
                        {deltaCounts.rankUp > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                            ↑{deltaCounts.rankUp} Rank Up
                          </span>
                        )}
                        {deltaCounts.rankDown > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            ↓{deltaCounts.rankDown} Rank Down
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Body */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                    {block ? (
                      <>
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            Findings Summary
                          </div>
                          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                            {block.summary}
                          </p>
                        </div>

                        <div className="space-y-2 pt-3 border-t border-slate-100">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6B4BC8]">
                            <Lightbulb className="h-3.5 w-3.5" />
                            Recommended Actions
                          </div>
                          {block.recommendedActions.length > 0 ? (
                            <ul className="space-y-2">
                              {block.recommendedActions.map((action, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed"
                                >
                                  <span className="w-4 h-4 rounded-full bg-purple-100 text-[#6B4BC8] font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                                    {idx + 1}
                                  </span>
                                  <span>{action}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-xs text-slate-500">
                              No missed responses requiring immediate action in this run.
                            </p>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="py-6 text-center space-y-2">
                        <p className="text-xs text-slate-500">
                          No AI summary has been generated for this historical run ({currentRun.date}) yet.
                        </p>
                        {canRunInteractiveAI && (
                          <button
                            type="button"
                            onClick={handleGenerateSummary}
                            disabled={isGenerating}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-50 hover:bg-purple-100 text-[#6B4BC8] border border-purple-200 cursor-pointer"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Generate Summary &amp; Actions
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {aiSummary && (
            <div className="text-[11px] text-slate-400 text-right -mt-2">
              Summary generated via {aiSummary.generatedByEngine} on{' '}
              {new Date(aiSummary.generatedAt).toLocaleString()}
            </div>
          )}

          {/* Dedicated Question-Level Mention & Rank Change Feed */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-800 flex items-center gap-2">
                  <ListChecks className="h-5 w-5 text-[#6B4BC8]" />
                  Mention &amp; Rank Order Changes ({currentRun.date})
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  Tracks every repeated question where an LLM changed between Not Mentioned ↔ Mentioned or shifted {clientName}&apos;s list position compared to the last time that exact question was asked.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="flex items-center gap-1.5">
                  <Filter className="h-3.5 w-3.5 text-slate-400" />
                  <select
                    value={changeLlmFilter}
                    onChange={e => setChangeLlmFilter(e.target.value as any)}
                    className="text-xs bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5 text-slate-700 cursor-pointer"
                  >
                    <option value="all">All LLMs</option>
                    <option value="chatgpt">ChatGPT</option>
                    <option value="claude">Claude</option>
                    <option value="gemini">Gemini</option>
                  </select>
                </div>

                <select
                  value={changeTypeFilter}
                  onChange={e => setChangeTypeFilter(e.target.value as any)}
                  className="text-xs bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5 text-slate-700 cursor-pointer"
                >
                  <option value="all">All Changes</option>
                  <option value="gained">Gained Mention</option>
                  <option value="lost">Lost Mention</option>
                  <option value="rank_up">Rank Up</option>
                  <option value="rank_down">Rank Down</option>
                </select>
              </div>
            </div>

            {filteredChanges.length === 0 ? (
              <div className="p-8 text-center text-xs sm:text-sm text-slate-500 space-y-1">
                <CheckCircle2 className="h-6 w-6 text-slate-300 mx-auto mb-1" />
                <p className="font-medium text-slate-700">
                  No mention or rank order changes detected for this run
                </p>
                <p className="text-xs text-slate-400">
                  Changes appear automatically whenever a question is asked again in a later run and an LLM adds, drops, or re-orders {clientName}.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="text-[11px] uppercase text-slate-500 bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Change</th>
                      <th className="px-4 py-3 font-semibold">LLM</th>
                      <th className="px-4 py-3 font-semibold">Question &amp; Region</th>
                      <th className="px-4 py-3 font-semibold">Previous → Current</th>
                      <th className="px-4 py-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredChanges.map(change => {
                      const engLabel =
                        change.engine === 'chatgpt'
                          ? 'ChatGPT'
                          : change.engine === 'claude'
                          ? 'Claude'
                          : 'Gemini';
                      const engClass =
                        change.engine === 'chatgpt'
                          ? 'bg-emerald-100 text-emerald-800'
                          : change.engine === 'claude'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-blue-100 text-blue-800';

                      return (
                        <tr key={change.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 whitespace-nowrap">
                            {renderChangeBadge(change)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${engClass}`}
                            >
                              {engLabel}
                            </span>
                          </td>
                          <td className="px-4 py-3 max-w-md">
                            <div className="flex items-center gap-1.5 mb-0.5">
                              {change.location && (
                                <span className="text-[10px] font-bold uppercase text-[#6B4BC8]">
                                  {change.location}
                                </span>
                              )}
                              <span className="text-[10px] text-slate-400">• {change.topic}</span>
                            </div>
                            <p className="text-xs text-slate-800 line-clamp-2">{change.prompt}</p>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="text-xs font-semibold text-slate-800">
                              {change.summaryLabel}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              vs. prior run on {change.previousDate}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleInspectQuestion(change)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-[#6B4BC8] hover:bg-purple-50 border border-purple-200 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: FULL DAILY Q&A DETAIL WITH INLINE DELTA BADGES */}
      {activeTab === 'detail' && (
        <LLMDetailViewer
          key={`${selectedRunId}-${detailLlmSeed}-${detailSearchSeed}`}
          runs={runs}
          clientId={clientId}
          clientName={clientName}
          canRunFollowUp={canRunInteractiveAI}
          controlledRunId={selectedRunId}
          onRunChange={setSelectedRunId}
          initialSearchTerm={detailSearchSeed}
          initialLlm={detailLlmSeed}
          deltasByRunId={deltasByRunId}
        />
      )}
    </div>
  );
}
