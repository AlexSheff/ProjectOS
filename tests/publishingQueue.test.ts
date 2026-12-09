import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {encryptJsonSecret} from '../functions/src/crypto';
import {dispatchDuePublishingJobs} from '../functions/src/scheduler';

type FirestoreArg = Parameters<typeof dispatchDuePublishingJobs>[0];

interface StoredDoc {
  data: Record<string, unknown>;
  version: number;
}

class MockDocSnap {
  readonly id: string;
  readonly ref: MockDocRef;
  private readonly raw: Record<string, unknown> | undefined;

  constructor(id: string, ref: MockDocRef, raw: Record<string, unknown> | undefined) {
    this.id = id;
    this.ref = ref;
    this.raw = raw ? structuredClone(raw) : undefined;
  }

  get exists(): boolean {
    return this.raw !== undefined;
  }

  data(): Record<string, unknown> | undefined {
    return this.raw ? structuredClone(this.raw) : undefined;
  }
}

class MockDocRef {
  readonly id: string;
  readonly colName: string;
  private readonly store: MockFirestore;

  constructor(store: MockFirestore, colName: string, id: string) {
    this.store = store;
    this.colName = colName;
    this.id = id;
  }

  get path(): string {
    return `${this.colName}/${this.id}`;
  }

  async get(): Promise<MockDocSnap> {
    return this.store.getDocSnap(this.colName, this.id, this);
  }

  async set(data: Record<string, unknown>, opts?: {merge?: boolean}): Promise<void> {
    this.store.setDoc(this.colName, this.id, data, Boolean(opts?.merge));
  }

  async update(patch: Record<string, unknown>): Promise<void> {
    this.store.updateDoc(this.colName, this.id, patch);
  }
}

class MockQuery {
  private readonly store: MockFirestore;
  private readonly colName: string;
  private readonly filters: Array<{field: string; op: string; value: unknown}>;
  private readonly order?: {field: string; dir: 'asc' | 'desc'};
  private readonly lim?: number;

  constructor(
    store: MockFirestore,
    colName: string,
    filters: Array<{field: string; op: string; value: unknown}> = [],
    order?: {field: string; dir: 'asc' | 'desc'},
    lim?: number
  ) {
    this.store = store;
    this.colName = colName;
    this.filters = filters;
    this.order = order;
    this.lim = lim;
  }

  where(field: string, op: string, value: unknown): MockQuery {
    return new MockQuery(this.store, this.colName, [...this.filters, {field, op, value}], this.order, this.lim);
  }

  orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): MockQuery {
    return new MockQuery(this.store, this.colName, this.filters, {field, dir}, this.lim);
  }

  limit(n: number): MockQuery {
    return new MockQuery(this.store, this.colName, this.filters, this.order, n);
  }

  async get(): Promise<{docs: MockDocSnap[]; empty: boolean}> {
    let entries = this.store.listCollection(this.colName);
    for (const f of this.filters) {
      entries = entries.filter(({data}) => {
        const v = data[f.field];
        if (f.op === '==') return v === f.value;
        if (f.op === '<=') return typeof v === 'number' && typeof f.value === 'number' && v <= f.value;
        if (f.op === '<') return typeof v === 'number' && typeof f.value === 'number' && v < f.value;
        return false;
      });
    }
    if (this.order) {
      const {field, dir} = this.order;
      entries.sort((a, b) => {
        const av = Number(a.data[field] ?? 0);
        const bv = Number(b.data[field] ?? 0);
        return dir === 'asc' ? av - bv : bv - av;
      });
    }
    if (this.lim !== undefined) {
      entries = entries.slice(0, this.lim);
    }
    const docs = entries.map(
      (e) => new MockDocSnap(e.id, new MockDocRef(this.store, this.colName, e.id), e.data)
    );
    return {docs, empty: docs.length === 0};
  }
}

class MockCollectionRef extends MockQuery {
  private readonly storeRef: MockFirestore;
  private readonly col: string;
  private autoSeq = 0;

