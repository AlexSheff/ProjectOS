import React from 'react';
import {Activity} from 'lucide-react';
import {ActivityEvent} from '../types/projectos';

interface ActivityViewProps {
  activities: ActivityEvent[];
}

export const ActivityView: React.FC<ActivityViewProps> = ({activities}) => {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-indigo-400">Audit Trail</p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Workspace Activity
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Real-time log of project edits, task updates, shares, treasury changes, and Google Drive backups.
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
        {activities.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Activity className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
            <p className="text-sm text-[var(--text-muted)]">No workspace events recorded yet.</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-hairline)]">
            {activities.map((a) => (
              <li key={a.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {a.title}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] truncate">{a.detail}</div>
                </div>
                <span className="font-mono text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0">
                  {a.type}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
