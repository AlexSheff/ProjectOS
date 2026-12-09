import React, {useMemo, useState} from 'react';
import {ArrowDownLeft, ArrowUpRight, FileDown, Plus, Wallet as WalletIcon, X} from 'lucide-react';
import {
  SUPPORTED_CURRENCIES,
  aggregateTreasuryByCurrency,
  computeWalletShareInCurrency,
  formatMoney,
  normalizeCurrencyCode,
} from '../lib/financeMath';
import {getDateKeyInTimeZone, getMonthKeyInTimeZone} from '../lib/timeUtils';
import {Project, TransactionType, TreasuryTransaction, Wallet} from '../types/projectos';

interface FinanceViewProps {
  projects: Project[];
  wallets: Wallet[];
  transactions: TreasuryTransaction[];
  timezone?: string;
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
  timezone = 'UTC',
  onCreateWallet,
  onLogTransaction,
  onExportTreasuryPdf,
}) => {
  const [selectedWalletId, setSelectedWalletId] = useState<string>('');
  const [currencyFilter, setCurrencyFilter] = useState<string>('ALL');
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [txModalOpen, setTxModalOpen] = useState(false);

  const todayKey = useMemo(() => getDateKeyInTimeZone(Date.now(), timezone), [timezone]);
  const currentMonth = useMemo(() => getMonthKeyInTimeZone(Date.now(), timezone), [timezone]);

  // Wallet form
  const [wName, setWName] = useState('');
  const [wProjectId, setWProjectId] = useState('');
  const [wCurrency, setWCurrency] = useState('USD');
  const [wBalance, setWBalance] = useState('0');
  const [wBudget, setWBudget] = useState('500');
  const [wAccent, setWAccent] = useState('#8b9cff');

  // Transaction form
  const [txWalletId, setTxWalletId] = useState('');
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('Operations');
  const [txDate, setTxDate] = useState(todayKey);
  const [txNote, setTxNote] = useState('');
  const [busy, setBusy] = useState(false);

  const currencySummaries = useMemo(
    () => aggregateTreasuryByCurrency(wallets, transactions, currentMonth),
    [wallets, transactions, currentMonth]
  );

  const availableCurrencies = useMemo(
    () => currencySummaries.map((s) => s.currency),
    [currencySummaries]
  );

  const walletMap = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);

  const visibleWallets = useMemo(
    () =>
      currencyFilter === 'ALL'
        ? wallets
        : wallets.filter((w) => normalizeCurrencyCode(w.currency) === currencyFilter),
    [wallets, currencyFilter]
  );

  const filteredTx = useMemo(() => {
    return transactions.filter((t) => {
      if (selectedWalletId && t.walletId !== selectedWalletId) return false;
      if (currencyFilter !== 'ALL') {
        const w = walletMap.get(t.walletId);
        if (!w || normalizeCurrencyCode(w.currency) !== currencyFilter) return false;
      }
      return true;
    });
  }, [transactions, selectedWalletId, currencyFilter, walletMap]);

  const activeTxWallet = walletMap.get(txWalletId || selectedWalletId || wallets[0]?.id || '');
  const activeTxCurrency = normalizeCurrencyCode(activeTxWallet?.currency);

  const handleAddWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wName.trim()) return;
    setBusy(true);
    try {
      await onCreateWallet({
        name: wName.trim(),
        projectId: wProjectId || undefined,
        currency: normalizeCurrencyCode(wCurrency),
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

  const primarySummary = currencySummaries[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Portfolio Treasury</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Finance & Treasury
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Multi-currency project wallets, operating budgets, and ledger tracking without mixing currencies.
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
              setTxDate(todayKey);
              setTxModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Log Transaction
          </button>
        </div>
      </div>

      {/* Portfolio Treasury Summary (Strictly Per-Currency) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
          <div className="text-xs text-[var(--text-muted)]">
            {currencySummaries.length > 1 ? 'Balances by Currency' : 'Total Portfolio Balance'}
          </div>
          {currencySummaries.length === 0 ? (
            <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
              —
            </div>
          ) : currencySummaries.length === 1 && primarySummary ? (
            <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
              {formatMoney(primarySummary.totalBalance, primarySummary.currency)}
            </div>
          ) : (
            <div className="mt-2 space-y-1.5">
              {currencySummaries.map((s) => (
                <div key={s.currency} className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-mono text-[var(--text-muted)]">{s.currency}</span>
                  <span className="text-lg font-mono font-bold tabular-nums text-[var(--text-primary)]">
                    {formatMoney(s.totalBalance, s.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            Across {wallets.length} wallet{wallets.length === 1 ? '' : 's'}
            {currencySummaries.length > 1 ? ` · ${currencySummaries.length} currencies isolated` : ''}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
          <div className="text-xs text-[var(--text-muted)]">
            Operating Expenses ({currentMonth})
          </div>
          {currencySummaries.length === 0 ? (
            <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
              —
            </div>
          ) : currencySummaries.length === 1 && primarySummary ? (
            <>
              <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
                {formatMoney(primarySummary.monthlyExpenses, primarySummary.currency)}
              </div>
              <div className="mt-1 text-xs text-[var(--text-muted)]">
                Monthly allocation: {formatMoney(primarySummary.totalMonthlyBudget, primarySummary.currency)}
              </div>
            </>
          ) : (
            <div className="mt-2 space-y-1.5">
              {currencySummaries.map((s) => (
                <div key={s.currency} className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-mono text-[var(--text-muted)]">{s.currency}</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    <strong>{formatMoney(s.monthlyExpenses, s.currency)}</strong>
                    <span className="text-[var(--text-muted)]">
                      {' / '}
                      {formatMoney(s.totalMonthlyBudget, s.currency)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
          <div className="text-xs text-[var(--text-muted)]">Reserve Coverage</div>
          {currencySummaries.length <= 1 ? (
            <>
              <div className="mt-2 text-3xl font-mono font-bold tabular-nums text-emerald-400">
                {primarySummary?.runwayMonths !== null && primarySummary?.runwayMonths !== undefined
                  ? `${primarySummary.runwayMonths.toFixed(1)} mo`
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--text-muted)]">
                Runway at current monthly allocation
              </div>
            </>
          ) : (
            <div className="mt-2 space-y-1.5">
              {currencySummaries.map((s) => (
                <div key={s.currency} className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-mono text-[var(--text-muted)]">{s.currency}</span>
                  <span className="text-base font-mono font-bold tabular-nums text-emerald-400">
                    {s.runwayMonths !== null ? `${s.runwayMonths.toFixed(1)} mo` : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Individual Project Wallets */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Individual Wallets</h2>
          <div className="flex flex-wrap items-center gap-2">
            {availableCurrencies.length > 1 && (
              <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setCurrencyFilter('ALL');
                    setSelectedWalletId('');
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    currencyFilter === 'ALL'
                      ? 'bg-indigo-500 text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  All
                </button>
                {availableCurrencies.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setCurrencyFilter(code);
                      setSelectedWalletId('');
                    }}
                    className={`rounded-md px-2.5 py-1 font-mono font-medium ${
                      currencyFilter === code
                        ? 'bg-indigo-500 text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            )}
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
        </div>

        {visibleWallets.length === 0 ? (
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
            {visibleWallets.map((w) => {
              const code = normalizeCurrencyCode(w.currency);
              const sharePct = computeWalletShareInCurrency(w, currencySummaries);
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
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {w.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-mono bg-white/5 text-[var(--text-muted)] border border-[var(--border-hairline)]">
                        {code}
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{backgroundColor: w.accentColor || '#8b9cff'}}
                      />
                    </div>
                  </div>
                  <div className="mt-3 text-2xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
                    {formatMoney(w.balance, code)}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>Budget {formatMoney(w.monthlyBudget, code)}/mo</span>
                    <span className="font-mono tabular-nums">
                      {sharePct}% of {code}
                    </span>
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
            ? `Ledger · ${walletMap.get(selectedWalletId)?.name || 'Wallet'}`
            : currencyFilter !== 'ALL'
            ? `Ledger · ${currencyFilter}`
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
                filteredTx.map((tx) => {
                  const parentWallet = walletMap.get(tx.walletId);
                  const txCurrency = normalizeCurrencyCode(parentWallet?.currency);
                  return (
                    <tr key={tx.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono tabular-nums text-[var(--text-muted)]">
                        {tx.date}
                      </td>
                      <td className="py-3 px-4 font-medium text-[var(--text-primary)]">
                        {parentWallet?.name || '—'}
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
                          {tx.type === 'income' ? '+' : '-'}
                          {formatMoney(tx.amount, txCurrency)}
                        </span>
                      </td>
                    </tr>
                  );
                })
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
                  placeholder="e.g. Core Operations or Manila Reserve"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Currency</label>
                  <select
                    value={wCurrency}
                    onChange={(e) => setWCurrency(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    Initial Balance ({wCurrency})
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
                    Monthly Budget ({wCurrency})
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
                      {w.name} ({formatMoney(w.balance, w.currency)})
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
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    Amount ({activeTxCurrency})
                  </label>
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
