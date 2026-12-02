import { focusCreditsKey } from '../focus-timer.mjs';
import { listNotes } from '../practice-diary.mjs';
import { todayInChina } from './season-calendar.mjs';
import { focusBreaksByDay, summarize } from './vitality-model.mjs';

export const vitalityRecordPrefix = 'qimai.atlas.vitality.v1.';

export function readVitalityRecords() {
  const records = {};
  const storage = window.localStorage;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(vitalityRecordPrefix)) continue;
    const date = key.slice(vitalityRecordPrefix.length);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    try {
      const record = JSON.parse(storage.getItem(key));
      if (record && typeof record === 'object' && !Array.isArray(record)) records[date] = record;
    } catch { /* Ignore an unreadable entry; other days remain available. */ }
  }
  return records;
}

function readFocusDays() {
  try { return focusBreaksByDay(JSON.parse(window.localStorage.getItem(focusCreditsKey))); }
  catch { return new Map(); }
}

export async function readVitalityInputs() {
  let records = {};
  let storageUnavailable = false;
  try { records = readVitalityRecords(); }
  catch { storageUnavailable = true; }
  const notes = await listNotes();
  const practiceDays = new Set(notes.filter(note => note.seconds > 0 &&
    note.moves.some(move => move?.status === 'verified' || move?.status === 'followed')).map(note => note.date));
  return { records, practiceDays, focusDays: readFocusDays(), storageUnavailable };
}

export async function readVitalityValue() {
  const { records, practiceDays, focusDays, storageUnavailable } = await readVitalityInputs();
  return storageUnavailable ? null : summarize(records, practiceDays, todayInChina(), focusDays).value;
}
