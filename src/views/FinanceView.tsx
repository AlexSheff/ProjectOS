import React, {useMemo, useState} from 'react';
import {ArrowDownLeft, ArrowUpRight, FileDown, Plus, Wallet as WalletIcon, X} from 'lucide-react';
import {Project, TransactionType, TreasuryTransaction, Wallet} from '../types/projectos';

interface FinanceViewProps {
  projects: Project[];
  wallets: Wallet[];
  transactions: TreasuryTransaction[];
  onCreateWallet: (payload: {
    name: string;
    projectId?: string;
    currency: string;
    balance: number;
    monthlyBudget: number;
    accentColor: string;
  }) => Promise<void>;
  onLogTransaction: (payload: {
    walletId: string;
    type: TransactionType;
    amount: number;
    category: string;
    date: string;
    note: string;
  }) => Promise<void>;
  onExportTreasuryPdf: () => void;
}

export const FinanceView: React.FC<FinanceViewProps> = ({
  projects,
  wallets,
  transactions,
  onCreateWallet,
  onLogTransaction,
  onExportTreasuryPdf,
}) => {
  const [selectedWalletId, setSelectedWalletId] = useState<string>('');
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [txModalOpen, setTxModalOpen] = useState(false);

  // Wallet form
  const [wName, setWName] = useState('');
  const [wProjectId, setWProjectId] = useState('');
  const [wBalance, setWBalance] = useState('0');
  const [wBudget, setWBudget] = useState('500');
  const [wAccent, setWAccent] = useState('#8b9cff');

  // Transaction form
  const [txWalletId, setTxWalletId] = useState('');
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('Operations');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [txNote, setTxNote] = useState('');
  const [busy, setBusy] = useState(false);

  const totalBalance = useMemo(
    () => wallets.reduce((acc, w) => acc + w.balance, 0),
    [wallets]
  );

  const monthlyExpensesLogged = useMemo(() => {
    const currentMonth = new Date().toISOString().slice(0, 7);
    return transactions
      .filter((t) => t.type === 'expense' && t.date.startsWith(currentMonth))
      .reduce((acc, t) => acc + t.amount, 0);
  }, [transactions]);

  const totalMonthlyBudget = useMemo(
    () => wallets.reduce((acc, w) => acc + w.monthlyBudget, 0),
    [wallets]
  );

  const filteredTx = useMemo(
    () =>
      selectedWalletId
        ? transactions.filter((t) => t.walletId === selectedWalletId)
        : transactions,
    [transactions, selectedWalletId]
  );

  const walletNames = useMemo(() => new Map(wallets.map((w) => [w.id, w.name])), [wallets]);

  const handleAddWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wName.trim()) return;
    setBusy(true);
    try {
      await onCreateWallet({
        name: wName.trim(),
        projectId: wProjectId || undefined,
        currency: 'USD',
        balance: Number(wBalance) || 0,
        monthlyBudget: Math.max(0, Number(wBudget) || 0),
        accentColor: wAccent,
      });
      setWName('');
      setWBalance('0');
      setWalletModalOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetWallet = txWalletId || selectedWalletId || wallets[0]?.id;
    const amt = Number(txAmount);
    if (!targetWallet || !Number.isFinite(amt) || amt <= 0) return;
    setBusy(true);
    try {
      await onLogTransaction({
        walletId: targetWallet,
        type: txType,
        amount: amt,
        category: txCategory.trim() || 'General',
        date: txDate,
        note: txNote.trim(),
      });
      setTxAmount('');
      setTxNote('');
      setTxModalOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Portfolio Treasury</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Finance & Treasury
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Project wallets, operating budgets, and transaction ledger (workspace-managed figures without external bank feeds).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportTreasuryPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Wallet
          </button>
          <button
            type="button"
            disabled={wallets.length === 0}
            onClick={() => {
              setTxWalletId(selectedWalletId || wallets[0]?.id || '');
              setTxModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Log Transaction
          </button>
        </div>
      </div>

      {/* Portfolio Treasury Summary */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
          <div className="text-xs text-[var(--text-muted)]">Total Portfolio Balance</div>
          <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
            {wallets.length > 0 ? `$${totalBalance.toLocaleString('en-US')}` : '$—'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            Across {wallets.length} workspace wallet{wallets.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
          <div className="text-xs text-[var(--text-muted)]">Operating Expenses (This Month)</div>
          <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
            {transactions.length > 0 ? `$${monthlyExpensesLogged.toLocaleString('en-US')}` : '$—'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            Monthly target allocation: ${totalMonthlyBudget.toLocaleString('en-US')}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
          <div className="text-xs text-[var(--text-muted)]">Reserve Coverage</div>
          <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-emerald-400">
            {totalMonthlyBudget > 0 ? `${(totalBalance / totalMonthlyBudget).toFixed(1)} mo` : '—'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            Runway at current monthly allocation
          </div>
        </div>
      </section>

      {/* Individual Project Wallets */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Individual Wallets</h2>
          {selectedWalletId && (
            <button
              type="button"
              onClick={() => setSelectedWalletId('')}
              className="text-xs text-indigo-400 hover:underline"
            >
              Show all wallets
            </button>
          )}
        </div>

        {wallets.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-8 text-center space-y-3">
            <WalletIcon className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
            <p className="text-sm text-[var(--text-muted)]">
              No treasury wallets yet. Create wallets for your projects or a General Reserve.
            </p>
            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Wallet
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {wallets.map((w) => {
              const sharePct =
                totalBalance > 0 ? Math.max(0, Math.round((w.balance / totalBalance) * 100)) : 0;
              const isSelected = selectedWalletId === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedWalletId(isSelected ? '' : w.id)}
                  className={`text-left rounded-2xl border p-5 transition-colors ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/10'
                      : 'border-[var(--border-hairline)] bg-[var(--surface-panel)] hover:border-indigo-400/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">{w.name}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{backgroundColor: w.accentColor || '#8b9cff'}}
                    />
                  </div>
                  <div className="mt-3 text-2xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
                    ${w.balance.toLocaleString('en-US')}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>Budget ${w.monthlyBudget.toLocaleString('en-US')}/mo</span>
                    <span className="font-mono tabular-nums">{sharePct}% share</span>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full rounded-full bg-black/20 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, sharePct)}%`,
                        backgroundColor: w.accentColor || '#8b9cff',
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Ledger Table */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {selectedWalletId
            ? `Ledger · ${walletNames.get(selectedWalletId) || 'Wallet'}`
            : 'Recent Ledger Activity'}
        </h2>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[620px]">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--text-muted)]">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Wallet</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Note</th>
                <th className="py-3 px-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
              {filteredTx.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                    No income or expense entries logged yet.
                  </td>
                </tr>
              ) : (
                filteredTx.map((tx) => (
                  <tr key={tx.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono tabular-nums text-[var(--text-muted)]">
                      {tx.date}
                    </td>
                    <td className="py-3 px-4 font-medium text-[var(--text-primary)]">
                      {walletNames.get(tx.walletId) || '—'}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">{tx.category}</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">{tx.note || '—'}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                        tx.type === 'income'
                          ? 'text-emerald-400'
                          : tx.type === 'expense'
                          ? 'text-rose-400'
                          : 'text-indigo-400'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 justify-end">
                        {tx.type === 'income' ? (
                          <ArrowDownLeft className="w-3 h-3" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3" />
                        )}
                        {tx.type === 'income' ? '+' : '-'}${tx.amount.toLocaleString('en-US')}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* New Wallet Modal */}
      {walletModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Create Wallet</h2>
              <button
                type="button"
                onClick={() => setWalletModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddWallet} className="space-y-3.5">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Wallet Name</label>
                <input
                  required
                  maxLength={100}
                  value={wName}
                  onChange={(e) => setWName(e.target.value)}
                  placeholder="e.g. Core Operations or General Reserve"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">
                  Linked Project (Optional)
                </label>
                <select
                  value={wProjectId}
                  onChange={(e) => setWProjectId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="">General Reserve / Unlinked</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    Initial Balance (USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={wBalance}
                    onChange={(e) => setWBalance(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    Monthly Budget (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={wBudget}
                    onChange={(e) => setWBudget(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Color Tag</label>
                <input
                  type="color"
                  value={wAccent}
                  onChange={(e) => setWAccent(e.target.value)}
                  className="h-8 w-16 rounded border border-[var(--border-hairline)] bg-transparent cursor-pointer"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWalletModalOpen(false)}
                  className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs text-[var(--text-primary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !wName.trim()}
                  className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
                >
                  Save Wallet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log Transaction Modal */}
      {txModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Log Treasury Entry
              </h2>
              <button
                type="button"
                onClick={() => setTxModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddTx} className="space-y-3.5">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Wallet</label>
                <select
                  value={txWalletId}
                  onChange={(e) => setTxWalletId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} (${w.balance.toLocaleString('en-US')})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Type</label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as TransactionType)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="expense">Expense (-)</option>
                    <option value="income">Income (+)</option>
                    <option value="transfer">Allocation / Transfer (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Amount (USD)</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="250.00"
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Category</label>
                  <input
                    required
                    maxLength={60}
                    value={txCategory}
                    onChange={(e) => setTxCategory(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Date</label>
                  <input
                    required
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Note</label>
                <input
                  maxLength={300}
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder="Invoice, grant, hosting, or distribution note"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTxModalOpen(false)}
                  className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs text-[var(--text-primary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
                >
                  Record Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
