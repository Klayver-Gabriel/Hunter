import type { RemoteSessionCheckpoint } from '@cheets/core';

export const LOGIN_RECOVERY_KEY = 'cheets:login-recovery:v1';

interface StoredRecovery {
  version: 1;
  owner: string;
  expiresAt: number;
  checkpoint: RemoteSessionCheckpoint;
}

export function createLoginRecovery(
  getStorage: () => Storage = () => sessionStorage,
  now: () => number = () => Date.now()
) {
  function read(): StoredRecovery | null {
    const storage = getStorage();
    const raw = storage.getItem(LOGIN_RECOVERY_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as StoredRecovery;
    if (
      value.version !== 1 ||
      typeof value.owner !== 'string' ||
      !Number.isFinite(value.expiresAt) ||
      value.expiresAt <= now()
    ) {
      storage.removeItem(LOGIN_RECOVERY_KEY);
      return null;
    }
    return value;
  }

  return {
    save(owner: string, checkpoint: RemoteSessionCheckpoint): void {
      getStorage().setItem(
        LOGIN_RECOVERY_KEY,
        JSON.stringify({ version: 1, owner, expiresAt: now() + 15 * 60 * 1000, checkpoint })
      );
    },
    load(owner: string): RemoteSessionCheckpoint | null {
      try {
        const value = read();
        return value?.owner === owner ? value.checkpoint : null;
      } catch {
        return null;
      }
    },
    clear(owner: string): void {
      try {
        if (read()?.owner === owner) getStorage().removeItem(LOGIN_RECOVERY_KEY);
      } catch {
        /* Recovery storage can be unavailable in restricted contexts. */
      }
    }
  };
}