  constructor(store: MockFirestore, colName: string) {
    super(store, colName);
    this.storeRef = store;
    this.col = colName;
  }

  doc(id?: string): MockDocRef {
    const targetId = id || `auto_${++this.autoSeq}`;
    return new MockDocRef(this.storeRef, this.col, targetId);
  }

  async add(data: Record<string, unknown>): Promise<MockDocRef> {
    const id = `auto_${Date.now()}_${++this.autoSeq}_${Math.random().toString(36).slice(2, 6)}`;
    const ref = new MockDocRef(this.storeRef, this.col, id);
    this.storeRef.setDoc(this.col, id, data, false);
    return ref;
  }
}

/**
 * In-memory Firestore test double supporting optimistic concurrency control
 * inside runTransaction so parallel workers genuinely race on document versions.
 */
class MockFirestore {
  private readonly collections = new Map<string, Map<string, StoredDoc>>();

  collection(name: string): MockCollectionRef {
    return new MockCollectionRef(this, name);
  }

  private ensureCol(name: string): Map<string, StoredDoc> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  getRawEntry(colName: string, id: string): StoredDoc | undefined {
    return this.collections.get(colName)?.get(id);
  }

  getDocSnap(colName: string, id: string, ref: MockDocRef): MockDocSnap {
    const entry = this.getRawEntry(colName, id);
    return new MockDocSnap(id, ref, entry?.data);
  }

  listCollection(colName: string): Array<{id: string; data: Record<string, unknown>}> {
    const col = this.ensureCol(colName);
    return Array.from(col.entries()).map(([id, entry]) => ({
      id,
      data: structuredClone(entry.data),
    }));
  }

  setDoc(colName: string, id: string, data: Record<string, unknown>, merge: boolean): void {
    const col = this.ensureCol(colName);
    const existing = col.get(id);
    const nextData =
      merge && existing
        ? {...structuredClone(existing.data), ...structuredClone(data)}
        : structuredClone(data);
    col.set(id, {data: nextData, version: (existing?.version || 0) + 1});
  }

  updateDoc(colName: string, id: string, patch: Record<string, unknown>): void {
    const col = this.ensureCol(colName);
    const existing = col.get(id);
    if (!existing) {
      throw new Error(`Document ${colName}/${id} not found`);
    }
    col.set(id, {
      data: {...structuredClone(existing.data), ...structuredClone(patch)},
      version: existing.version + 1,
    });
  }

  async runTransaction<T>(fn: (tx: {
    get: (ref: MockDocRef) => Promise<MockDocSnap>;
    set: (ref: MockDocRef, data: Record<string, unknown>, opts?: {merge?: boolean}) => void;
    update: (ref: MockDocRef, patch: Record<string, unknown>) => void;
  }) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const readVersions = new Map<string, number>();
      const pendingWrites: Array<() => void> = [];

      const tx = {
        get: async (ref: MockDocRef) => {
          // Yield a microtask so concurrent workers genuinely interleave
          await Promise.resolve();
          const entry = this.getRawEntry(ref.colName, ref.id);
          readVersions.set(ref.path, entry?.version ?? 0);
          return new MockDocSnap(ref.id, ref, entry?.data);
        },
        set: (ref: MockDocRef, data: Record<string, unknown>, opts?: {merge?: boolean}) => {
          pendingWrites.push(() => this.setDoc(ref.colName, ref.id, data, Boolean(opts?.merge)));
        },
        update: (ref: MockDocRef, patch: Record<string, unknown>) => {
          pendingWrites.push(() => this.updateDoc(ref.colName, ref.id, patch));
        },
      };

      const result = await fn(tx);

      let conflict = false;
      for (const [docPath, expectedVersion] of readVersions.entries()) {
        const [colName, id] = docPath.split('/');
        const currentVersion = this.getRawEntry(colName, id)?.version ?? 0;
        if (currentVersion !== expectedVersion) {
          conflict = true;
          break;
        }
      }

      if (!conflict) {
        pendingWrites.forEach((apply) => apply());
        return result;
      }
    }
    throw new Error('Transaction contention limit exceeded');
  }
}

