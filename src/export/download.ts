/** Déclenche le téléchargement d'un Blob sous le nom donné. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Révocation différée : certains navigateurs lisent l'URL après le retour de click().
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Écart entre deux téléchargements d'une suite (ms) : les navigateurs refusent souvent des clics simultanés. */
export const DOWNLOAD_GAP_MS = 400;

/** Télécharge les fichiers l'un après l'autre (un par niveau), espacés de `DOWNLOAD_GAP_MS`. */
export async function downloadBlobs(files: readonly { blob: Blob; name: string }[]): Promise<void> {
  for (const [i, { blob, name }] of files.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, DOWNLOAD_GAP_MS));
    downloadBlob(blob, name);
  }
}
