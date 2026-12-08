import React from 'react';
import {Calendar, FileSpreadsheet, HardDrive, Mail, ShieldCheck} from 'lucide-react';
import {GoogleSignInButton} from '../components/GoogleSignInButton';
import {ViewId} from '../types/projectos';

interface IntegrationsViewProps {
  isAuthenticated: boolean;
  hasWorkspaceToken: boolean;
  lastDriveBackupAt?: string;
  spreadsheetId: string;
  onConnectGoogle: () => void;
  onNavigate: (view: ViewId) => void;
  onTriggerDriveBackup: () => void;
}

export const IntegrationsView: React.FC<IntegrationsViewProps> = ({
  isAuthenticated,
  hasWorkspaceToken,
  lastDriveBackupAt,
  spreadsheetId,
  onConnectGoogle,
  onNavigate,
  onTriggerDriveBackup,
}) => {
  const services = [
    {
      name: 'Google Calendar',
      desc: 'Two-way task deadline synchronization and upcoming schedule inspection.',
      icon: <Calendar className="w-5 h-5 text-indigo-400" />,
      connected: hasWorkspaceToken,
      actionLabel: 'Open Tasks & Calendar',
      onAction: () => onNavigate('tasks'),
    },
    {
      name: 'Google Sheets',
      desc: spreadsheetId
        ? `Linked spreadsheet ID: ${spreadsheetId}`
        : 'Export or sync project tasks and portfolios directly to Google Sheets.',
      icon: <FileSpreadsheet className="w-5 h-5 text-emerald-400" />,
      connected: hasWorkspaceToken,
      actionLabel: 'Manage Sheets Sync',
      onAction: () => onNavigate('tasks'),
    },
    {
      name: 'Google Drive Auto-Backup',
      desc: lastDriveBackupAt
        ? `Private app-created JSON backups · Last backup ${lastDriveBackupAt}`
        : 'Store encrypted/private workspace snapshots in your own Google Drive (drive.file scope only).',
      icon: <HardDrive className="w-5 h-5 text-sky-400" />,
      connected: hasWorkspaceToken,
      actionLabel: 'Run Drive Backup',
      onAction: onTriggerDriveBackup,
    },
    {
      name: 'Gmail Project Invites',
      desc: 'Optionally send role-scoped access links directly via Gmail after explicit confirmation.',
      icon: <Mail className="w-5 h-5 text-amber-400" />,
      connected: hasWorkspaceToken,
      actionLabel: 'Open Projects',
      onAction: () => onNavigate('projects'),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Connectivity & Privacy</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Integrations
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Connect only the Google services you choose. Tokens remain strictly in browser memory.
          </p>
        </div>

        {(!isAuthenticated || !hasWorkspaceToken) && (
          <GoogleSignInButton onClick={onConnectGoogle} label="Authorize Google Workspace" />
        )}
      </div>

      <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4 flex items-start gap-3 text-xs text-[var(--text-primary)]">
        <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
        <div>
          <strong>User-Controlled Permissions:</strong> ProjectOS never stores Google OAuth access tokens in browser storage or external databases, and always asks for explicit confirmation before modifying external Calendar events, Sheets, Drive files, or sending email.
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {services.map((svc) => (
          <div
            key={svc.name}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-lg bg-[var(--surface-elevated)] grid place-items-center">
                  {svc.icon}
                </div>
                <span
                  className={`text-xs font-medium ${
                    svc.connected ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {svc.connected ? 'Session Ready' : 'Not Connected'}
                </span>
              </div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{svc.name}</h2>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">{svc.desc}</p>
            </div>

            <div className="pt-2 border-t border-[var(--border-hairline)] flex justify-end">
              <button
                type="button"
                onClick={svc.connected ? svc.onAction : onConnectGoogle}
                className="text-xs font-semibold text-indigo-400 hover:text-indigo-300"
              >
                {svc.connected ? `${svc.actionLabel} →` : 'Connect Google →'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
