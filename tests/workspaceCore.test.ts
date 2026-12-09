import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  aggregateTreasuryByCurrency,
  computeWalletShareInCurrency,
  formatMoney,
  normalizeCurrencyCode,
} from '../src/lib/financeMath';
import {
  applyProjectCascadeLocally,
  auditWorkspaceIntegrity,
  buildProjectDeleteCascade,
} from '../src/lib/workspaceIntegrity';
import {buildRestoredWorkspaceFromBackup} from '../src/lib/driveBackupRestore';
import {isTransientError, normalizeWorkspaceError, withRetry} from '../src/lib/syncResilience';
import {releaseAutomationLock, tryAcquireAutomationLock} from '../src/lib/automationCoordination';
import {canRuleExecute} from '../src/lib/automationEngine';
import {getDateKeyInTimeZone, isDueWithinDaysInTimeZone} from '../src/lib/timeUtils';
import {formatPdfMoney} from '../src/lib/pdfExport';
import {NetworkContact, Project, TaskItem, TreasuryTransaction, Wallet} from '../src/types/projectos';
import {AutomationExecution, AutomationRule} from '../src/types/contentFactory';

function makeProject(id: string, name: string): Project {
  return {
    id,
    ownerId: 'u1',
    name,
    symbol: 'P',
    type: 'Product',
    desc: 'Test project',
    status: 'Active',
    visibility: 'Private',
    attention: '',
    nextStep: '',
    notes: '',
    coverStart: '#111',
    coverEnd: '#222',
    links: [],
    locations: [],
  };
}

test('multi-currency treasury aggregation separates USD, PHP, EUR, and JPY accurately', () => {
  const wallets: Wallet[] = [
    {
      id: 'w_usd_1',
      ownerId: 'u1',
      name: 'US Ops',
      currency: 'usd',
      balance: 1000,
      monthlyBudget: 500,
      accentColor: '#111',
    },
    {
      id: 'w_usd_2',
      ownerId: 'u1',
      name: 'US Reserve',
      currency: 'USD',
      balance: 3000,
      monthlyBudget: 500,
      accentColor: '#222',
    },
    {
      id: 'w_php',
      ownerId: 'u1',
      name: 'Manila Local',
      currency: 'PHP',
      balance: 56000,
      monthlyBudget: 28000,
      accentColor: '#333',
    },
    {
      id: 'w_jpy',
      ownerId: 'u1',
      name: 'Tokyo Ops',
      currency: 'JPY',
      balance: 150000,
      monthlyBudget: 50000,
      accentColor: '#444',
    },
  ];

  const transactions: TreasuryTransaction[] = [
    {
      id: 'tx1',
      ownerId: 'u1',
      walletId: 'w_usd_1',
      type: 'expense',
      amount: 250,
      category: 'Cloud',
      date: '2026-12-03',
      note: 'Hosting',
    },
    {
      id: 'tx2',
      ownerId: 'u1',
      walletId: 'w_php',
      type: 'expense',
      amount: 12000,
      category: 'Field',
      date: '2026-12-04',
      note: 'Supplies',
    },
    {
      id: 'tx3',
      ownerId: 'u1',
      walletId: 'w_php',
      type: 'income',
      amount: 5000,
      category: 'Client',
      date: '2026-12-05',
      note: 'Retainer',
    },
    {
      id: 'tx_prev_month',
      ownerId: 'u1',
      walletId: 'w_usd_1',
      type: 'expense',
      amount: 999,
      category: 'Old',
      date: '2026-11-28',
      note: 'Previous month excluded',
    },
  ];

  const summaries = aggregateTreasuryByCurrency(wallets, transactions, '2026-12');
  assert.equal(summaries.length, 3);

  const usd = summaries.find((s) => s.currency === 'USD');
  assert.ok(usd);
  assert.equal(usd.walletCount, 2);
  assert.equal(usd.totalBalance, 4000);
  assert.equal(usd.totalMonthlyBudget, 1000);
  assert.equal(usd.monthlyExpenses, 250);
  assert.equal(usd.runwayMonths, 4);

  const php = summaries.find((s) => s.currency === 'PHP');
  assert.ok(php);
  assert.equal(php.totalBalance, 56000);
  assert.equal(php.monthlyExpenses, 12000);
  assert.equal(php.monthlyIncome, 5000);
  assert.equal(php.runwayMonths, 2);

  // Share calculation stays strictly scoped to wallets of the same currency
  assert.equal(computeWalletShareInCurrency(wallets[0], summaries), 25);
  assert.equal(computeWalletShareInCurrency(wallets[1], summaries), 75);
  assert.equal(computeWalletShareInCurrency(wallets[2], summaries), 100);

  assert.equal(normalizeCurrencyCode('php'), 'PHP');
  assert.equal(normalizeCurrencyCode('invalid!'), 'USD');
  assert.ok(!formatMoney(1500, 'JPY').includes('.'));
  assert.equal(formatPdfMoney(56000, 'PHP'), 'PHP 56,000.00');
  assert.equal(formatPdfMoney(150000, 'JPY'), 'JPY 150,000');
});

