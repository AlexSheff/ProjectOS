const CHANNEL_NAME = 'projectos_automation_sync';
const LOCK_PREFIX = 'projectos_auto_lock_v1';

export interface AutomationLeaseResult {
  acquired: boolean;
  token?: string;
  reason?: string;
}

const memoryFallbackLocks = new Map<string, {token: string; expiresAtMs: number}>();

function readStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Non-fatal in private tabs
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
}

/**
 * Coordinates automation rule runs across concurrent browser tabs using a
 * lease mutex in localStorage plus in-memory guard.
 */
export function tryAcquireAutomationLock(
  ownerId: string,
  ruleId: string,
  leaseMs = 30_000,
  nowMs = Date.now()
): AutomationLeaseResult {
  const key = `${LOCK_PREFIX}:${ownerId}:${ruleId}`;
  const token = `${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

  const memExisting = memoryFallbackLocks.get(key);
  if (memExisting && memExisting.expiresAtMs > nowMs) {
    return {
      acquired: false,
      reason: 'Rule execution is already running in this session.',
    };
  }

  const raw = readStorage(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as {token?: string; expiresAtMs?: number};
      if (typeof parsed.expiresAtMs === 'number' && parsed.expiresAtMs > nowMs) {
        return {
          acquired: false,
          reason: 'Another tab is currently executing this automation rule.',
        };
      }
    } catch {
      // Corrupt lock; overwrite
    }
  }

  const payload = {token, expiresAtMs: nowMs + leaseMs};
  memoryFallbackLocks.set(key, payload);
  writeStorage(key, JSON.stringify(payload));

  const verifyRaw = readStorage(key);
  if (verifyRaw) {
    try {
      const verify = JSON.parse(verifyRaw) as {token?: string};
      if (verify.token && verify.token !== token) {
        memoryFallbackLocks.delete(key);
        return {
          acquired: false,
          reason: 'Concurrent tab claimed the automation lock first.',
        };
      }
    } catch {
      // Proceed if parse failed
    }
  }

  return {acquired: true, token};
}

export function releaseAutomationLock(
  ownerId: string,
  ruleId: string,
  token: string
): void {
  const key = `${LOCK_PREFIX}:${ownerId}:${ruleId}`;
  const mem = memoryFallbackLocks.get(key);
  if (mem?.token === token) {
    memoryFallbackLocks.delete(key);
  }
  const raw = readStorage(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as {token?: string};
      if (parsed.token === token) {
        removeStorage(key);
      }
    } catch {
      removeStorage(key);
    }
  }
}

export interface AutomationBroadcastEvent {
  ownerId: string;
  ruleId: string;
  executedAtIso: string;
  nextExecutionCount: number;
}

export function broadcastAutomationExecution(evt: AutomationBroadcastEvent): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage(evt);
    ch.close();
  } catch {
    // BroadcastChannel unavailable
  }
}

export function subscribeAutomationBroadcast(
  onEvent: (evt: AutomationBroadcastEvent) => void
): () => void {
  try {
    if (typeof BroadcastChannel === 'undefined') return () => {};
    const ch = new BroadcastChannel(CHANNEL_NAME);
    const listener = (msg: MessageEvent<AutomationBroadcastEvent>) => {
      if (msg.data?.ruleId) {
        onEvent(msg.data);
      }
    };
    ch.addEventListener('message', listener);
    return () => {
      ch.removeEventListener('message', listener);
      ch.close();
    };
  } catch {
    return () => {};
  }
}
