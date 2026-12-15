import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Speech from 'expo-speech';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AudioEngine } from './audioEngine';
import { DEFAULT_RATE, DEFAULT_START_PAGE, rateToMultiplier } from './config';
import { isPdfError, PdfExtractorHandle } from './PdfExtractor';
import { loadProgress, saveProgress } from './storage';
import type { Paragraph, PlayState } from './types';

const KEEP_AWAKE_TAG = 'pdf-voice-reader';

export interface PasswordRequest {
  retry: boolean;
  resolve: (password: string | null) => void;
}

function parseStartPage(text: string): number {
  const n = parseInt(text, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/**
 * Équivalent de ReaderController (controller.py) : relie le PDF, le moteur
 * audio, la sauvegarde de progression et l'interface.
 */
export function useReader(extractor: RefObject<PdfExtractorHandle | null>) {
  const [paragraphs, setParagraphs] = useState<Paragraph[]>([]);
  const [index, setIndex] = useState(0);
  const [bookName, setBookName] = useState<string | null>(null);
  const [status, setStatus] = useState('Prêt.');
  const [playState, setPlayState] = useState<PlayState>('idle');
  const [busy, setBusy] = useState(false);
  const [startPageText, setStartPageText] = useState(String(DEFAULT_START_PAGE));
  const [voices, setVoices] = useState<Speech.Voice[]>([]);
  const [voiceId, setVoiceId] = useState<string | undefined>(undefined);
  const [rateLabel, setRateLabel] = useState<string>(DEFAULT_RATE);
  const [passwordRequest, setPasswordRequest] = useState<PasswordRequest | null>(null);

  const engineRef = useRef<AudioEngine | null>(null);
  if (!engineRef.current) engineRef.current = new AudioEngine();
  const engine = engineRef.current;

  // Valeurs lues depuis les callbacks du moteur (évite les états périmés).
  const paragraphsRef = useRef<Paragraph[]>([]);
  const indexRef = useRef(0);
  const bookKeyRef = useRef<string | null>(null);
  const startPageRef = useRef(DEFAULT_START_PAGE);
  const voiceRef = useRef<string | undefined>(undefined);
  const rateRef = useRef<string>(DEFAULT_RATE);
  voiceRef.current = voiceId;
  rateRef.current = rateLabel;

  // --- Voix françaises installées sur le téléphone ---
  useEffect(() => {
    let alive = true;
    Speech.getAvailableVoicesAsync()
      .then((all) => {
        if (!alive) return;
        const fr = all
          .filter((v) => /^fr/i.test(v.language))
          .sort(
            (a, b) =>
              Number(b.quality === Speech.VoiceQuality.Enhanced) -
                Number(a.quality === Speech.VoiceQuality.Enhanced) || a.name.localeCompare(b.name),
          );
        setVoices(fr);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // --- Sauvegarde de la progression ---
  const persist = useCallback(() => {
    const key = bookKeyRef.current;
    const item = paragraphsRef.current[indexRef.current];
    if (!key || !item) return;
    void saveProgress(key, {
      start_page: startPageRef.current,
      paragraph_index: indexRef.current,
      last_read_page: item.startPage,
    });
  }, []);

  // --- Engine -> Controller ---
  useEffect(() => {
    engine.onStatus = setStatus;
    engine.onProgress = (i) => {
      indexRef.current = i;
      setIndex(i);
      persist();
      setStatus(`Lecture : paragraphe ${i + 1}/${paragraphsRef.current.length}`);
    };
    engine.onFinish = () => {
      setPlayState('idle');
      deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
    return () => {
      engine.onStatus = undefined;
      engine.onProgress = undefined;
      engine.onFinish = undefined;
      engine.stop();
    };
  }, [engine, persist]);

  const askPassword = useCallback(
    (retry: boolean) =>
      new Promise<string | null>((resolve) => {
        setPasswordRequest({
          retry,
          resolve: (pw) => {
            setPasswordRequest(null);
            resolve(pw);
          },
        });
      }),
    [],
  );

  // --- Actions principales ---
  const openBook = useCallback(async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.length) return;
    const asset = picked.assets[0];
    const handle = extractor.current;
    if (!handle) return;

    engine.stop();
    setBusy(true);
    try {
      const bookKey = `${asset.name}|${asset.size ?? 0}`;
      const saved = await loadProgress(bookKey);
      const startPage = saved?.start_page ?? parseStartPage(startPageText);
      if (saved) setStartPageText(String(saved.start_page));

      setStatus('Lecture du fichier...');
      const response = await fetch(asset.uri);
      const bytes = new Uint8Array(await response.arrayBuffer());
      await handle.load(bytes);

      setStatus('Extraction du texte...');
      let items: Paragraph[] = [];
      let password: string | undefined;
      for (;;) {
        try {
          items = await handle.extract(startPage, password);
          break;
        } catch (e) {
          if (isPdfError(e) && (e.code === 'need_password' || e.code === 'wrong_password')) {
            const pw = await askPassword(e.code === 'wrong_password');
            if (pw === null) {
              setStatus('Ouverture annulée.');
              return;
            }
            password = pw;
            continue;
          }
          throw e;
        }
      }

      if (!items.length) {
        Alert.alert('Livre vide', 'Aucun texte exploitable trouvé à partir de cette page.');
        setStatus('Prêt.');
        return;
      }

      bookKeyRef.current = bookKey;
      startPageRef.current = startPage;
      paragraphsRef.current = items;
      const startIndex = saved ? Math.min(saved.paragraph_index, items.length - 1) : 0;
      indexRef.current = startIndex;
      setParagraphs(items);
      setIndex(startIndex);
      setBookName(asset.name);
      setPlayState('idle');
      setStatus(saved ? `Reprise à la page ${saved.last_read_page}.` : 'Livre prêt à la lecture.');
      persist();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      Alert.alert('Erreur de lecture PDF', message);
      setStatus('Prêt.');
    } finally {
      setBusy(false);
    }
  }, [askPassword, engine, extractor, persist, startPageText]);

  const play = useCallback(() => {
    if (!paragraphsRef.current.length) return;
    setPlayState('playing');
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    engine.startBook(paragraphsRef.current, indexRef.current, {
      voice: voiceRef.current,
      rate: rateToMultiplier(rateRef.current),
    });
  }, [engine]);

  const togglePause = useCallback(async () => {
    const paused = await engine.togglePause();
    if (paused !== null) setPlayState(paused ? 'paused' : 'playing');
  }, [engine]);

  const stop = useCallback(() => {
    engine.stop();
    persist();
  }, [engine, persist]);

  const move = useCallback(
    (delta: number) => {
      const target = indexRef.current + delta;
      if (!paragraphsRef.current.length || target < 0 || target >= paragraphsRef.current.length) {
        return;
      }
      const wasPlaying = engine.isPlaying;
      if (wasPlaying) engine.stop();
      indexRef.current = target;
      setIndex(target);
      persist();
      if (wasPlaying) play();
    },
    [engine, persist, play],
  );

  const previous = useCallback(() => move(-1), [move]);
  const next = useCallback(() => move(1), [move]);

  return {
    paragraphs,
    index,
    bookName,
    status,
    setStatus,
    playState,
    busy,
    startPageText,
    setStartPageText,
    voices,
    voiceId,
    setVoiceId,
    rateLabel,
    setRateLabel,
    passwordRequest,
    openBook,
    play,
    togglePause,
    stop,
    previous,
    next,
  };
}