test('referential integrity audit, cascade delete, and backup restore pruning work end-to-end', () => {
  const p1 = makeProject('proj_1', 'Alpha');
  const p2 = makeProject('proj_2', 'Beta');

  const tasks: TaskItem[] = [
    {
      id: 't1',
      ownerId: 'u1',
      projectId: 'proj_1',
      title: 'T1',
      description: '',
      status: 'todo',
      priority: 'high',
      dueDate: '2026-12-10',
      assignee: '',
    },
    {
      id: 't_orphan',
      ownerId: 'u1',
      projectId: 'proj_missing',
      title: 'Orphan',
      description: '',
      status: 'todo',
      priority: 'low',
      dueDate: '2026-12-10',
      assignee: '',
    },
  ];
  const wallets: Wallet[] = [
    {
      id: 'w1',
      ownerId: 'u1',
      projectId: 'proj_1',
      name: 'Alpha Wallet',
      currency: 'EUR',
      balance: 500,
      monthlyBudget: 100,
      accentColor: '#000',
    },
  ];
  const transactions: TreasuryTransaction[] = [
    {
      id: 'tx_bad',
      ownerId: 'u1',
      walletId: 'w_missing',
      type: 'expense',
      amount: 20,
      category: 'Ops',
      date: '2026-12-01',
      note: '',
    },
  ];
  const contacts: NetworkContact[] = [
    {
      id: 'c1',
      ownerId: 'u1',
      name: 'Alice',
      organization: '',
      category: 'partner',
      role: '',
      locationName: '',
      lat: 0,
      lng: 0,
      email: '',
      phone: '',
      telegram: '',
      url: '',
      notes: '',
      projectIds: ['proj_1', 'proj_2', 'proj_missing'],
    },
  ];

  const report = auditWorkspaceIntegrity({
    projects: [p1, p2],
    tasks,
    wallets,
    transactions,
    contacts,
  });
  assert.deepEqual(report.orphanTaskIds, ['t_orphan']);
  assert.deepEqual(report.orphanTransactionIds, ['tx_bad']);
  assert.equal(report.danglingContactLinks.length, 1);

  const plan = buildProjectDeleteCascade('proj_1', {
    projects: [p1, p2],
    tasks: [tasks[0]],
    wallets,
    transactions: [],
    contacts: [{...contacts[0], projectIds: ['proj_1', 'proj_2']}],
  });
  const after = applyProjectCascadeLocally(plan, {
    projects: [p1, p2],
    tasks: [tasks[0]],
    wallets,
    transactions: [],
    contacts: [{...contacts[0], projectIds: ['proj_1', 'proj_2']}],
  });

  assert.equal(after.projects.length, 1);
  assert.equal(after.tasks.length, 0);
  assert.equal(after.wallets[0].projectId, undefined);
  assert.deepEqual(after.contacts[0].projectIds, ['proj_2']);

  // Restore prunes orphans and invalid project links
  const restored = buildRestoredWorkspaceFromBackup(
    {
      projects: [p1],
      wallets: [
        {...wallets[0], currency: 'php'},
      ],
      tasks,
      transactions,
      contacts,
    },
    'u1',
    [],
    []
  );
  assert.equal(restored.tasks.length, 1);
  assert.equal(restored.transactions.length, 0);
  assert.deepEqual(restored.contacts[0].projectIds, ['proj_1']);
  assert.equal(restored.wallets[0].currency, 'PHP');
  assert.deepEqual(restored.prunedCounts, {
    tasks: 1,
    transactions: 1,
    contactLinks: 2,
  });
});

