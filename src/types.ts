export interface Paragraph {
  startPage: number;
  endPage: number;
  text: string;
}

/** Même schéma que reader_progression.json de la version bureau. */
export interface SavedProgress {
  start_page: number;
  paragraph_index: number;
  last_read_page: number;
}

export type PlayState = 'idle' | 'playing' | 'paused';
