const TERMINATORS = '.!?…:;';
const CLOSERS = '»"”)\'’';

function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (!TERMINATORS.includes(text[i])) continue;
    let j = i + 1;
    while (j < text.length && CLOSERS.includes(text[j])) j++;
    if (j >= text.length || /\s/.test(text[j])) {
      out.push(text.slice(start, j));
      start = j;
      i = j - 1;
    }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

/**
 * Découpe un paragraphe en morceaux de `maxLen` caractères au plus, en coupant
 * de préférence entre deux phrases. Sert à respecter la limite de longueur du
 * moteur de synthèse et à limiter la répétition en cas de pause sous Android.
 */
export function splitText(text: string, maxLen: number): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const sentence of splitSentences(text)) {
    if ((cur + sentence).length <= maxLen) {
      cur += sentence;
      continue;
    }
    if (cur.trim()) chunks.push(cur.trim());
    cur = '';
    let rest = sentence;
    while (rest.length > maxLen) {
      let cut = rest.lastIndexOf(' ', maxLen);
      if (cut <= 0) cut = maxLen;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut);
    }
    cur = rest;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}