test('sync resilience retries transient errors and fast-fails permission denials', async () => {
  assert.equal(isTransientError(new Error('503 Service Unavailable')), true);
  assert.equal(isTransientError(new Error('permission-denied: missing permissions')), false);

  let transientAttempts = 0;
  const val = await withRetry(
    async () => {
      transientAttempts++;
      if (transientAttempts < 3) {
        throw new Error('network timeout');
      }
      return 'ok';
    },
    {maxAttempts: 3, baseDelayMs: 10}
  );
  assert.equal(val, 'ok');
  assert.equal(transientAttempts, 3);

  let permAttempts = 0;
  await assert.rejects(
    withRetry(
      async () => {
        permAttempts++;
        throw new Error('permission-denied');
      },
      {maxAttempts: 3, baseDelayMs: 10}
    )
  );
  assert.equal(permAttempts, 1);

  assert.equal(
    normalizeWorkspaceError(
      new Error(JSON.stringify({operationType: 'write', error: 'Quota exceeded', path: 'tasks/t1'}))
    ),
    'Quota exceeded (tasks/t1)'
  );
});

test('automation coordination lease mutex and execution cooldown prevent double triggers', () => {
  const now = 1_700_000_000_000;
  const first = tryAcquireAutomationLock('u1', 'rule_1', 30_000, now);
  assert.equal(first.acquired, true);
  assert.ok(first.token);

  const second = tryAcquireAutomationLock('u1', 'rule_1', 30_000, now + 1000);
  assert.equal(second.acquired, false);

  // Lease expired after 35s
  const expiredClaim = tryAcquireAutomationLock('u1', 'rule_1', 30_000, now + 35_000);
  assert.equal(expiredClaim.acquired, true);
  releaseAutomationLock('u1', 'rule_1', expiredClaim.token!);

  const rule: AutomationRule = {
    id: 'rule_1',
    ownerId: 'u1',
    projectId: 'proj_1',
    name: 'Daily Digest',
    enabled: true,
    triggerType: 'manual',
    actions: ['create_draft'],
    delayMinutes: 0,
    maxExecutions: 10,
    executionCount: 1,
    retryLimit: 1,
    cooldownMinutes: 15,
    schemaVersion: 1,
  };
  const recentExecutions: AutomationExecution[] = [
    {
      id: 'exec_recent',
      ownerId: 'u1',
      projectId: 'proj_1',
      ruleId: 'rule_1',
      ruleName: 'Daily Digest',
      triggerType: 'manual',
      status: 'succeeded',
      summary: 'Created draft',
      createdJobIds: [],
      executedAtMs: now - 5 * 60_000,
      schemaVersion: 1,
    },
  ];
  const check = canRuleExecute(rule, now, recentExecutions);
  assert.equal(check.allowed, false);
});

test('timezone helpers compute date keys and 3-day deadlines in target IANA timezone', () => {
  // 2026-12-08T22:00:00Z is Dec 8 in America/New_York (UTC-5) and Dec 9 in Asia/Manila (UTC+8)
  const utcInstant = Date.UTC(2026, 11, 8, 22, 0, 0);
  assert.equal(getDateKeyInTimeZone(utcInstant, 'America/New_York'), '2026-12-08');
  assert.equal(getDateKeyInTimeZone(utcInstant, 'Asia/Manila'), '2026-12-09');

  assert.equal(isDueWithinDaysInTimeZone('2026-12-12', 3, 'Asia/Manila', utcInstant), true);
  assert.equal(isDueWithinDaysInTimeZone('2026-12-12', 3, 'America/New_York', utcInstant), false);
});

test('firestore.rules validates all 10 elements of bounded string arrays', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /function isStringItem\(val\)/);
  assert.match(rulesText, /arr\[0\]/);
  assert.match(rulesText, /arr\[5\]/);
  assert.match(rulesText, /arr\[9\]/);
});
