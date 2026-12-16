/** Historique des états du donjon entier (liens de la pile, niveau affiché compris), le plus récent à la fin. */
export type DrawHistory = readonly string[];

const MAX_DRAWS = 20;

export function pushDraw(h: DrawHistory, query: string): DrawHistory {
  return [...h, query].slice(-MAX_DRAWS);
}

export function popDraw(h: DrawHistory): { history: DrawHistory; query: string } | null {
  if (h.length === 0) return null;
  return { history: h.slice(0, -1), query: h[h.length - 1]! };
}
