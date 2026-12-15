/**
 * Script exécuté dans une WebView cachée avec pdf.js.
 *
 * EXTRACT_CORE est un port de `pdf_reader.py` (PyMuPDF) :
 *  - même fusion des paragraphes coupés par un saut de ligne ou de page
 *  - même gestion des mots coupés par un tiret
 *  - même filtre d'en-tête (top_margin) et de pied de page (bottom_margin)
 *  - mêmes arguments : mot de passe, page de départ
 *
 * Il est écrit en JavaScript pur (ES5) dans une chaîne, pour pouvoir être
 * exécuté tel quel dans la WebView et testé sous Node.
 * String.raw conserve les antislashs des expressions régulières.
 */
export const EXTRACT_CORE = String.raw`
var SENTENCE_END = /[.!?:»"]$/;

function buildLines(items, pageTop, pageHeight) {
  var lines = [];
  var cur = null;
  var breakNext = false;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (typeof it.str !== 'string') continue;
    if (it.str === '') {
      if (it.hasEOL) breakNext = true;
      continue;
    }
    var tr = it.transform;
    var x = tr[4];
    var y = tr[5] - pageTop;
    var h = it.height || Math.abs(tr[3]) || 1;
    var top = pageHeight - y - h;
    var bottom = pageHeight - y;
    var newLine = !cur || breakNext || Math.abs(y - cur.y) > Math.max(2, cur.h * 0.5);
    if (newLine) {
      cur = { text: '', x: x, y: y, h: h, top: top, bottom: bottom, endX: x };
      lines.push(cur);
    } else {
      var gap = x - cur.endX;
      if (gap > cur.h * 0.15 && cur.text && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) {
        cur.text += ' ';
      }
      if (top < cur.top) cur.top = top;
      if (bottom > cur.bottom) cur.bottom = bottom;
      if (h > cur.h) cur.h = h;
    }
    cur.text += it.str;
    cur.endX = x + (it.width || 0);
    breakNext = !!it.hasEOL;
  }
  return lines;
}

function buildBlocks(lines, splitOnIndent) {
  var blocks = [];
  var cur = null;
  var prev = null;
  for (var i = 0; i < lines.length; i++) {
    var ln = lines[i];
    if (!ln.text.trim()) continue;
    var startNew = !cur;
    if (cur && prev) {
      var gap = ln.top - prev.bottom;
      var jumpedBack = ln.top < prev.top - 1;
      var bigGap = gap > prev.h * 0.6;
      var indented = !!splitOnIndent && (ln.x - cur.x0) > ln.h * 0.8 && SENTENCE_END.test(prev.text.trim());
      startNew = jumpedBack || bigGap || indented;
    }
    if (startNew) {
      cur = { text: ln.text, top: ln.top, bottom: ln.bottom, x0: ln.x };
      blocks.push(cur);
    } else {
      cur.text += ' ' + ln.text;
      if (ln.bottom > cur.bottom) cur.bottom = ln.bottom;
      if (ln.x < cur.x0) cur.x0 = ln.x;
    }
    prev = ln;
  }
  return blocks;
}

function extractParagraphs(pdfjsLib, data, opts, onProgress) {
  var topMargin = opts.topMargin == null ? 50 : opts.topMargin;
  var bottomMargin = opts.bottomMargin == null ? 0 : opts.bottomMargin;
  var startIndex = Math.max(0, (opts.startPage || 1) - 1);
  var task = pdfjsLib.getDocument({
    data: data,
    password: opts.password || undefined,
    disableFontFace: true,
    isEvalSupported: false
  });
  return task.promise.then(function (doc) {
    var paragraphs = [];
    var total = doc.numPages;
    function processPage(p) {
      if (p >= total) {
        return doc.destroy().then(function () {
          return { paragraphs: paragraphs, numPages: total };
        });
      }
      return doc.getPage(p + 1).then(function (page) {
        var view = page.view;
        var pageHeight = view[3] - view[1];
        return page.getTextContent().then(function (content) {
          var pageNumber = p + 1;
          var blocks = buildBlocks(buildLines(content.items, view[1], pageHeight), opts.splitOnIndent);
          for (var b = 0; b < blocks.length; b++) {
            var block = blocks[b];
            if (block.top < topMargin || block.bottom > pageHeight - bottomMargin) continue;
            var clean = block.text.replace(/\s+/g, ' ').trim();
            if (!clean) continue;
            if (paragraphs.length) {
              var last = paragraphs[paragraphs.length - 1];
              if (!SENTENCE_END.test(last.text)) {
                if (last.text.charAt(last.text.length - 1) === '-') {
                  last.text = last.text.slice(0, -1) + clean;
                } else {
                  last.text = last.text + ' ' + clean;
                }
                last.endPage = pageNumber;
                continue;
              }
            }
            paragraphs.push({ startPage: pageNumber, endPage: pageNumber, text: clean });
          }
          if (onProgress) onProgress(pageNumber, total);
          return processPage(p + 1);
        });
      });
    }
    return processPage(startIndex);
  });
}
`;

const PDFJS_VERSION = '3.11.174';
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + PDFJS_VERSION;

/** Colle entre React Native et pdf.js (messages JSON via ReactNativeWebView). */
const WEBVIEW_GLUE = String.raw`
(function () {
  function post(o) { window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
  var parts = [];
  var pdfData = null;

  if (!window.pdfjsLib) {
    post({ type: 'fatal', message: "pdf.js n'a pas pu être chargé. Une connexion Internet est nécessaire au premier lancement." });
    return;
  }
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = '${CDN}/pdf.worker.min.js';

  window.__rn_reset = function () { parts = []; pdfData = null; };
  window.__rn_chunk = function (b64) {
    var bin = atob(b64);
    var u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    parts.push(u);
  };
  window.__rn_finish = function () {
    var n = 0, i;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var all = new Uint8Array(n), o = 0;
    for (i = 0; i < parts.length; i++) { all.set(parts[i], o); o += parts[i].length; }
    pdfData = all; parts = [];
    post({ type: 'loaded', bytes: n });
  };
  window.__rn_extract = function (opts) {
    if (!pdfData) { post({ type: 'error', code: 'other', message: 'Aucun PDF chargé.' }); return; }
    extractParagraphs(window.pdfjsLib, pdfData.slice(), opts, function (page, total) {
      post({ type: 'progress', page: page, total: total });
    }).then(function (r) {
      post({ type: 'result', paragraphs: r.paragraphs });
    }).catch(function (e) {
      if (e && e.name === 'PasswordException') {
        post({ type: 'error', code: e.code === 2 ? 'wrong_password' : 'need_password', message: 'Mot de passe requis.' });
      } else {
        post({ type: 'error', code: 'other', message: String((e && e.message) || e) });
      }
    });
  };
  post({ type: 'ready' });
})();
`;

export function buildPdfHtml(): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"></head><body>' +
    '<script src="' + CDN + '/pdf.min.js"></script>' +
    '<script>' + EXTRACT_CORE + WEBVIEW_GLUE + '</script>' +
    '</body></html>'
  );
}
