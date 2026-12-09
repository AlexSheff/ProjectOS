import {TreasuryTransaction, Wallet} from '../types/projectos';

export interface CurrencyOption {
  code: string;
  label: string;
}

export const SUPPORTED_CURRENCIES: readonly CurrencyOption[] = [
  {code: 'USD', label: 'USD — US Dollar'},
  {code: 'EUR', label: 'EUR — Euro'},
  {code: 'GBP', label: 'GBP — British Pound'},
  {code: 'PHP', label: 'PHP — Philippine Peso'},
  {code: 'RUB', label: 'RUB — Russian Ruble'},
  {code: 'SGD', label: 'SGD — Singapore Dollar'},
  {code: 'AED', label: 'AED — UAE Dirham'},
  {code: 'JPY', label: 'JPY — Japanese Yen'},
  {code: 'CAD', label: 'CAD — Canadian Dollar'},
  {code: 'AUD', label: 'AUD — Australian Dollar'},
  {code: 'CHF', label: 'CHF — Swiss Franc'},
  {code: 'THB', label: 'THB — Thai Baht'},
  {code: 'IDR', label: 'IDR — Indonesian Rupiah'},
  {code: 'INR', label: 'INR — Indian Rupee'},
];

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'IDR', 'VND']);

export function normalizeCurrencyCode(raw?: string): string {
  const cleaned = (raw || 'USD').trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(cleaned)) {
    return cleaned;
  }
  return 'USD';
}

export function formatMoney(amount: number, currency = 'USD'): string {
  const code = normalizeCurrencyCode(currency);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const maxDigits = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: maxDigits,
    }).format(safeAmount);
  } catch {
    return `${safeAmount.toLocaleString('en-US', {maximumFractionDigits: maxDigits})} ${code}`;
  }
}

export interface CurrencyTreasurySummary {
  currency: string;
  walletCount: number;
  totalBalance: number;
  totalMonthlyBudget: number;
  monthlyExpenses: number;
  monthlyIncome: number;
  runwayMonths: number | null;
}

/**
 * Aggregates treasury balances, budgets, and monthly cashflow strictly per currency.
 * Never sums different currencies together into a mathematically invalid total.
 */
export function aggregateTreasuryByCurrency(
  wallets: Wallet[],
  transactions: TreasuryTransaction[],
  currentMonth = new Date().toISOString().slice(0, 7)
): CurrencyTreasurySummary[] {
  const map = new Map<string, CurrencyTreasurySummary>();
  const walletCurrencyMap = new Map<string, string>();

  const ensure = (currency: string): CurrencyTreasurySummary => {
    let entry = map.get(currency);
    if (!entry) {
      entry = {
        currency,
        walletCount: 0,
        totalBalance: 0,
        totalMonthlyBudget: 0,
        monthlyExpenses: 0,
        monthlyIncome: 0,
        runwayMonths: null,
      };
      map.set(currency, entry);
    }
    return entry;
  };

  for (const w of wallets) {
    const code = normalizeCurrencyCode(w.currency);
    walletCurrencyMap.set(w.id, code);
    const entry = ensure(code);
    entry.walletCount += 1;
    entry.totalBalance = Number((entry.totalBalance + (Number(w.balance) || 0)).toFixed(2));
    entry.totalMonthlyBudget = Number(
      (entry.totalMonthlyBudget + Math.max(0, Number(w.monthlyBudget) || 0)).toFixed(2)
    );
  }

  for (const tx of transactions) {
    if (!tx.date || !tx.date.startsWith(currentMonth)) continue;
    const code = walletCurrencyMap.get(tx.walletId);
    if (!code) continue;
    const entry = ensure(code);
    const amt = Math.max(0, Number(tx.amount) || 0);
    if (tx.type === 'expense') {
      entry.monthlyExpenses = Number((entry.monthlyExpenses + amt).toFixed(2));
    } else if (tx.type === 'income') {
      entry.monthlyIncome = Number((entry.monthlyIncome + amt).toFixed(2));
    }
  }

  const summaries = Array.from(map.values()).map((s) => ({
    ...s,
    runwayMonths:
      s.totalMonthlyBudget > 0 ? Number((s.totalBalance / s.totalMonthlyBudget).toFixed(1)) : null,
  }));

  summaries.sort((a, b) => {
    if (b.walletCount !== a.walletCount) return b.walletCount - a.walletCount;
    if (b.totalBalance !== a.totalBalance) return b.totalBalance - a.totalBalance;
    return a.currency.localeCompare(b.currency);
  });

  return summaries;
}

export function computeWalletShareInCurrency(
  wallet: Wallet,
  summaries: CurrencyTreasurySummary[]
): number {
  const code = normalizeCurrencyCode(wallet.currency);
  const summary = summaries.find((s) => s.currency === code);
  if (!summary || summary.totalBalance <= 0 || wallet.balance <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((wallet.balance / summary.totalBalance) * 100)));
}
