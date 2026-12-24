import type { TimingCalibration, TrackTimingOverride } from '../types';

const STORAGE_KEY = 'dear-anyone:timing-calibration:v1';

function createDefaultTrackOverride(): TrackTimingOverride {
  return {
    offsetSec: 0,
    phraseOffsets: {},
  };
}

export function createDefaultTimingCalibration(): TimingCalibration {
  return {
    track1: createDefaultTrackOverride(),
    track2: createDefaultTrackOverride(),
  };
}

export const DEFAULT_TIMING_CALIBRATION: TimingCalibration = createDefaultTimingCalibration();

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeTrackOverride(input: unknown): TrackTimingOverride {
  const result = createDefaultTrackOverride();
  if (!input || typeof input !== 'object') {
    return result;
  }

  const record = input as Record<string, unknown>;
  if (typeof record.offsetSec === 'number' && Number.isFinite(record.offsetSec)) {
    result.offsetSec = record.offsetSec;
  }

  if (record.phraseOffsets && typeof record.phraseOffsets === 'object') {
    const entries = Object.entries(record.phraseOffsets as Record<string, unknown>);
    for (const [key, value] of entries) {
      const lineIndex = Number(key);
      if (
        Number.isInteger(lineIndex) &&
        lineIndex >= 0 &&
        typeof value === 'number' &&
        Number.isFinite(value)
      ) {
        result.phraseOffsets[lineIndex] = value;
      }
    }
  }

  return result;
}

export function loadTimingCalibration(): TimingCalibration {
  const storage = getStorage();
  if (!storage) {
    return createDefaultTimingCalibration();
  }

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultTimingCalibration();
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      track1: sanitizeTrackOverride(parsed?.track1),
      track2: sanitizeTrackOverride(parsed?.track2),
    };
  } catch {
    return createDefaultTimingCalibration();
  }
}

export function saveTimingCalibration(cal: TimingCalibration): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }

  try {
    const sanitized: TimingCalibration = {
      track1: sanitizeTrackOverride(cal?.track1),
      track2: sanitizeTrackOverride(cal?.track2),
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function resetTimingCalibration(): TimingCalibration {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }
  return createDefaultTimingCalibration();
}
