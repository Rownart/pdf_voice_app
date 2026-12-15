import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { splitText } from './text';
import type { Paragraph } from './types';

export interface PlaybackOptions {
  /** Identifiant d'une voix du système (voir Speech.getAvailableVoicesAsync). */
  voice?: string;
  /** Multiplicateur de vitesse, 1.0 = normal. */
  rate: number;
  language?: string;
}

type Outcome = 'done' | 'stopped';

/** Taille maximale d'un morceau lu d'un coup (≈ 30 s de voix). */
const MAX_CHUNK = 500;

/**
 * Équivalent mobile de audio_engine.py : mêmes callbacks (status / progress /
 * finish) et mêmes opérations (start_book, toggle_pause, stop), mais la voix
 * vient du moteur de synthèse du téléphone au lieu d'edge-tts + mpg123.
 *
 * Pause : iOS sait mettre en pause l'énoncé en cours. Android non
 * (Speech.pause n'existe pas) : on arrête la synthèse et, à la reprise, on
 * relit le morceau (≤ 500 caractères) depuis son début.
 */
export class AudioEngine {
  isPlaying = false;
  isPaused = false;

  onStatus?: (message: string) => void;
  onProgress?: (paragraphIndex: number) => void;
  onFinish?: () => void;

  private runId = 0;
  private resumeGate: (() => void) | null = null;

  startBook(paragraphs: Paragraph[], startIndex: number, options: PlaybackOptions): void {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.isPaused = false;
    const id = ++this.runId;
    this.onStatus?.('Préparation de la lecture...');
    void this.run(id, paragraphs, startIndex, options);
  }

  /** Retourne le nouvel état de pause, ou null si rien n'est en lecture. */
  async togglePause(): Promise<boolean | null> {
    if (!this.isPlaying) return null;
    if (!this.isPaused) {
      this.isPaused = true;
      if (Platform.OS === 'android') await Speech.stop();
      else await Speech.pause();
      this.onStatus?.('En pause.');
    } else {
      this.isPaused = false;
      if (Platform.OS === 'android') this.resumeGate?.();
      else await Speech.resume();
      this.onStatus?.('Lecture en cours...');
    }
    return this.isPaused;
  }

  stop(): void {
    if (!this.isPlaying) return;
    this.runId++; // invalide la boucle de lecture en cours
    this.resumeGate?.();
    this.resumeGate = null;
    void Speech.stop();
    this.onStatus?.('Lecture arrêtée.');
    this.reset();
  }

  private reset(): void {
    this.isPlaying = false;
    this.isPaused = false;
    this.resumeGate = null;
    this.onFinish?.();
  }

  private async run(
    id: number,
    paragraphs: Paragraph[],
    startIndex: number,
    options: PlaybackOptions,
  ): Promise<void> {
    const maxLen = Math.min(MAX_CHUNK, Speech.maxSpeechInputLength - 1);
    try {
      for (let idx = startIndex; idx < paragraphs.length; idx++) {
        if (this.runId !== id) return;
        this.onProgress?.(idx);
        for (const chunk of splitText(paragraphs[idx].text, maxLen)) {
          let done = false;
          let interruptions = 0;
          while (!done) {
            if (this.runId !== id) return;
            while (this.isPaused && this.runId === id) {
              await new Promise<void>((resolve) => {
                this.resumeGate = resolve;
              });
            }
            if (this.runId !== id) return;
            const outcome = await this.speakChunk(chunk, options);
            done = outcome === 'done';
            if (!done && !this.isPaused && this.runId === id && ++interruptions > 3) {
              throw new Error('la synthèse vocale a été interrompue');
            }
          }
        }
      }
      if (this.runId === id) {
        this.onStatus?.('Fin du livre atteinte.');
        this.reset();
      }
    } catch (e) {
      if (this.runId === id) {
        const msg = e instanceof Error ? e.message : String(e);
        this.onStatus?.(`Erreur de synthèse vocale : ${msg}`);
        this.runId++;
        this.reset();
      }
    }
  }

  private speakChunk(text: string, options: PlaybackOptions): Promise<Outcome> {
    return new Promise<Outcome>((resolve, reject) => {
      Speech.speak(text, {
        language: options.language ?? 'fr-FR',
        voice: options.voice,
        rate: options.rate,
        onDone: () => resolve('done'),
        onStopped: () => resolve('stopped'),
        onError: (error) => reject(error),
      });
    });
  }
}
