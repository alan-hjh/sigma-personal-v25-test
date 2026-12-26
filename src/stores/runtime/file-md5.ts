// SPDX-License-Identifier: GPL-3.0-or-later
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import type { DirEntry } from '@/types/dir-entry';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { getParentPath } from '@/utils/normalize-path';
import { arePathsEquivalent } from '@/utils/file-operation-paths';

export const MAX_MD5_FILES = 128;
export const MAX_MD5_DIRECTORY_FILES = 512;
const MAX_RESULTS = 512;

type Snapshot = {
  identity: string;
  address: string;
  version: string;
  changeToken: string | null;
  size: string;
  modifiedTimeMs: string;
  createdTimeMs: string;
};
type NativeResult = {
  digest: string;
  snapshot: Snapshot;
};
type Md5State
  = | { status: 'pending' | 'running' | 'cancelled' | 'stale' }
    | {
      status: 'error' | 'unverifiable';
      error: string;
    }
    | {
      status: 'done' | 'verifying';
      result: NativeResult;
      calculatedAt: number;
    };

type ListingMetadata = {
  size: string;
  modifiedTimeMs: string;
  createdTimeMs: string;
};

function decimalSafeNumber(value: number): string | null {
  return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
}

function listingMetadata(entry: DirEntry): ListingMetadata | null {
  const size = decimalSafeNumber(entry.size);
  const modifiedTimeMs = decimalSafeNumber(entry.modified_time);
  const createdTimeMs = decimalSafeNumber(entry.created_time);

  return size === null || modifiedTimeMs === null || createdTimeMs === null
    ? null
    : {
        size,
        modifiedTimeMs,
        createdTimeMs,
      };
}

function decimalString(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value);
}

function validNativeResult(value: unknown): value is NativeResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<NativeResult>;
  const snapshot = result.snapshot;
  return typeof result.digest === 'string'
    && /^[0-9a-f]{32}$/.test(result.digest)
    && !!snapshot && typeof snapshot === 'object'
    && ['identity', 'address', 'version'].every(key => typeof snapshot[key as keyof Snapshot] === 'string' && !!snapshot[key as keyof Snapshot])
    && (snapshot.changeToken === null || typeof snapshot.changeToken === 'string')
    && decimalString(snapshot.size)
    && decimalString(snapshot.modifiedTimeMs)
    && decimalString(snapshot.createdTimeMs);
}

function matchesListing(snapshot: Snapshot, metadata: ListingMetadata): boolean {
  return snapshot.size === metadata.size
    && snapshot.modifiedTimeMs === metadata.modifiedTimeMs
    && snapshot.createdTimeMs === metadata.createdTimeMs;
}

