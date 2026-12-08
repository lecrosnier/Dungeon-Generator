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
