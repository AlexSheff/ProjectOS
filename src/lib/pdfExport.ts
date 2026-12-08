import {jsPDF} from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  NetworkContact,
  Project,
  TaskItem,
  TreasuryTransaction,
  Wallet,
} from '../types/projectos';

function formatCurrency(amount: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function exportPortfolioPdf(
  workspaceName: string,
  projects: Project[],
  tasks: TaskItem[],
  wallets: Wallet[]
): void {
  const doc = new jsPDF({unit: 'pt', format: 'a4'});
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

  doc.setFontSize(18);
  doc.text(`ProjectOS — Portfolio Report`, 40, 48);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`${workspaceName} · Generated ${now} UTC`, 40, 66);

  const totalBalance = wallets.reduce((acc, w) => acc + w.balance, 0);
  const totalBudget = wallets.reduce((acc, w) => acc + w.monthlyBudget, 0);
  const openTasks = tasks.filter((t) => t.status !== 'done').length;

  autoTable(doc, {
    startY: 84,
    head: [['Metric', 'Value']],
    body: [
      ['Total Projects', String(projects.length)],
      ['Open Tasks', String(openTasks)],
      ['Completed Tasks', String(tasks.length - openTasks)],
      ['Portfolio Treasury Balance', formatCurrency(totalBalance)],
      ['Monthly Operating Allocation', formatCurrency(totalBudget)],
    ],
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
    body: projects.map((p) => [p.name, p.type || 'Project', p.status, p.visibility, p.nextStep || '—']),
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
      projectNames.get(t.projectId) || '—',
      t.priority.toUpperCase(),
      t.status,
      t.dueDate || '—',
    ]),
    theme: 'striped',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  doc.save(`ProjectOS-Portfolio-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportProjectDossierPdf(
  project: Project,
  tasks: TaskItem[],
  contacts: NetworkContact[],
  wallet?: Wallet
): void {
  const doc = new jsPDF({unit: 'pt', format: 'a4'});
  doc.setFontSize(18);
  doc.text(`${project.name} — Project Dossier`, 40, 48);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`${project.type || 'Project'} · ${project.status} · ${project.visibility}`, 40, 66);

  doc.setFontSize(11);
  doc.setTextColor(25);
  const splitDesc = doc.splitTextToSize(project.desc || 'No description provided.', 515);
  doc.text(splitDesc, 40, 92);

  let y = 92 + splitDesc.length * 14 + 16;

  if (wallet) {
    autoTable(doc, {
      startY: y,
      head: [['Wallet', 'Balance', 'Monthly Budget']],
      body: [[wallet.name, formatCurrency(wallet.balance, wallet.currency), formatCurrency(wallet.monthlyBudget, wallet.currency)]],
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
        ? tasks.map((t) => [t.title, t.status, t.priority, t.dueDate || '—', t.assignee || '—'])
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
            c.organization || '—',
            c.locationName || '—',
            c.phone || '—',
            c.email || '—',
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
  transactions: TreasuryTransaction[]
): void {
  const doc = new jsPDF({unit: 'pt', format: 'a4'});
  doc.setFontSize(18);
  doc.text(`Finance & Treasury Statement`, 40, 48);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`${workspaceName} · ${new Date().toISOString().slice(0, 10)}`, 40, 66);

  autoTable(doc, {
    startY: 84,
    head: [['Wallet', 'Currency', 'Balance', 'Monthly Budget']],
    body: wallets.map((w) => [
      w.name,
      w.currency,
      formatCurrency(w.balance, w.currency),
      formatCurrency(w.monthlyBudget, w.currency),
    ]),
    theme: 'grid',
    headStyles: {fillColor: [30, 41, 59]},
  });

  const y = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 22;
  const walletNames = new Map(wallets.map((w) => [w.id, w.name]));

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Wallet', 'Type', 'Category', 'Amount', 'Note']],
    body:
      transactions.length > 0
        ? transactions.map((tx) => [
            tx.date,
            walletNames.get(tx.walletId) || '—',
            tx.type.toUpperCase(),
            tx.category,
            formatCurrency(tx.amount),
            tx.note || '—',
          ])
        : [['—', 'No transactions logged', '—', '—', '—', '—']],
    theme: 'striped',
    headStyles: {fillColor: [30, 41, 59]},
    styles: {fontSize: 9},
  });

  doc.save(`ProjectOS-Treasury-${new Date().toISOString().slice(0, 10)}.pdf`);
}
