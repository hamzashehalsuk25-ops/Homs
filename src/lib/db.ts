import Dexie, { type Table } from 'dexie';
import { HistoryItem } from '../types';

export class MangaOversetDB extends Dexie {
  history!: Table<HistoryItem & { originalImage?: string }>;

  constructor() {
    super('MangaOversetDB');
    this.version(1).stores({
      history: '++id, timestamp, name' // Primary key id, indexes on timestamp and name
    });
  }
}

export const db = new MangaOversetDB();
