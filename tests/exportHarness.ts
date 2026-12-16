import { hashString } from '../src/core/rng';

/**
 * Faux jsPDF, DOMParser, Image, canvas et téléchargement pour exécuter les exports sous Node : chaque appel est noté
 * dans `log`, dont l'empreinte prouve qu'un export n'a pas changé (même suite d'appels, mêmes SVG dessinés).
 */
export const log: unknown[] = [];

export function resetLog(): void {
  log.length = 0;
}

export function logHash(): string {
  return hashString(JSON.stringify(log)).map((h) => h.toString(16).padStart(8, '0')).join('');
}

/** Faux document : note les appels de dessin ; `doc.svg` note le texte SVG de l'élément. */
export class FakePdf {
  private fontSize = 12;
  constructor(opts: unknown) {
    log.push(['new', opts]);
  }
  addFileToVFS(name: string) { log.push(['vfs', name]); }
  addFont(...a: unknown[]) { log.push(['addFont', ...a]); }
  addPage(...a: unknown[]) { log.push(['addPage', ...a]); }
  setFont(...a: unknown[]) { log.push(['setFont', ...a]); }
  setFontSize(n: number) { this.fontSize = n; log.push(['setFontSize', n]); }
  setTextColor(...a: unknown[]) { log.push(['setTextColor', ...a]); }
  setDrawColor(...a: unknown[]) { log.push(['setDrawColor', ...a]); }
  setFillColor(...a: unknown[]) { log.push(['setFillColor', ...a]); }
  setLineWidth(...a: unknown[]) { log.push(['setLineWidth', ...a]); }
  line(...a: unknown[]) { log.push(['line', ...a]); }
  triangle(...a: unknown[]) { log.push(['triangle', ...a]); }
  text(...a: unknown[]) { log.push(['text', ...a]); }
  /** Largeur approchée, déterministe : 0,5 em par caractère. */
  getTextWidth(s: string): number { return s.length * this.fontSize * 0.5 * 0.3528; }
  async svg(el: { text: string }, opts: unknown) { log.push(['svg', el.text, opts]); }
  output() { log.push(['output']); return new Blob(['pdf']); }
}

class FakeParser {
  parseFromString(text: string) {
    return { documentElement: { text, querySelectorAll: () => [] } };
  }
}

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(url: string) {
    log.push(['image', url]);
    setTimeout(() => this.onload?.());
  }
}

/** SVG des Blob passés à `URL.createObjectURL`, dans l'ordre. */
export const blobs: Blob[] = [];
/** Téléchargements (`<a download>` cliqués), dans l'ordre. */
export const downloads: string[] = [];

function fakeCanvas() {
  const c = {
    width: 0,
    height: 0,
    getContext: () => ({
      set fillStyle(v: string) { log.push(['fillStyle', v]); },
      fillRect: (...a: unknown[]) => log.push(['fillRect', ...a]),
      drawImage: (_img: unknown, ...a: unknown[]) => log.push(['drawImage', c.width, c.height, ...a]),
    }),
    toBlob: (cb: (b: Blob) => void) => cb(new Blob([`png ${c.width}x${c.height}`])),
  };
  return c;
}

export function installFakes(): void {
  const g = globalThis as Record<string, unknown>;
  g.DOMParser = FakeParser;
  g.Image = FakeImage;
  g.document = {
    createElement: (tag: string) => {
      if (tag === 'canvas') return fakeCanvas();
      const a = { href: '', download: '', style: {}, click: () => downloads.push(a.download), remove: () => {} };
      return a;
    },
    body: { appendChild: () => {} },
  };
  URL.createObjectURL = (b: Blob) => {
    blobs.push(b);
    return `blob:${blobs.length}`;
  };
  URL.revokeObjectURL = () => {};
}

/** Ajoute au journal le texte des Blob créés (SVG chargés comme images). */
export async function logBlobs(): Promise<void> {
  for (const b of blobs) log.push(['blob', await b.text()]);
  blobs.length = 0;
}
