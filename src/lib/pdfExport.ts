import {jsPDF} from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  aggregateTreasuryByCurrency,
  normalizeCurrencyCode,
} from './financeMath';
import {
  formatTimestampInTimeZone,
  getDateKeyInTimeZone,
  getMonthKeyInTimeZone,
} from './timeUtils';
import {
  NetworkContact,
  Project,
  TaskItem,
  TreasuryTransaction,
  Wallet,
} from '../types/projectos';

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'IDR', 'VND']);

/**
 * Formats monetary amounts with explicit ISO-4217 currency codes for jsPDF
 * standard WinAnsi/Helvetica fonts, preventing corrupted currency glyphs
 * for PHP, RUB, THB, VND, KRW, INR, etc.
 */
export function formatPdfMoney(amount: number, currency = 'USD'): string {
  const code = normalizeCurrencyCode(currency);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const decimals = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safeAmount);
  return `${code} ${formatted}`;
}

export function exportPortfolioPdf(
  workspaceName: string,
  projects: Project[],
  tasks: TaskItem[],
  wallets: Wallet[],
  timeZone = 'UTC'
): void {
  const doc = new jsPDF({unit: 'pt', format: 'a4'});
  const nowLabel = formatTimestampInTimeZone(Date.now(), timeZone);
  const dateKey = getDateKeyInTimeZone(Date.now(), timeZone);
  const monthKey = getMonthKeyInTimeZone(Date.now(), timeZone);

  doc.setFontSize(18);
  doc.text('ProjectOS - Portfolio Report', 40, 48);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`${workspaceName} | Generated ${nowLabel}`, 40, 66);

  const openTasks = tasks.filter((t) => t.status !== 'done').length;
  const currencySummaries = aggregateTreasuryByCurrency(wallets, [], monthKey);

  const summaryBody: string[][] = [
    ['Total Projects', String(projects.length)],
    ['Open Tasks', String(openTasks)],
    ['Completed Tasks', String(tasks.length - openTasks)],
  ];

  if (currencySummaries.length === 0) {
    summaryBody.push(['Portfolio Treasury Balance', formatPdfMoney(0, 'USD')]);
  } else {
    currencySummaries.forEach((s) => {
      summaryBody.push([
        `Treasury (${s.currency}, ${s.walletCount} wallet${s.walletCount === 1 ? '' : 's'})`,
        `${formatPdfMoney(s.totalBalance, s.currency)} | Budget ${formatPdfMoney(s.totalMonthlyBudget, s.currency)}/mo`,
      ]);
    });
  }

  autoTable(doc, {
    startY: 84,
    head: [['Metric', 'Value']],
    body: summaryBody,
    theme: 'grid',
    headStyles: {fillColor: [30, 41, 59]},
  });

  const afterSummaryY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 24;
  doc.setFontSize(13);
  doc.setTextColor(20);
  doc.text('Projects', 40, afterSummaryY);

  autoTable(doc, {
    startY: afterSummaryY + 10,
    head: [['Name', 'Category', 'Status', 'Visibility', 'Next Step']],
    body: projects.map((p) => [p.name, p.type || 'Project', p.status, p.visibility, p.nextStep || '-']),
    theme: 'striped',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  const afterProjectsY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 24;
  doc.setFontSize(13);
  doc.text('Tasks & Deadlines', 40, afterProjectsY);

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  autoTable(doc, {
    startY: afterProjectsY + 10,
    head: [['Task', 'Project', 'Priority', 'Status', 'Due Date']],
    body: tasks.map((t) => [
      t.title,
      projectNames.get(t.projectId) || '-',
      t.priority.toUpperCase(),
      t.status,
      t.dueDate || '-',
    ]),
    theme: 'striped',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  doc.save(`ProjectOS-Portfolio-${dateKey}.pdf`);
}

export function exportProjectDossierPdf(
  project: Project,
  tasks: TaskItem[],
  contacts: NetworkContact[],
  wallet?: Wallet,
  timeZone = 'UTC'
): void {
  const doc = new jsPDF({unit: 'pt', format: 'a4'});
  const nowLabel = formatTimestampInTimeZone(Date.now(), timeZone);

  doc.setFontSize(18);
  doc.text(`${project.name} - Project Dossier`, 40, 48);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(
    `${project.type || 'Project'} | ${project.status} | ${project.visibility} | ${nowLabel}`,
    40,
    66
  );

  doc.setFontSize(11);
  doc.setTextColor(25);
  const splitDesc = doc.splitTextToSize(project.desc || 'No description provided.', 515);
  doc.text(splitDesc, 40, 92);

  let y = 92 + splitDesc.length * 14 + 16;

  if (wallet) {
    autoTable(doc, {
      startY: y,
      head: [['Wallet', 'Currency', 'Balance', 'Monthly Budget']],
      body: [
        [
          wallet.name,
          normalizeCurrencyCode(wallet.currency),
          formatPdfMoney(wallet.balance, wallet.currency),
          formatPdfMoney(wallet.monthlyBudget, wallet.currency),
        ],
      ],
      theme: 'grid',
      headStyles: {fillColor: [30, 41, 59]},
    });
    y = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 20;
  }

  autoTable(doc, {
    startY: y,
    head: [['Task', 'Status', 'Priority', 'Due Date', 'Assignee']],
    body:
      tasks.length > 0
        ? tasks.map((t) => [t.title, t.status, t.priority, t.dueDate || '-', t.assignee || '-'])
        : [['No tasks recorded yet', '', '', '', '']],
    theme: 'striped',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  y = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 20;

  autoTable(doc, {
    startY: y,
    head: [['Contact', 'Group', 'Organization', 'Location', 'Phone', 'Email']],
    body:
      contacts.length > 0
        ? contacts.map((c) => [
            c.name,
            c.category,
            c.organization || '-',
            c.locationName || '-',
            c.phone || '-',
            c.email || '-',
          ])
        : [['No linked contacts yet', '', '', '', '', '']],
    theme: 'striped',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  doc.save(`${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}-Dossier.pdf`);
}

export function exportTreasuryPdf(
  workspaceName: string,
  wallets: Wallet[],
  transactions: TreasuryTransaction[],
  timeZone = 'UTC'
): void {
  const doc = new jsPDF({unit: 'pt', format: 'a4'});
  const nowLabel = formatTimestampInTimeZone(Date.now(), timeZone);
  const dateKey = getDateKeyInTimeZone(Date.now(), timeZone);
  const monthKey = getMonthKeyInTimeZone(Date.now(), timeZone);

  doc.setFontSize(18);
  doc.text('Finance & Treasury Statement', 40, 48);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`${workspaceName} | Generated ${nowLabel}`, 40, 66);

  const summaries = aggregateTreasuryByCurrency(wallets, transactions, monthKey);
  const walletMap = new Map(wallets.map((w) => [w.id, w]));

  autoTable(doc, {
    startY: 84,
    head: [['Currency', 'Wallets', 'Total Balance', 'Monthly Budget', `${monthKey} Expenses`, `${monthKey} Income`]],
    body:
      summaries.length > 0
        ? summaries.map((s) => [
            s.currency,
            String(s.walletCount),
            formatPdfMoney(s.totalBalance, s.currency),
            formatPdfMoney(s.totalMonthlyBudget, s.currency),
            formatPdfMoney(s.monthlyExpenses, s.currency),
            formatPdfMoney(s.monthlyIncome, s.currency),
          ])
        : [['USD', '0', formatPdfMoney(0, 'USD'), formatPdfMoney(0, 'USD'), formatPdfMoney(0, 'USD'), formatPdfMoney(0, 'USD')]],
    theme: 'grid',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  const afterTotalsY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 20;

  autoTable(doc, {
    startY: afterTotalsY,
    head: [['Wallet', 'Currency', 'Balance', 'Monthly Budget']],
    body:
      wallets.length > 0
        ? wallets.map((w) => [
            w.name,
            normalizeCurrencyCode(w.currency),
            formatPdfMoney(w.balance, w.currency),
            formatPdfMoney(w.monthlyBudget, w.currency),
          ])
        : [['No wallets configured', '-', '-', '-']],
    theme: 'grid',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  const y = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 22;

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Wallet', 'Type', 'Category', 'Amount', 'Note']],
    body:
      transactions.length > 0
        ? transactions.map((tx) => {
            const parentWallet = walletMap.get(tx.walletId);
            const cur = parentWallet?.currency || 'USD';
            const signed = `${tx.type === 'income' ? '+' : '-'}${formatPdfMoney(tx.amount, cur)}`;
            return [
              tx.date,
              parentWallet?.name || '-',
              tx.type.toUpperCase(),
              tx.category,
              signed,
              tx.note || '-',
            ];
          })
        : [['-', 'No transactions logged', '-', '-', '-', '-']],
    theme: 'striped',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  doc.save(`ProjectOS-Treasury-${dateKey}.pdf`);
}
