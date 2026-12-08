import React, {useEffect, useState} from 'react';
import {KeyRound, RefreshCw, Save, Server, ShieldCheck} from 'lucide-react';
import {AIProviderConfig, AIProviderId} from '../../types/contentFactory';
import {
  getFunctionsBaseUrl,
  rotateUserSecrets,
  saveServerAiSecret,
  setFunctionsBaseUrl,
} from '../../lib/contentBackendClient';

interface ContentSettingsTabProps {
  aiConfig: AIProviderConfig | null;
  onSaveAiConfig: (patch: Partial<AIProviderConfig>) => Promise<void>;
}

const DEFAULT_MODELS: Record<AIProviderId, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
  gemini: 'gemini-2.5-flash',
  openrouter: 'openai/gpt-4o-mini',
  custom: '',
};

export const ContentSettingsTab: React.FC<ContentSettingsTabProps> = ({
  aiConfig,
  onSaveAiConfig,
}) => {
  const [functionsUrl, setFunctionsUrl] = useState(() => getFunctionsBaseUrl());
  const [urlSavedMsg, setUrlSavedMsg] = useState('');

  const [enabled, setEnabled] = useState(aiConfig?.enabled ?? false);
  const [provider, setProvider] = useState<AIProviderId>(aiConfig?.provider ?? 'openai');
  const [model, setModel] = useState(aiConfig?.model ?? DEFAULT_MODELS.openai);
  const [customEndpoint, setCustomEndpoint] = useState(aiConfig?.customEndpoint ?? '');
  const [requireManualApproval, setRequireManualApproval] = useState(
    aiConfig?.requireManualApproval ?? true
  );
  const [allowAutoPublishGenerated, setAllowAutoPublishGenerated] = useState(
    aiConfig?.allowAutoPublishGenerated ?? false
  );
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingAi, setSavingAi] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState('');
  const [rotatingKeys, setRotatingKeys] = useState(false);
  const [rotateStatusMsg, setRotateStatusMsg] = useState('');

  useEffect(() => {
    if (!aiConfig) return;
    setEnabled(aiConfig.enabled);
    setProvider(aiConfig.provider);
    setModel(aiConfig.model || DEFAULT_MODELS[aiConfig.provider]);
    setCustomEndpoint(aiConfig.customEndpoint || '');
    setRequireManualApproval(aiConfig.requireManualApproval);
    setAllowAutoPublishGenerated(aiConfig.allowAutoPublishGenerated);
  }, [aiConfig]);

  const handleSaveFunctionsUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setFunctionsBaseUrl(functionsUrl);
    setUrlSavedMsg(
      functionsUrl.trim()
        ? 'Saved Firebase Cloud Functions endpoint.'
        : 'Cleared Cloud Functions endpoint.'
    );
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAi(true);
    setAiStatusMsg('');
    try {
      let hasApiKey = aiConfig?.hasApiKey ?? false;
      if (apiKeyInput.trim()) {
        await saveServerAiSecret({
          provider,
          model: model.trim() || DEFAULT_MODELS[provider],
          customEndpoint: customEndpoint.trim() || undefined,
          apiKey: apiKeyInput.trim(),
        });
        hasApiKey = true;
        setApiKeyInput('');
      }
      await onSaveAiConfig({
        enabled,
        provider,
        model: model.trim() || DEFAULT_MODELS[provider],
        customEndpoint: customEndpoint.trim(),
        hasApiKey,
        requireManualApproval,
        allowAutoPublishGenerated: requireManualApproval ? false : allowAutoPublishGenerated,
      });
      setAiStatusMsg('Saved AI provider preferences (API key kept strictly server-side).');
    } catch (err) {
      setAiStatusMsg(err instanceof Error ? err.message : 'Unable to save AI settings.');
    } finally {
      setSavingAi(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Firebase Cloud Functions Endpoint */}
      <form
        onSubmit={handleSaveFunctionsUrl}
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Firebase Cloud Functions Backend URL
          </h2>
        </div>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Server-side publishing, OAuth token exchange, Cloud Scheduler queue execution, and official analytics retrieval run inside your own Firebase Cloud Functions (<span className="font-mono">functions/</span>).
        </p>
        <div>
          <label className="block text-xs text-[var(--text-muted)] mb-1">
            Cloud Functions Base URL (or set <span className="font-mono">VITE_FUNCTIONS_BASE_URL</span>)
          </label>
          <input
            value={functionsUrl}
            onChange={(e) => setFunctionsUrl(e.target.value)}
            placeholder="https://us-central1-your-project-id.cloudfunctions.net/contentApi"
            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            <Save className="w-3.5 h-3.5" />
            Save Backend URL
          </button>
          {urlSavedMsg && <span className="text-xs text-indigo-400">{urlSavedMsg}</span>}
        </div>

        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
          <p className="text-xs text-[var(--text-muted)]">
            After rotating <span className="font-mono">ENCRYPTION_MASTER_KEY</span> with{' '}
            <span className="font-mono">ENCRYPTION_PREVIOUS_KEYS</span> configured, re-encrypt stored secrets under the active key:
          </p>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={rotatingKeys}
              onClick={async () => {
                setRotatingKeys(true);
                setRotateStatusMsg('');
                try {
                  const res = await rotateUserSecrets();
                  setRotateStatusMsg(
                    `Re-encrypted ${res.rotatedChannels} channel secret(s)${res.rotatedAi ? ' + AI key' : ''}.`
                  );
                } catch (err) {
                  setRotateStatusMsg(err instanceof Error ? err.message : 'Key rotation failed.');
                } finally {
                  setRotatingKeys(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-indigo-500/40 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rotatingKeys ? 'animate-spin' : ''}`} />
              {rotatingKeys ? 'Re-encrypting…' : 'Re-encrypt Stored Secrets'}
            </button>
            {rotateStatusMsg && <span className="text-xs text-indigo-400">{rotateStatusMsg}</span>}
          </div>
        </div>
      </form>

      {/* Optional AI Provider Configuration (Disabled by Default) */}
      <form
        onSubmit={handleSaveAiSettings}
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Optional AI Content Assistant
            </h2>
          </div>
          <span className="font-mono text-xs text-[var(--text-muted)]">
            {enabled ? 'enabled' : 'disabled by default'}
          </span>
        </div>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Disabled by default. No private project data is transmitted automatically. Only content you explicitly confirm in the disclosure modal is sent using your server-side key.
        </p>

        <label className="flex items-center justify-between py-2 border-y border-[var(--border-hairline)] text-xs cursor-pointer">
          <span className="font-medium text-[var(--text-primary)]">Enable Optional AI Draft Assist</span>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Provider</label>
            <select
              value={provider}
              onChange={(e) => {
                const nextProv = e.target.value as AIProviderId;
                setProvider(nextProv);
                if (!model || Object.values(DEFAULT_MODELS).includes(model)) {
                  setModel(DEFAULT_MODELS[nextProv]);
                }
              }}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Google Gemini</option>
              <option value="openrouter">OpenRouter</option>
              <option value="custom">Custom OpenAI-Compatible</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Model Identifier</label>
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Model name"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
            />
          </div>
        </div>

        {provider === 'custom' && (
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              Custom HTTPS Chat Completions Endpoint
            </label>
            <input
              value={customEndpoint}
              onChange={(e) => setCustomEndpoint(e.target.value)}
              placeholder="https://api.example.com/v1/chat/completions"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
            />
          </div>
        )}

        <div>
          <label className="block text-xs text-[var(--text-muted)] mb-1">
            Server-Side API Key ({aiConfig?.hasApiKey ? 'Stored server-side' : 'Not configured'})
          </label>
          <div className="relative">
            <KeyRound className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Enter key to encrypt & store via Cloud Function (never stored in browser)"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] pl-8 pr-3 py-2 text-xs font-mono text-[var(--text-primary)]"
            />
          </div>
        </div>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-[var(--text-primary)]">Require manual review & approval before publishing</span>
          <input
            type="checkbox"
            checked={requireManualApproval}
            onChange={(e) => {
              setRequireManualApproval(e.target.checked);
              if (e.target.checked) setAllowAutoPublishGenerated(false);
            }}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>

        {!requireManualApproval && (
          <label className="flex items-center justify-between text-xs cursor-pointer text-amber-300">
            <span>Explicitly allow automation rules to publish AI drafts</span>
            <input
              type="checkbox"
              checked={allowAutoPublishGenerated}
              onChange={(e) => setAllowAutoPublishGenerated(e.target.checked)}
              className="w-4 h-4 accent-amber-500"
            />
          </label>
        )}

        {aiStatusMsg && <p className="text-xs text-indigo-400">{aiStatusMsg}</p>}

        <button
          type="submit"
          disabled={savingAi}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {savingAi ? 'Saving…' : 'Save AI Settings'}
        </button>
      </form>
    </div>
  );
};
