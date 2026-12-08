import React, {useState} from 'react';
import {AlertTriangle, Check, Link2, Plus, ShieldAlert, Unlink, X} from 'lucide-react';
import {ContentPlatform, PublishingChannel} from '../../types/contentFactory';
import {Project} from '../../types/projectos';
import {ALL_PLATFORMS, getPlatformSpec} from '../../lib/contentAdapters';
import {
  connectTelegramBotChannel,
  requestChannelOAuthStart,
  revokeChannelSecret,
} from '../../lib/contentBackendClient';

interface ContentChannelsTabProps {
  projects: Project[];
  channels: PublishingChannel[];
  onCreateChannel: (payload: {
    projectId: string;
    platform: ContentPlatform;
    displayName: string;
    accountHandle: string;
    externalAccountId: string;
  }) => Promise<PublishingChannel>;
  onUpdateChannel: (channelId: string, patch: Partial<PublishingChannel>) => Promise<void>;
  onDeleteChannel: (channelId: string) => Promise<void>;
}

export const ContentChannelsTab: React.FC<ContentChannelsTabProps> = ({
  projects,
  channels,
  onCreateChannel,
  onUpdateChannel,
  onDeleteChannel,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [platform, setPlatform] = useState<ContentPlatform>('facebook_page');
  const [displayName, setDisplayName] = useState('');
  const [accountHandle, setAccountHandle] = useState('');
  const [externalAccountId, setExternalAccountId] = useState('');

  const [telegramModalChannel, setTelegramModalChannel] = useState<PublishingChannel | null>(null);
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState('');

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProj = projectId || projects[0]?.id;
    if (!targetProj || !displayName.trim()) return;
    await onCreateChannel({
      projectId: targetProj,
      platform,
      displayName: displayName.trim(),
      accountHandle: accountHandle.trim(),
      externalAccountId: externalAccountId.trim(),
    });
    setDisplayName('');
    setAccountHandle('');
    setExternalAccountId('');
    setAddOpen(false);
  };

  const handleConnectChannel = async (ch: PublishingChannel) => {
    setConnectError('');
    if (ch.platform === 'facebook_group') {
      setConnectError(
        'Facebook Groups have no official publishing API (Meta deprecated Groups API in April 2024). Use Manual Action mode.'
      );
      return;
    }
    if (ch.platform === 'telegram') {
      setTelegramModalChannel(ch);
      setChatId(ch.externalAccountId || '');
      setBotToken('');
      return;
    }

    setConnectBusy(true);
    try {
      const res = await requestChannelOAuthStart({
        projectId: ch.projectId,
        channelId: ch.id,
        platform: ch.platform,
        redirectOrigin: window.location.origin,
      });
      window.location.assign(res.authUrl);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Unable to initiate OAuth flow.');
    } finally {
      setConnectBusy(false);
    }
  };

  const handleSubmitTelegramToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!telegramModalChannel || !botToken.trim() || !chatId.trim()) return;
    setConnectBusy(true);
    setConnectError('');
    try {
      const res = await connectTelegramBotChannel({
        projectId: telegramModalChannel.projectId,
        channelId: telegramModalChannel.id,
        botToken: botToken.trim(),
        chatId: chatId.trim(),
        displayName: telegramModalChannel.displayName,
      });
      await onUpdateChannel(telegramModalChannel.id, {
        status: 'connected',
        externalAccountId: chatId.trim(),
        accountHandle: res.accountHandle || telegramModalChannel.accountHandle,
        lastVerifiedAt: new Date().toISOString(),
        lastError: '',
      });
      setBotToken('');
      setTelegramModalChannel(null);
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to verify Telegram Bot credentials.'
      );
    } finally {
      setConnectBusy(false);
    }
  };

  const handleDisconnect = async (ch: PublishingChannel) => {
    setConnectError('');
    try {
      if (ch.status === 'connected') {
        await revokeChannelSecret(ch.id);
      }
      await onUpdateChannel(ch.id, {
        status: ch.platform === 'facebook_group' ? 'manual_only' : 'disconnected',
        lastError: '',
      });
    } catch (err) {
      await onUpdateChannel(ch.id, {
        status: 'disconnected',
        lastError:
          err instanceof Error
            ? `Client disconnected; server secret revocation pending (${err.message})`
            : 'Disconnected locally',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Publishing Destinations & Least-Privilege OAuth
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Access tokens live strictly in server-side encrypted Secret Manager / Admin-only documents, never in browser storage or Firestore client docs.
          </p>
        </div>
        <button
          type="button"
          disabled={projects.length === 0}
          onClick={() => setAddOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Channel
        </button>
      </div>

      {connectError && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{connectError}</span>
        </div>
      )}

      {addOpen && (
        <form
          onSubmit={handleAddChannel}
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Register Destination Channel
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={projectId || projects[0]?.id || ''}
              onChange={(e) => setProjectId(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as ContentPlatform)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {ALL_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {getPlatformSpec(p).label}
                </option>
              ))}
            </select>
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Channel label (e.g. Official Page)"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <input
              value={accountHandle}
              onChange={(e) => setAccountHandle(e.target.value)}
              placeholder="@handle or channel username"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              value={externalAccountId}
              onChange={(e) => setExternalAccountId(e.target.value)}
              placeholder="Optional Platform Page / Channel / Board ID"
              className="flex-1 max-w-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-mono text-[var(--text-primary)]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                Save Channel
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Configured Channels List */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Configured Project Channels
        </h3>
        {channels.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No publishing channels added yet. Add a channel above to authorize or enable manual tracking.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {channels.map((ch) => {
              const spec = getPlatformSpec(ch.platform);
              const projName = projects.find((p) => p.id === ch.projectId)?.name || 'Unknown';
              return (
                <div
                  key={ch.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {ch.displayName}
                      </span>
                      <span className="text-xs font-mono text-[var(--text-muted)]">
                        {spec.label} · {ch.status}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono">
                      {projName}
                      {ch.accountHandle ? ` · ${ch.accountHandle}` : ''}
                      {ch.externalAccountId ? ` · ID ${ch.externalAccountId}` : ''}
                      {ch.oauthScopes.length > 0 ? ` · scopes: ${ch.oauthScopes.join(', ')}` : ''}
                    </div>
                    {ch.lastError && <div className="text-xs text-rose-400">{ch.lastError}</div>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] mr-1">
                      <input
                        type="checkbox"
                        checked={ch.enabled}
                        onChange={(e) =>
                          void onUpdateChannel(ch.id, {enabled: e.target.checked})
                        }
                        className="accent-indigo-500"
                      />
                      Enabled
                    </label>
                    {ch.platform === 'facebook_group' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-mono text-amber-400 px-2">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Manual Only
                      </span>
                    ) : ch.status === 'connected' ? (
                      <button
                        type="button"
                        onClick={() => void handleDisconnect(ch)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-rose-400 hover:bg-white/5 whitespace-nowrap"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        Revoke Token
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={connectBusy}
                        onClick={() => void handleConnectChannel(ch)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-400 hover:bg-indigo-500/25 whitespace-nowrap"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        {ch.platform === 'telegram' ? 'Configure Bot Token' : 'Connect OAuth'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDeleteChannel(ch.id)}
                      className="rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-rose-400"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Authoritative Official Platform Capability Matrix */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Official Adapter Capability Matrix
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Unsupported operations are explicitly blocked or routed to manual confirmation. Facebook Pages and Facebook Groups are strictly separated.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2 pr-4 font-semibold">Platform</th>
                <th className="py-2 px-2 font-semibold text-center">Text</th>
                <th className="py-2 px-2 font-semibold text-center">Image</th>
                <th className="py-2 px-2 font-semibold text-center">Video</th>
                <th className="py-2 px-2 font-semibold text-center">Carousel</th>
                <th className="py-2 px-2 font-semibold text-center">Native Sched.</th>
                <th className="py-2 px-2 font-semibold text-center">Comments</th>
                <th className="py-2 px-2 font-semibold text-center">Analytics</th>
                <th className="py-2 pl-4 font-semibold">Official Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {ALL_PLATFORMS.map((plat) => {
                const s = getPlatformSpec(plat);
                const caps = s.capabilities;
                const renderCap = (ok: boolean) =>
                  ok ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 mx-auto" />
                  ) : (
                    <X className="w-3.5 h-3.5 text-rose-400/70 mx-auto" />
                  );
                return (
                  <tr key={plat}>
                    <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)] whitespace-nowrap">
                      {s.label}
                    </td>
                    <td className="py-2.5 px-2">{renderCap(caps.text)}</td>
                    <td className="py-2.5 px-2">{renderCap(caps.image)}</td>
                    <td className="py-2.5 px-2">{renderCap(caps.video)}</td>
                    <td className="py-2.5 px-2">{renderCap(caps.carousel)}</td>
                    <td className="py-2.5 px-2">{renderCap(caps.scheduled)}</td>
                    <td className="py-2.5 px-2">{renderCap(caps.comments)}</td>
                    <td className="py-2.5 px-2">{renderCap(caps.analytics)}</td>
                    <td className="py-2.5 pl-4 text-[var(--text-muted)] min-w-[260px]">
                      {s.notes}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Telegram Bot Configuration Modal (submitted directly to server-only secret store) */}
      {telegramModalChannel && (
        <div className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-4">
          <form
            onSubmit={handleSubmitTelegramToken}
            className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Connect Telegram Channel Bot
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Bot token is transmitted once to your server-side Cloud Function and stored encrypted in server-only secrets (never readable by clients).
            </p>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">
                Channel Chat ID or @username
              </label>
              <input
                required
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                placeholder="@your_channel or -1001234567890"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">
                Telegram Bot Token (from @BotFather)
              </label>
              <input
                required
                type="password"
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder="123456789:ABC..."
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTelegramModalChannel(null)}
                className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={connectBusy}
                className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                {connectBusy ? 'Verifying…' : 'Verify & Store Server-Side'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