const TEST_KEY = crypto.randomBytes(32).toString('base64');

function seedTelegramSetup(store: MockFirestore, overrides?: {job?: Record<string, unknown>}) {
  const ownerId = 'user_1';
  const projectId = 'proj_1';
  const channelId = 'chan_tg_1';
  const variantId = 'var_tg_1';
  const jobId = 'job_tg_1';

  store.setDoc(
    'contentVariants',
    variantId,
    {
      ownerId,
      projectId,
      contentItemId: 'item_1',
      platform: 'telegram',
      title: 'Release Alert',
      body: 'ProjectOS shipped multi-currency treasury.',
      hashtags: ['ProjectOS'],
      mentions: [],
      mediaAssetIds: [],
      workflowStatus: 'APPROVED',
      aiGenerated: false,
    },
    false
  );

  store.setDoc(
    'publishingChannels',
    channelId,
    {
      ownerId,
      projectId,
      platform: 'telegram',
      externalAccountId: '@projectos_test',
      enabled: true,
    },
    false
  );

  const encrypted = encryptJsonSecret(
    {accessToken: '123456:TEST_BOT_TOKEN'},
    TEST_KEY,
    `channel:${channelId}:${ownerId}`
  );
  store.setDoc(
    'channelSecrets',
    channelId,
    {ownerId, encryptedPayload: encrypted},
    false
  );

  store.setDoc(
    'publishingJobs',
    jobId,
    {
      ownerId,
      projectId,
      contentItemId: 'item_1',
      variantId,
      channelId,
      platform: 'telegram',
      status: 'SCHEDULED',
      scheduledAtIso: '2026-12-08T10:00:00.000Z',
      timezone: 'UTC',
      scheduledEpochMs: Date.now() - 10_000,
      idempotencyKey: 'idem_test_1',
      retryCount: 0,
      maxRetries: 3,
      recurrenceRule: 'none',
      queuePaused: false,
      ...(overrides?.job || {}),
    },
    false
  );
}

