import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet } from 'react-native';
import WebView, { WebViewMessageEvent } from 'react-native-webview';
import { BOTTOM_MARGIN, TOP_MARGIN } from './config';
import { buildPdfHtml } from './pdfScript';
import type { Paragraph } from './types';

/**
 * À l'exécution, WebView est un forwardRef qui expose injectJavaScript, mais
 * ses types (v14) ne déclarent pas la prop `ref` : on la type ici.
 */
interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}
const TypedWebView = WebView as unknown as React.ComponentType<
  React.ComponentProps<typeof WebView> & { ref?: React.Ref<WebViewHandle> }
>;

export type PdfErrorCode = 'need_password' | 'wrong_password' | 'other';

export interface PdfError extends Error {
  name: 'PdfError';
  code: PdfErrorCode;
}

export function isPdfError(e: unknown): e is PdfError {
  return e instanceof Error && e.name === 'PdfError';
}

function makePdfError(code: PdfErrorCode, message: string): PdfError {
  const err = new Error(message) as PdfError;
  err.name = 'PdfError';
  err.code = code;
  return err;
}

export interface PdfExtractorHandle {
  /** Envoie le PDF à la WebView (à appeler avant extract). */
  load(bytes: Uint8Array): Promise<void>;
  /** Équivalent de extract_assembled_paragraphs(pdf_path, password, start_page). */
  extract(startPage: number, password?: string): Promise<Paragraph[]>;
}

interface Props {
  onProgress?: (page: number, total: number) => void;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => undefined); // évite les "unhandled rejection" si personne n'attend
  return { promise, resolve, reject };
}

// Multiple de 3 octets => chaque morceau base64 est valide indépendamment.
const CHUNK_BYTES = 3 * 65536;

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x2000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  }
  return btoa(bin);
}

export const PdfExtractor = forwardRef<PdfExtractorHandle, Props>(function PdfExtractor(
  { onProgress },
  ref,
) {
  const html = useMemo(buildPdfHtml, []);
  const webRef = useRef<WebViewHandle>(null);
  const [instance, setInstance] = useState(0);

  const ready = useRef(deferred<void>());
  const failed = useRef(false);
  const loaded = useRef<Deferred<void> | null>(null);
  const pending = useRef<Deferred<Paragraph[]> | null>(null);

  const run = useCallback((js: string) => {
    webRef.current?.injectJavaScript(`${js};true;`);
  }, []);

  const remount = useCallback(() => {
    failed.current = false;
    ready.current = deferred<void>();
    setInstance((i) => i + 1);
  }, []);

  const fail = useCallback((message: string) => {
    failed.current = true;
    const err = makePdfError('other', message);
    ready.current.reject(err);
    loaded.current?.reject(err);
    pending.current?.reject(err);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      async load(bytes) {
        if (failed.current) remount();
        await ready.current.promise;
        const done = deferred<void>();
        loaded.current = done;
        run('window.__rn_reset()');
        for (let off = 0; off < bytes.length; off += CHUNK_BYTES) {
          const b64 = toBase64(bytes.subarray(off, off + CHUNK_BYTES));
          run(`window.__rn_chunk(${JSON.stringify(b64)})`);
        }
        run('window.__rn_finish()');
        await done.promise;
      },
      extract(startPage, password) {
        const d = deferred<Paragraph[]>();
        pending.current = d;
        const opts = {
          startPage,
          password: password ?? null,
          topMargin: TOP_MARGIN,
          bottomMargin: BOTTOM_MARGIN,
        };
        run(`window.__rn_extract(${JSON.stringify(opts)})`);
        return d.promise;
      },
    }),
    [remount, run],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: any;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      switch (msg.type) {
        case 'ready':
          ready.current.resolve();
          break;
        case 'fatal':
          fail(msg.message);
          break;
        case 'loaded':
          loaded.current?.resolve();
          break;
        case 'progress':
          onProgress?.(msg.page, msg.total);
          break;
        case 'result':
          pending.current?.resolve(msg.paragraphs as Paragraph[]);
          break;
        case 'error':
          pending.current?.reject(makePdfError(msg.code, msg.message));
          break;
      }
    },
    [fail, onProgress],
  );

  return (
    <TypedWebView
      key={instance}
      ref={webRef}
      source={{ html }}
      originWhitelist={['*']}
      javaScriptEnabled
      onMessage={onMessage}
      onError={() => fail("Impossible de charger le lecteur PDF (pas de connexion Internet ?).")}
      onHttpError={() => fail('Impossible de charger le lecteur PDF.')}
      style={styles.hidden}
    />
  );
});

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' },
});
