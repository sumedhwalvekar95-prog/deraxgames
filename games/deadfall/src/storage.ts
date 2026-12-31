import {
  loadState,
  saveState,
  deleteState,
  registerAutoSave,
} from '@pillowfort/web-kit/platform';
import type { GameSettings, RecordsData, SaveData } from './types';

export const DEFAULT_SETTINGS: GameSettings = {
  sensitivity: 1.0,
  volume: 0.8,
  weather: 'storm',
  bloom: true,
};

export const DEFAULT_RECORDS: RecordsData = {
  bestScore: 0,
  maxWave: 0,
};

const KEY_SETTINGS = 'deadfall_settings_v1';
const KEY_RECORDS = 'deadfall_records_v1';
const KEY_SAVE = 'deadfall_save_v1';

export async function loadSettings(): Promise<GameSettings> {
  const raw = await loadState<Partial<GameSettings>>(KEY_SETTINGS, DEFAULT_SETTINGS);
  return {
    sensitivity: Number.isFinite(raw?.sensitivity) ? Number(raw.sensitivity) : DEFAULT_SETTINGS.sensitivity,
    volume: Number.isFinite(raw?.volume) ? Number(raw.volume) : DEFAULT_SETTINGS.volume,
    weather: raw?.weather === 'storm' || raw?.weather === 'ash' || raw?.weather === 'night' ? raw.weather : DEFAULT_SETTINGS.weather,
    bloom: typeof raw?.bloom === 'boolean' ? raw.bloom : DEFAULT_SETTINGS.bloom,
  };
}

export async function persistSettings(settings: GameSettings): Promise<void> {
  await saveState(KEY_SETTINGS, settings);
}

export async function loadRecords(): Promise<RecordsData> {
  const raw = await loadState<Partial<RecordsData>>(KEY_RECORDS, DEFAULT_RECORDS);
  return {
    bestScore: Number.isFinite(raw?.bestScore) ? Number(raw.bestScore) : 0,
    maxWave: Number.isFinite(raw?.maxWave) ? Number(raw.maxWave) : 0,
  };
}

export async function persistRecords(records: RecordsData): Promise<void> {
  await saveState(KEY_RECORDS, records);
}

export async function loadRunSave(): Promise<SaveData | null> {
  const raw = await loadState<SaveData | null>(KEY_SAVE, null);
  if (!raw || typeof raw !== 'object' || !Number.isFinite(raw.hp) || raw.hp <= 0) {
    return null;
  }
  return raw;
}

export async function persistRunSave(save: SaveData): Promise<void> {
  await saveState(KEY_SAVE, save);
}

export async function clearRunSave(): Promise<void> {
  await deleteState(KEY_SAVE);
}

export function hookAutoSave(getSnapshot: () => SaveData | null): () => void {
  return registerAutoSave(
    () => {
      const snap = getSnapshot();
      return snap ? { [KEY_SAVE]: snap } : undefined;
    },
    { intervalMs: 12000 }
  );
}
