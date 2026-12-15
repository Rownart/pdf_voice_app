import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SavedProgress } from './types';

const KEY = 'reader_progression';
type Store = Record<string, SavedProgress>;

async function loadAll(): Promise<Store> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Store) : {};
  } catch {
    return {};
  }
}

export async function loadProgress(bookKey: string): Promise<SavedProgress | undefined> {
  return (await loadAll())[bookKey];
}

// Écritures sérialisées : la progression est sauvegardée à chaque paragraphe.
let chain: Promise<void> = Promise.resolve();

export function saveProgress(bookKey: string, progress: SavedProgress): Promise<void> {
  chain = chain.then(async () => {
    try {
      const data = await loadAll();
      data[bookKey] = progress;
      await AsyncStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      // la sauvegarde est un confort : on ignore les erreurs
    }
  });
  return chain;
}