function ordinaryPath(value: string, file: boolean): boolean {
  // Application canonicalizes a loaded drive root as C:; no actual file invoke uses this form.
  if (!file && /^[a-z]:$/i.test(value)) return true;

  const path = value.replace(/\\/g, '/');
  const trimmed = file ? path : path.replace(/\/+$/, '') || '/';
  const unc = trimmed.startsWith('//');
  const drive = /^[a-z]:\//i.test(path);
  const unix = !unc && trimmed.startsWith('/');
  if (!unc && !drive && !unix) return false;

  if (unc || drive) {
    const parts = unc ? trimmed.slice(2).split('/') : trimmed.slice(3).split('/');
    if (unc && parts.length < (file ? 3 : 2)) return false;
    if (drive && !file && /^[a-z]:$/i.test(trimmed)) return true;
    return parts.every(part => !!part && part !== '.' && part !== '..'
      && !/[<>:"|?*\x00-\x1f]/.test(part)
      && !/[ .]$/.test(part)
      && !/^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i.test(part));
  }

  return (!file && trimmed === '/')
    || trimmed.slice(1).split('/').every(part => !!part && part !== '.' && part !== '..' && !part.includes('\0'));
}

export function isMd5File(entry: DirEntry): boolean {
  // Null/undefined link metadata is not a claim that a file changed. Native
  // requires stable identity, precisely one link and no reparse point.
  return entry.is_file && !entry.is_dir && !entry.is_symlink
    && !entry.link_type && (entry.hard_link_count ?? 1) === 1
    && !/\.(lnk|url)$/i.test(entry.name)
    && ordinaryPath(entry.path, true);
}

export function canCalculateMd5(entries: readonly DirEntry[]): boolean {
  return entries.length > 0 && entries.length <= MAX_MD5_FILES && entries.every(isMd5File);
}

/** Only use the active pane's already loaded, unfiltered listing. No enumeration. */
export function directoryMd5Files(directoryPath: string, entries: readonly DirEntry[]): DirEntry[] | null {
  if (!ordinaryPath(directoryPath, false)) return null;

  // Reject a mismatched or mixed snapshot (e.g. search results/old pane data);
  // never silently hash a different directory.
  if (entries.some((entry) => {
    const parent = getParentPath(entry.path);
    return !parent || !arePathsEquivalent(directoryPath, parent);
  })) return null;

  return entries.filter(isMd5File);
}

export function canCalculateDirectoryMd5(directoryPath: string, entries: readonly DirEntry[]): boolean {
  const files = directoryMd5Files(directoryPath, entries);
  return !!files && files.length > 0 && files.length <= MAX_MD5_DIRECTORY_FILES;
}

function failureState(error: unknown, phase: 'calculate' | 'verify'): Md5State {
  const message = String(error);

  if (/^(?:Error:\s*)?MD5_CHANGED:/.test(message)) return { status: 'stale' };

  return {
    status: phase === 'verify' ? 'unverifiable' : 'error',
    error: message,
  };
}

export const useFileMd5Store = defineStore('fileMd5', () => {
  // Ephemeral bounded state. Only manually hashed files receive later
  // metadata-only verification; there is never automatic content hashing.
  const states = ref(new Map<string, Md5State>());
  const busy = ref(false);
  const cancelling = ref(false);
  const activeJobId = ref<string | null>(null);
  const progress = ref({
    complete: 0,
    total: 0,
  });
  const verifying = new Map<string, {
    token: Md5State | undefined;
    promise: Promise<string | null>;
  }>();
  let cancelled = false;

  function put(path: string, state: Md5State) {
    states.value.delete(path);
    states.value.set(path, state);

    while (states.value.size > MAX_RESULTS) {
      const oldest = states.value.keys().next().value;
      if (oldest === undefined) break;
      states.value.delete(oldest);
    }
  }

  function stateFor(entry: DirEntry): Md5State | undefined {
    const state = states.value.get(entry.path);

    // Never replace a pending/running/native error/cancelled state merely
    // because display metadata is enriched (e.g. hard_link_count null -> 1).
    if (state?.status !== 'done' && state?.status !== 'verifying') return state;

    const listing = listingMetadata(entry);

    if (!listing) return {
      status: 'unverifiable',
      error: 'The listed file metadata is not precisely representable.',
    };
    if (!isMd5File(entry) || !matchesListing(state.result.snapshot, listing)) return { status: 'stale' };

    return state;
  }

  async function validateSnapshot(path: string, snapshot: Snapshot): Promise<boolean> {
    const valid = await invoke<unknown>('validate_file_md5_snapshot', {
      path,
      snapshot,
    });
    if (typeof valid !== 'boolean') throw new Error('Invalid native MD5 verification response.');
    return valid;
  }

  async function calculateBatch(entries: readonly DirEntry[]): Promise<void> {
    if (busy.value || entries.length === 0) return;

    // Snapshot and deduplicate precisely the explicit selection; no traversal.
    const selected = [...new Map(entries.map(entry => [entry.path, {
      path: entry.path,
      listing: listingMetadata(entry),
    }])).values()];

    busy.value = true;
    cancelled = false;
    cancelling.value = false;
    progress.value = {
      complete: 0,
      total: selected.length,
    };

    try {
      try {
        await useUserSettingsStore().set('navigator.listColumnVisibility.md5', true);
      }
      catch {
        // The store applies runtime visibility before persistence.
      }

      for (const item of selected) put(item.path, { status: 'pending' });

      for (const item of selected) {
        if (cancelled) break;

        if (!item.listing) {
          put(item.path, {
            status: 'error',
            error: 'The listed file metadata is not precisely representable.',
          });
          progress.value.complete += 1;
          continue;
        }

        const jobId = crypto.randomUUID();
        activeJobId.value = jobId;
        put(item.path, { status: 'running' });

        try {
          const result: unknown = await invoke('calculate_file_md5', {
            path: item.path,
            jobId,
          });

          if (cancelled) {
            put(item.path, { status: 'cancelled' });
          }
          else if (!validNativeResult(result)) {
            put(item.path, {
              status: 'error',
              error: 'Invalid native MD5 result or snapshot metadata.',
            });
          }
          else if (!matchesListing(result.snapshot, item.listing)) {
            put(item.path, { status: 'stale' });
          }
          else {
            // Native already proves before/after content-read identity. Verify
            // the current handle once more BEFORE publishing the result.
            try {
              const current = await validateSnapshot(item.path, result.snapshot);
              put(item.path, cancelled
                ? { status: 'cancelled' }
                : current
                  ? {
                      status: 'done',
                      result,
                      calculatedAt: Date.now(),
                    }
                  : { status: 'stale' });
            }
            catch (error) {
              put(item.path, cancelled ? { status: 'cancelled' } : failureState(error, 'verify'));
            }
          }
        }
        catch (error) {
          put(item.path, cancelled ? { status: 'cancelled' } : failureState(error, 'calculate'));
        }
        finally {
          activeJobId.value = null;
          progress.value.complete += 1;
        }
      }
    }
    finally {
      if (cancelled) {
        for (const item of selected) {
          const state = states.value.get(item.path);
          if (state?.status === 'pending' || state?.status === 'running') put(item.path, { status: 'cancelled' });
        }
      }

      activeJobId.value = null;
      busy.value = false;
      cancelling.value = false;
    }
  }

  async function calculate(entries: readonly DirEntry[]): Promise<void> {
    if (!canCalculateMd5(entries)) return;
    await calculateBatch(entries);
  }

  async function calculateDirectory(directoryPath: string, entries: readonly DirEntry[]): Promise<void> {
    const files = directoryMd5Files(directoryPath, entries);
    if (!files || !files.length || files.length > MAX_MD5_DIRECTORY_FILES) return;
    await calculateBatch(files);
  }

  async function cancel(): Promise<void> {
    if (!busy.value) return;

    cancelled = true;
    cancelling.value = true;
    const jobId = activeJobId.value;

    if (jobId) {
      try {
        await invoke('cancel_file_md5', { jobId });
      }
      catch {
        // Never launch another file; discard outstanding native result.
      }
    }
  }

  async function verifyForDisplay(entry: DirEntry): Promise<string | null> {
    const old = states.value.get(entry.path);
    if (old?.status !== 'done' && old?.status !== 'verifying') return null;
    const visible = stateFor(entry);

    if (visible?.status === 'stale' || visible?.status === 'unverifiable') {
      put(entry.path, visible);
      return null;
    }

    const existing = verifying.get(entry.path);
    if (existing?.token === old) return existing.promise;
    if (old.status !== 'done') return null;

    const retained = {
      result: old.result,
      calculatedAt: old.calculatedAt,
    };
    put(entry.path, {
      status: 'verifying',
      ...retained,
    });
    // Read back the reactive proxy; a later calculation/refresh may replace it.
    const token = states.value.get(entry.path);
    const verification = (async () => {
      try {
        const current = await validateSnapshot(entry.path, retained.result.snapshot);
        if (states.value.get(entry.path) !== token) return null;

        if (!current) {
          put(entry.path, { status: 'stale' });
          return null;
        }

        put(entry.path, {
          status: 'done',
          ...retained,
        });
        return retained.result.digest;
      }
      catch (error) {
        if (states.value.get(entry.path) === token) put(entry.path, failureState(error, 'verify'));
        return null;
      }
    })();

    verifying.set(entry.path, {
      token,
      promise: verification,
    });

    try {
      return await verification;
    }
    finally {
      if (verifying.get(entry.path)?.promise === verification) verifying.delete(entry.path);
    }
  }

  async function verifyListedSnapshots(entries: readonly DirEntry[], cancelledCheck: () => boolean): Promise<void> {
    // Sequential metadata-only checks of previous manual snapshots. No file
    // content reads, no work for entries without a computed MD5.
    for (const entry of entries) {
      if (cancelledCheck()) return;
      const status = states.value.get(entry.path)?.status;
      if (status === 'done' || status === 'verifying') await verifyForDisplay(entry);
    }
  }

  async function validatedHash(entry: DirEntry): Promise<string | null> {
    return verifyForDisplay(entry);
  }

  const hasActiveJob = computed(() => busy.value);
  return {
    stateFor,
    calculate,
    calculateDirectory,
    cancel,
    verifyForDisplay,
    verifyListedSnapshots,
    validatedHash,
    busy,
    cancelling,
    progress,
    hasActiveJob,
  };
});
