/** Seul endroit où Math.random est autorisé : la génération reste déterministe. */
export function randomSeed(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += Math.floor(Math.random() * 36).toString(36);
  return s;
}
