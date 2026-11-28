'use client';

import { useState } from 'react';
import {
  KeyRound,
  ShieldCheck,
  Check,
  Loader2,
  Trash2,
  FlaskConical,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import type { ClientLLMKeysStatus } from '@/lib/client-secrets';

interface Props {
  clientId: string;
  clientName: string;
  initialStatus: ClientLLMKeysStatus;
  isAdmin: boolean;
}

interface TestResult {
  activeEngines: string[];
  abortedEngines: { name: string; model: string; reason: string }[];
  alertMessage?: string | null;
}

export default function ClientLLMKeysManager({
  clientId,
  clientName,
  initialStatus,
  isAdmin,
}: Props) {
  const [status, setStatus] = useState<ClientLLMKeysStatus>(initialStatus);
  const [openaiKey, setOpenaiKey] = useState('');
  const [anthropicKey, setAnthropicKey] = useState('');
  const [geminiKey, setGeminiKey] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  if (!isAdmin) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openaiKey.trim() && !anthropicKey.trim() && !geminiKey.trim()) {
      setError('Enter at least one new API key to save.');
      return;
    }

    setIsSaving(true);
    setNotice('');
    setError('');
    setTestResult(null);

    try {
      const res = await fetch('/api/clients/llm-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          ...(openaiKey.trim() ? { openaiApiKey: openaiKey.trim() } : {}),
          ...(anthropicKey.trim() ? { anthropicApiKey: anthropicKey.trim() } : {}),
          ...(geminiKey.trim() ? { geminiApiKey: geminiKey.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to save API keys');
      }
      setStatus(data.status);
      setOpenaiKey('');
      setAnthropicKey('');
      setGeminiKey('');
      setNotice(`Encrypted API keys saved for ${clientName}.`);
      setTimeout(() => setNotice(''), 5000);
    } catch (err: any) {
      setError(err.message || 'Error saving API keys');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearKey = async (provider: 'openai' | 'anthropic' | 'gemini') => {
    if (!confirm(`Remove the saved ${provider.toUpperCase()} API key for ${clientName}?`)) return;
    setIsSaving(true);
    setNotice('');
    setError('');
    setTestResult(null);

    try {
      const res = await fetch('/api/clients/llm-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          clearOpenai: provider === 'openai',
          clearAnthropic: provider === 'anthropic',
          clearGemini: provider === 'gemini',
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to remove API key');
      }
      setStatus(data.status);
      setNotice(`Removed ${provider.toUpperCase()} key for ${clientName}.`);
      setTimeout(() => setNotice(''), 4000);
    } catch (err: any) {
      setError(err.message || 'Error removing key');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestKeys = async () => {
    setIsTesting(true);
    setError('');
    setNotice('');
    setTestResult(null);

    try {
      const res = await fetch('/api/clients/llm-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, action: 'test' }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to test API keys');
      }
      setTestResult({
        activeEngines: data.activeEngines || [],
        abortedEngines: data.abortedEngines || [],
        alertMessage: data.alertMessage,
      });
    } catch (err: any) {
      setError(err.message || 'Error testing API keys');
    } finally {
      setIsTesting(false);
    }
  };

  const renderBadge = (providerStatus: { configured: boolean; source: string; hint: string }) => {
    if (!providerStatus.configured) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
          Not Configured
        </span>
      );
    }
    if (providerStatus.source === 'client') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-mono">
          <CheckCircle2 className="h-3 w-3" /> Client Key: {providerStatus.hint}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full font-mono">
        <ShieldCheck className="h-3 w-3" /> Default Env: {providerStatus.hint}
      </span>
    );
  };

  const hasAnyKey = status.openai.configured || status.claude.configured || status.gemini.configured;

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
      <div className="p-4 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-slate-800 flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-[#6B4BC8] shrink-0" />
            Client LLM API Keys &amp; Billing Isolation ({clientName})
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Each client uses its own OpenAI, Anthropic (Claude), and Google Gemini API keys so API credits are billed directly to that client.
          </p>
        </div>

        <button
          type="button"
          onClick={handleTestKeys}
          disabled={isTesting || !hasAnyKey}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
        >
          {isTesting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Testing Keys...
            </>
          ) : (
            <>
              <FlaskConical className="h-3.5 w-3.5 text-[#6B4BC8]" />
              Test API Keys
            </>
          )}
        </button>
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        {/* Billing Isolation Banner */}
        {!status.usesEnvFallback ? (
          <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Strict Billing Isolation Active:</strong>{' '}
              <strong>{clientName}</strong> will <em>only</em> use the API keys saved below. Kids Dentist&apos;s API credits are never used for this client. Keys are encrypted (AES-256-GCM) and stored server-side.
            </div>
          </div>
        ) : (
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-indigo-950">
            <ShieldCheck className="h-4 w-4 text-[#6B4BC8] shrink-0 mt-0.5" />
            <div>
              <strong>Default Environment Keys Enabled for Kids Dentist:</strong>{' '}
              Kids Dentist uses the server environment keys by default, or you can save a custom override below. Other clients cannot access these keys.
            </div>
          </div>
        )}

        {notice && (
          <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs sm:text-sm font-medium">
            <Check className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-xs sm:text-sm font-medium">
            <span>{error}</span>
          </div>
        )}

        {testResult && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
            <div className="font-bold text-slate-800">API Key Verification Results ({clientName})</div>
            <div className="flex flex-wrap gap-2">
              {testResult.activeEngines.map(name => (
                <span
                  key={name}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-semibold"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {name}: Connected
                </span>
              ))}
              {testResult.abortedEngines.map(eng => (
                <span
                  key={eng.name}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-semibold"
                >
                  <XCircle className="h-3.5 w-3.5" /> {eng.name}: {eng.reason}
                </span>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* OpenAI */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">OpenAI (ChatGPT)</label>
                {status.openai.source === 'client' && (
                  <button
                    type="button"
                    onClick={() => handleClearKey('openai')}
                    className="text-[11px] text-rose-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                )}
              </div>
              <div>{renderBadge(status.openai)}</div>
              <input
                type="password"
                autoComplete="new-password"
                placeholder={status.openai.configured ? 'Enter new key to replace...' : 'sk-proj-...'}
                value={openaiKey}
                onChange={e => setOpenaiKey(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-lg px-3 py-2 font-mono text-slate-800 focus:outline-none focus:border-[#6B4BC8]"
              />
            </div>

            {/* Anthropic Claude */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">Anthropic (Claude)</label>
                {status.claude.source === 'client' && (
                  <button
                    type="button"
                    onClick={() => handleClearKey('anthropic')}
                    className="text-[11px] text-rose-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                )}
              </div>
              <div>{renderBadge(status.claude)}</div>
              <input
                type="password"
                autoComplete="new-password"
                placeholder={status.claude.configured ? 'Enter new key to replace...' : 'sk-ant-...'}
                value={anthropicKey}
                onChange={e => setAnthropicKey(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-lg px-3 py-2 font-mono text-slate-800 focus:outline-none focus:border-[#6B4BC8]"
              />
            </div>

            {/* Google Gemini */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">Google (Gemini)</label>
                {status.gemini.source === 'client' && (
                  <button
                    type="button"
                    onClick={() => handleClearKey('gemini')}
                    className="text-[11px] text-rose-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                )}
              </div>
              <div>{renderBadge(status.gemini)}</div>
              <input
                type="password"
                autoComplete="new-password"
                placeholder={status.gemini.configured ? 'Enter new key to replace...' : 'AIza...'}
                value={geminiKey}
                onChange={e => setGeminiKey(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-lg px-3 py-2 font-mono text-slate-800 focus:outline-none focus:border-[#6B4BC8]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-[11px] text-slate-400">
              {status.updatedAt
                ? `Last updated ${new Date(status.updatedAt).toLocaleDateString()} by ${status.updatedBy || 'Admin'}`
                : 'Keys are encrypted at rest and never exposed in browser network payloads.'}
            </span>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#6B4BC8] hover:bg-[#5a3da8] text-white rounded-lg text-xs sm:text-sm font-semibold shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Encrypting &amp; Saving...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  Save API Keys for {clientName}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
