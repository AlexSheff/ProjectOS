import React, {useEffect, useState} from 'react';
import {
  Download,
  FileDown,
  HardDrive,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {DriveBackupFile} from '../lib/googleWorkspace';
import {
  ResolvedFirebaseConfig,
  getStoredRuntimeConfig,
  resolveFirebaseConfig,
  saveRuntimeConfig,
} from '../lib/firebase';
import {UserWorkspaceSettings} from '../types/projectos';

interface SettingsViewProps {
  settings: UserWorkspaceSettings;
  hasWorkspaceToken: boolean;
  driveBackups: DriveBackupFile[];
  onSaveSettings: (patch: Partial<UserWorkspaceSettings>) => Promise<void>;
  onTriggerDriveBackup: () => void;
  onRefreshDriveBackups: () => Promise<void>;
  onRestoreDriveBackup: (file: DriveBackupFile) => void;
  onDeleteDriveBackup: (file: DriveBackupFile) => void;
  onExportPortfolioPdf: () => void;
  onExportTreasuryPdf: () => void;
  onLoadStarterTemplate: () => Promise<void>;
  onExportWorkspaceJson: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  hasWorkspaceToken,
  driveBackups,
  onSaveSettings,
  onTriggerDriveBackup,
  onRefreshDriveBackups,
  onRestoreDriveBackup,
  onDeleteDriveBackup,
  onExportPortfolioPdf,
  onExportTreasuryPdf,
  onLoadStarterTemplate,
  onExportWorkspaceJson,
}) => {
  const [workspaceName, setWorkspaceName] = useState(settings.workspaceName);
  const [roleTitle, setRoleTitle] = useState(settings.roleTitle);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setWorkspaceName(settings.workspaceName);
    setRoleTitle(settings.roleTitle);
    setTimezone(settings.timezone);
  }, [settings.workspaceName, settings.roleTitle, settings.timezone]);

  // Self-hosting JSON + .env setup wizard
  const currentCfg = getStoredRuntimeConfig() || resolveFirebaseConfig();
  const [configJsonText, setConfigJsonText] = useState(JSON.stringify(currentCfg, null, 2));
  const [configMessage, setConfigMessage] = useState('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        workspaceName: workspaceName.trim() || 'My Workspace',
        roleTitle: roleTitle.trim() || 'Workspace Owner',
        timezone,
      });
    } finally {
      setSaving(false);
    }
  };

  const envTemplateText = [
    `VITE_FIREBASE_API_KEY="${currentCfg.apiKey || ''}"`,
    `VITE_FIREBASE_AUTH_DOMAIN="${currentCfg.authDomain || ''}"`,
    `VITE_FIREBASE_PROJECT_ID="${currentCfg.projectId || ''}"`,
    `VITE_FIREBASE_STORAGE_BUCKET="${currentCfg.storageBucket || ''}"`,
    `VITE_FIREBASE_MESSAGING_SENDER_ID="${currentCfg.messagingSenderId || ''}"`,
    `VITE_FIREBASE_APP_ID="${currentCfg.appId || ''}"`,
    `VITE_FIREBASE_DATABASE_ID="${
      currentCfg.firestoreDatabaseId && currentCfg.firestoreDatabaseId !== '(default)'
        ? currentCfg.firestoreDatabaseId
        : ''
    }"`,
    `VITE_GOOGLE_OAUTH_CLIENT_ID=""`,
  ].join('\n');

  const handleApplyRuntimeConfig = () => {
    try {
      const parsed = JSON.parse(configJsonText) as ResolvedFirebaseConfig;
      if (!parsed.apiKey || !parsed.projectId || !parsed.appId) {
        setConfigMessage('JSON must include apiKey, projectId, and appId.');
        return;
      }
      saveRuntimeConfig(parsed);
      setConfigMessage('Saved custom Firebase config. Reload page to connect to your project.');
    } catch {
      setConfigMessage('Invalid JSON syntax.');
    }
  };

  const handleDownloadEnv = () => {
    const blob = new Blob([envTemplateText], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '.env.projectos';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-indigo-400">Configuration & Self-Hosting</p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Workspace Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Configure preferences, Google Drive auto-backups, PDF exports, and portable self-hosting setup.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Profile & Preferences */}
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Workspace Profile</h2>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Workspace Name</label>
            <input
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Role Title</label>
            <input
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Timezone</label>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="UTC">UTC</option>
              <option value="Asia/Manila">Asia/Manila (UTC+8)</option>
              <option value="Europe/Moscow">Europe/Moscow (UTC+3)</option>
              <option value="Europe/Berlin">Europe/Berlin (UTC+1)</option>
              <option value="America/Los_Angeles">America/Los_Angeles (UTC-8)</option>
            </select>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)]">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Auto-Backup to Google Drive
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Sync workspace JSON snapshot automatically when connected
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoBackupDrive}
              onChange={(e) => void onSaveSettings({autoBackupDrive: e.target.checked})}
              className="w-4 h-4 accent-indigo-500"
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Deadline Notifications
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Alert on tasks due within 72 hours
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.deadlineAlertsEnabled}
              onChange={(e) => void onSaveSettings({deadlineAlertsEnabled: e.target.checked})}
              className="w-4 h-4 accent-indigo-500"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </form>

        {/* Google Drive Backups & PDF Export */}
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Backups & PDF Reports
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportPortfolioPdf}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5"
              >
                <FileDown className="w-3.5 h-3.5" />
                Portfolio PDF
              </button>
              <button
                type="button"
                onClick={onExportTreasuryPdf}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5"
              >
                <FileDown className="w-3.5 h-3.5" />
                Treasury PDF
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              disabled={!hasWorkspaceToken}
              onClick={onTriggerDriveBackup}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45"
            >
              <HardDrive className="w-3.5 h-3.5" />
              Backup to Google Drive
            </button>
            <button
              type="button"
              disabled={!hasWorkspaceToken}
              onClick={() => void onRefreshDriveBackups()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] hover:bg-white/5 disabled:opacity-45"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              List Backups
            </button>
            <button
              type="button"
              onClick={onExportWorkspaceJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-primary)] hover:bg-white/5"
            >
              <Download className="w-3.5 h-3.5" />
              Download JSON
            </button>
          </div>

          {driveBackups.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-3">
              {hasWorkspaceToken
                ? 'Click "List Backups" or create your first backup snapshot on Google Drive.'
                : 'Connect Google Workspace to view and restore private backups from your Google Drive.'}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-hairline)] max-h-52 overflow-y-auto">
              {driveBackups.map((f) => (
                <li key={f.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {f.name}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]">
                      {f.modifiedTime.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRestoreDriveBackup(f)}
                      className="text-xs text-indigo-400 hover:underline"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDriveBackup(f)}
                      className="text-rose-400 hover:text-rose-300"
                      aria-label="Delete backup"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <div className="text-xs text-[var(--text-muted)]">
              Want sample projects & wallets to test?
            </div>
            <button
              type="button"
              onClick={() => void onLoadStarterTemplate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              Load Starter Template
            </button>
          </div>
        </div>
      </div>

      {/* Portable Self-Hosting JSON + .env Wizard */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Self-Hosting & Quick Setup (JSON + .env)
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Deploy your own clean ProjectOS instance from GitHub using your own Firebase project and optional Google Workspace keys.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadEnv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download .env Template
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1.5">
              Runtime Firebase JSON Override
            </label>
            <textarea
              value={configJsonText}
              onChange={(e) => setConfigJsonText(e.target.value)}
              rows={8}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 text-xs font-mono text-[var(--text-primary)] outline-none focus:border-indigo-400"
            />
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleApplyRuntimeConfig}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                <Upload className="w-3.5 h-3.5" />
                Apply Custom Config
              </button>
              <button
                type="button"
                onClick={() => {
                  saveRuntimeConfig(null);
                  setConfigMessage('Cleared runtime override. Reload page to restore default config.');
                }}
                className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Reset to Default
              </button>
              {configMessage && (
                <span className="text-xs text-indigo-400">{configMessage}</span>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1.5">
              Generated .env File Preview
            </label>
            <pre className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 text-xs font-mono text-[var(--text-muted)] overflow-x-auto whitespace-pre">
              {envTemplateText}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
};
