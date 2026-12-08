import React from 'react';
import {Check, Minus, ShieldCheck} from 'lucide-react';
import {ProjectInvite} from '../types/projectos';

interface AccessViewProps {
  invites: ProjectInvite[];
  onRevokeInvite: (inviteId: string) => Promise<void>;
}

const VISIBILITY_LEVELS = [
  {
    title: 'Private',
    sub: 'Owner & accepted project collaborators only',
  },
  {
    title: 'Link Only',
    sub: 'Scoped by single-recipient email invite token',
  },
  {
    title: 'Public',
    sub: 'Marked public in workspace portfolio exports',
  },
] as const;

const RBAC_ROWS: Array<{
  section: string;
  perms: [string, string, string, string, string];
}> = [
  {section: 'Project Overview & Notes', perms: ['Full', 'Edit', 'Edit', 'Read', 'Read']},
  {section: 'Project Name & Visibility', perms: ['Full', 'Read', 'Read', 'Read', 'Read']},
  {section: 'Tasks & Deadlines', perms: ['Full', 'Edit', 'Edit', 'Read', 'Read']},
  {section: 'Contacts & Treasury', perms: ['Owner', '—', '—', '—', '—']},
  {section: 'Email Invites & Members', perms: ['Full', '—', '—', '—', '—']},
];

export const AccessView: React.FC<AccessViewProps> = ({invites, onRevokeInvite}) => {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-indigo-400">Governance & Zero-Trust RBAC</p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Access & Visibility
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Role-based project permissions enforced by Firestore security rules and email-scoped invite tokens.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Enforced Visibility Levels
            </h2>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {VISIBILITY_LEVELS.map((lvl) => (
                <div
                  key={lvl.title}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5"
                >
                  <div className="text-xs font-semibold text-[var(--text-primary)]">{lvl.title}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                    {lvl.sub}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Firestore Security Rules Matrix
              </h3>
              <span className="text-[11px] text-[var(--text-muted)]">
                Enforced server-side via firestore.rules
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[520px]">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                    <th className="py-2 pr-3">Scope</th>
                    <th className="py-2 px-2 text-center">Owner</th>
                    <th className="py-2 px-2 text-center">Admin</th>
                    <th className="py-2 px-2 text-center">Editor</th>
                    <th className="py-2 px-2 text-center">Member</th>
                    <th className="py-2 px-2 text-center">Viewer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
                  {RBAC_ROWS.map((row) => (
                    <tr key={row.section}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                        {row.section}
                      </td>
                      {row.perms.map((perm, idx) => (
                        <td key={idx} className="py-2.5 px-2 text-center">
                          {perm === '—' ? (
                            <span className="inline-flex items-center justify-center text-[var(--text-muted)]/50">
                              <Minus className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                perm === 'Full' || perm === 'Owner'
                                  ? 'text-emerald-400'
                                  : perm === 'Edit'
                                  ? 'text-indigo-400'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              <Check className="w-3 h-3" />
                              {perm}
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Issued Email Invites
            </h2>
          </div>
          {invites.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">
              No email invite links issued yet. Open any project&apos;s Access & Email Links tab to share access.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-hairline)]">
              {invites.map((inv) => (
                <li key={inv.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {inv.targetEmail}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {inv.projectName} · {inv.role} · {inv.status}
                    </div>
                  </div>
                  {inv.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void onRevokeInvite(inv.id)}
                      className="text-xs text-rose-400 hover:underline shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
