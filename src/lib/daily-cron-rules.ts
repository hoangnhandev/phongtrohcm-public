import type { AdminSettingsData } from './admin-settings';

export const DAY_SEC = 86_400;
export const STORAGE_WARN_BYTES = 7_000_000_000; // 7 GB (spec §8 / §12)
export const STORAGE_BLOCK_BYTES = 9_000_000_000; // 9 GB (spec §8 / §12)

export type PageIndexStateValue = 'index' | 'noindex';

export interface PageIndexStateSnapshot {
  state: PageIndexStateValue;
  streak_days: number;
  override: PageIndexStateValue | null;
}

export interface NextPageIndexState {
  state: PageIndexStateValue;
  streak_days: number;
  override: PageIndexStateValue | null;
  effective_state: PageIndexStateValue;
  changed: boolean;
}

/**
 * Pure state machine for SPEC §3.3 thin-page index rule with streak, hysteresis, and admin override.
 * - While `noindex`: increments streak when `realCount >= minListings`; flips to `index` once
 *   `streak >= enterStreakDays` (and resets streak to 0). Any day `< minListings` resets streak to 0.
 * - While `index`: increments streak when `realCount < exitMinListings` (default `INDEX_MIN - 2`);
 *   flips back to `noindex` once `streak >= exitStreakDays` (default 14) and resets streak to 0.
 *   Any day `>= exitMinListings` resets streak to 0 (hysteresis band prevents flapping).
 * - Admin `override` (`index` | `noindex`) is preserved and determines `effective_state`.
 */
export function computeNextPageIndexState(
  prev: PageIndexStateSnapshot | null,
  realCount: number,
  rule: AdminSettingsData['indexRule']
): NextPageIndexState {
  const prevState: PageIndexStateValue = prev?.state ?? 'noindex';
  const prevStreak = Math.max(0, prev?.streak_days ?? 0);
  const override = prev?.override ?? null;

  let nextState: PageIndexStateValue = prevState;
  let nextStreak = prevStreak;

  if (prevState === 'noindex') {
    if (realCount >= rule.minListings) {
      nextStreak = prevStreak + 1;
      if (nextStreak >= rule.enterStreakDays) {
        nextState = 'index';
        nextStreak = 0;
      }
    } else {
      nextStreak = 0;
    }
  } else {
    if (realCount < rule.exitMinListings) {
      nextStreak = prevStreak + 1;
      if (nextStreak >= rule.exitStreakDays) {
        nextState = 'noindex';
        nextStreak = 0;
      }
    } else {
      nextStreak = 0;
    }
  }

  const effectiveState: PageIndexStateValue = override ?? nextState;
  const changed = !prev || prev.state !== nextState || prev.streak_days !== nextStreak;

  return {
    state: nextState,
    streak_days: nextStreak,
    override,
    effective_state: effectiveState,
    changed,
  };
}

export type ListingExpiryAction = 'none' | 'needs_confirm' | 'stale' | 'archive';

export interface ListingExpiryCandidate {
  status: string;
  available_confirmed_at: number | null;
  published_at: number | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

/**
 * Pure evaluator for SPEC §11 listing expiry and rented archive rules:
 * - Active listings:
 *   - age >= archiveAfterDays (60) -> 'archive'
 *   - age >= hideAfterDays (21)    -> 'stale'
 *   - age >= confirmWarnDays (14)  -> 'needs_confirm'
 *   - else                         -> 'none'
 *   where age is measured from `available_confirmed_at ?? published_at ?? created_at`.
 * - Stale listings:
 *   - age >= archiveAfterDays (60) -> 'archive'
 * - Rented listings:
 *   - (nowSec - updated_at) >= archiveAfterDays (60) -> 'archive'
 */
export function evaluateListingExpiryAction(
  listing: ListingExpiryCandidate,
  expiryDays: AdminSettingsData['expiryDays'],
  nowSec: number
): ListingExpiryAction {
  if (listing.deleted_at !== null) {
    return 'none';
  }

  if (listing.status === 'rented') {
    const rentedAgeSec = nowSec - listing.updated_at;
    if (rentedAgeSec >= expiryDays.archiveAfterDays * DAY_SEC) {
      return 'archive';
    }
    return 'none';
  }

  if (listing.status === 'active' || listing.status === 'stale') {
    const baseSec = listing.available_confirmed_at ?? listing.published_at ?? listing.created_at;
    const ageSec = nowSec - baseSec;

    if (ageSec >= expiryDays.archiveAfterDays * DAY_SEC) {
      return 'archive';
    }
    if (listing.status === 'active') {
      if (ageSec >= expiryDays.hideAfterDays * DAY_SEC) {
        return 'stale';
      }
      if (ageSec >= expiryDays.confirmWarnDays * DAY_SEC) {
        return 'needs_confirm';
      }
    }
  }

  return 'none';
}

export interface StorageGuardStatus {
  total_bytes: number;
  warning: boolean;
  block_video_uploads: boolean;
  warn_threshold_bytes: number;
  block_threshold_bytes: number;
  checked_at: number;
}

export function evaluateStorageGuard(
  totalBytes: number,
  nowSec: number,
  warnThresholdBytes = STORAGE_WARN_BYTES,
  blockThresholdBytes = STORAGE_BLOCK_BYTES
): StorageGuardStatus {
  const safeBytes = Math.max(0, Math.floor(Number.isFinite(totalBytes) ? totalBytes : 0));
  return {
    total_bytes: safeBytes,
    warning: safeBytes >= warnThresholdBytes,
    block_video_uploads: safeBytes >= blockThresholdBytes,
    warn_threshold_bytes: warnThresholdBytes,
    block_threshold_bytes: blockThresholdBytes,
    checked_at: nowSec,
  };
}