test('parallel publishing workers claim a due job atomically without double-posting', async () => {
  const store = new MockFirestore();
  seedTelegramSetup(store);

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    await new Promise((r) => setTimeout(r, 15));
    return new Response(JSON.stringify({ok: true, result: {message_id: 777}}), {
      status: 200,
      headers: {'Content-Type': 'application/json'},
    });
  }) as typeof fetch;

  try {
    const [countA, countB] = await Promise.all([
      dispatchDuePublishingJobs(store as unknown as FirestoreArg, TEST_KEY, {workerId: 'worker_A'}),
      dispatchDuePublishingJobs(store as unknown as FirestoreArg, TEST_KEY, {workerId: 'worker_B'}),
    ]);

    assert.equal(countA + countB, 1);
    assert.equal(fetchCalls, 1);

    const job = store.getRawEntry('publishingJobs', 'job_tg_1')?.data;
    assert.equal(job?.status, 'PUBLISHED');
    assert.equal(job?.externalPostId, '777');

    const history = store.listCollection('publicationHistory');
    assert.equal(history.length, 1);
    assert.equal(history[0].data.action, 'published');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('expired PROCESSING lease recovers if unattempted, or escalates to manual check if dispatch already began', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    return new Response(JSON.stringify({ok: true, result: {message_id: 888}}), {
      status: 200,
      headers: {'Content-Type': 'application/json'},
    });
  }) as typeof fetch;

  try {
    // Case 1: Worker crashed BEFORE calling official API (no dispatchAttemptedAtMs) -> safe recovery
    const storeUnattempted = new MockFirestore();
    seedTelegramSetup(storeUnattempted, {
      job: {
        status: 'PROCESSING',
        lockedBy: 'dead_worker',
        lockedAtMs: Date.now() - 400_000,
      },
    });
    const recoveredCount = await dispatchDuePublishingJobs(
      storeUnattempted as unknown as FirestoreArg,
      TEST_KEY,
      {workerId: 'recovery_worker'}
    );
    assert.equal(recoveredCount, 1);
    assert.equal(fetchCalls, 1);
    assert.equal(storeUnattempted.getRawEntry('publishingJobs', 'job_tg_1')?.data.status, 'PUBLISHED');

    // Case 2: Worker crashed AFTER dispatchAttemptedAtMs -> escalate to REQUIRES_MANUAL_ACTION, zero API calls
    fetchCalls = 0;
    const storeAttempted = new MockFirestore();
    seedTelegramSetup(storeAttempted, {
      job: {
        status: 'PROCESSING',
        lockedBy: 'dead_worker',
        lockedAtMs: Date.now() - 400_000,
        dispatchAttemptedAtMs: Date.now() - 399_000,
      },
    });
    const escalatedCount = await dispatchDuePublishingJobs(
      storeAttempted as unknown as FirestoreArg,
      TEST_KEY,
      {workerId: 'recovery_worker'}
    );
    assert.equal(escalatedCount, 0);
    assert.equal(fetchCalls, 0);
    assert.equal(
      storeAttempted.getRawEntry('publishingJobs', 'job_tg_1')?.data.status,
      'REQUIRES_MANUAL_ACTION'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('idempotency locks and cross-tenant ownership checks prevent invalid dispatches', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    return new Response(JSON.stringify({ok: true, result: {message_id: 999}}), {status: 200});
  }) as typeof fetch;

  try {
    // Idempotency lock hit cancels duplicate job
    const idemStore = new MockFirestore();
    seedTelegramSetup(idemStore);
    idemStore.setDoc(
      'idempotencyLocks',
      'user_1_idem_test_1',
      {ownerId: 'user_1', jobId: 'earlier_job', status: 'PUBLISHED', externalPostId: '555'},
      false
    );
    await dispatchDuePublishingJobs(idemStore as unknown as FirestoreArg, TEST_KEY, {workerId: 'w1'});
    assert.equal(fetchCalls, 0);
    assert.equal(idemStore.getRawEntry('publishingJobs', 'job_tg_1')?.data.status, 'CANCELLED');

    // Cross-tenant variant ownerId triggers 403 FAILED
    const crossTenantStore = new MockFirestore();
    seedTelegramSetup(crossTenantStore);
    crossTenantStore.updateDoc('contentVariants', 'var_tg_1', {ownerId: 'other_user'});
    await dispatchDuePublishingJobs(crossTenantStore as unknown as FirestoreArg, TEST_KEY, {workerId: 'w2'});
    assert.equal(fetchCalls, 0);
    assert.equal(crossTenantStore.getRawEntry('publishingJobs', 'job_tg_1')?.data.status, 'FAILED');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('recurring daily publish schedules the next occurrence cleanly in target timezone', async () => {
  const store = new MockFirestore();
  seedTelegramSetup(store, {
    job: {
      recurrenceRule: 'daily',
      timezone: 'America/New_York',
      scheduledEpochMs: Date.now() - 60_000,
    },
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ok: true, result: {message_id: 321}}), {status: 200})) as typeof fetch;

  try {
    await dispatchDuePublishingJobs(store as unknown as FirestoreArg, TEST_KEY, {workerId: 'w_rec'});
    const jobs = store.listCollection('publishingJobs');
    assert.equal(jobs.length, 2);
    const nextJob = jobs.find((j) => j.id !== 'job_tg_1');
    assert.ok(nextJob);
    assert.equal(nextJob.data.status, 'SCHEDULED');
    assert.equal(nextJob.data.recurrenceRule, 'daily');
    assert.ok(Number(nextJob.data.scheduledEpochMs) > Date.now());
  } finally {
    globalThis.fetch = originalFetch;
  }
});
