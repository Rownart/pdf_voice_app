/** Vitesses proposées (mêmes valeurs que la version bureau). */
export const RATES = ['-10%', '+0%', '+5%', '+8%', '+12%', '+15%', '+20%'] as const;
export const DEFAULT_RATE = '+8%';

/** "+8%" -> 1.08 (multiplicateur de vitesse attendu par expo-speech). */
export function rateToMultiplier(label: string): number {
  const pct = parseInt(label.replace('%', ''), 10);
  return Number.isFinite(pct) ? 1 + pct / 100 : 1;
}

export const DEFAULT_START_PAGE = 1;
export const TOP_MARGIN = 50;
export const BOTTOM_MARGIN = 0;
