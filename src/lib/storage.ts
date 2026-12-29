import type { SessionState } from '../types';

const DB_NAME = 'spendlens_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'session';
const SESSION_KEY = 'active_session';

export function createEmptySession(): SessionState {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    rawTransactions: [],
    transactions: [],
    personGroups: [],
    autoTagRules: [],
    importedFiles: [],
    balanceGaps: [],
    customCategories: [],
    accountLabels: {},
    myNames: [],
    focusRange: { preset: 'all' },
    paidForPresets: [],
    reminders: [],
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSessionFromDb(): Promise<SessionState> {
  try {
    const db = await openDb();
    return await new Promise<SessionState>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(SESSION_KEY);
      getReq.onsuccess = () => {
        const val = getReq.result as SessionState | undefined;
        if (val && Array.isArray(val.transactions)) {
          resolve({
            ...createEmptySession(),
            ...val,
            reminders: Array.isArray(val.reminders) ? val.reminders : [],
          });
        } else {
          resolve(createEmptySession());
        }
      };
      getReq.onerror = () => resolve(createEmptySession());
    });
  } catch {
    // Fallback to localStorage if IndexedDB blocked
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        return { ...createEmptySession(), ...JSON.parse(raw) };
      }
    } catch {
      // ignore
    }
    return createEmptySession();
  }
}

export async function saveSessionToDb(state: SessionState): Promise<void> {
  const payload: SessionState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(payload, SESSION_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  }
}

export async function clearSessionDb(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(SESSION_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    localStorage.removeItem(SESSION_KEY);
  }
}
