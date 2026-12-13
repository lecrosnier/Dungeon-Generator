import type { Door, DoorKind, DoorMix, Level } from '../core/model';
import type { Rng } from '../core/rng';

/**
 * Tire le type de chaque porte intérieure (§7.2), après le plan, sur un flux dédié.
 *
 * Nombre visé par type : round(p % × nombre de portes intérieures) ; la porte extérieure reste normale, une
 * porte au type imposé par le plan (`forced`, pièce secrète) garde ce type et n'entre pas dans le compte.
 * Ordre d'attribution : les secrètes d'abord, parmi les seules portes des connexions de boucle (les deux
 * portes d'un couloir de boucle sont éligibles, tirées indépendamment) ; puis verrouillées, herses et
 * arches, dans cet ordre, parmi les portes restantes (si les arrondis dépassent le total, les derniers
 * types servis reçoivent moins). Le reste est normal. Sans aucun pourcentage, le niveau est rendu tel quel
 * et le flux n'est pas consommé.
 */
export function assignDoorKinds(
  level: Level,
  mix: DoorMix,
  rng: Rng,
): { level: Level; secretShort: { placed: number; requested: number } | null } {
  if (mix.locked + mix.secret + mix.portcullis + mix.arch === 0) return { level, secretShort: null };
  const interior = level.doors.filter((d) => !d.outside && !d.forced).map((d) => d.id);
  const n = interior.length;
  const want = (pct: number): number => Math.round((pct * n) / 100);

  const loopDoors = new Set<number>();
  for (const c of level.connections) {
    if (!c.isLoop) continue;
    if (c.via.kind === 'direct' || c.via.kind === 'gallery') loopDoors.add(c.via.door);
    else if (c.via.kind === 'corridor') for (const id of c.via.doors) loopDoors.add(id);
  }
  const kindById = new Map<number, DoorKind>();
  const requested = want(mix.secret);
  const secrets = rng.shuffle(interior.filter((id) => loopDoors.has(id))).slice(0, requested);
  for (const id of secrets) kindById.set(id, 'secret');

  const rest = rng.shuffle(interior.filter((id) => !kindById.has(id)));
  let i = 0;
  for (const [kind, pct] of [['locked', mix.locked], ['portcullis', mix.portcullis], ['arch', mix.arch]] as const) {
    for (let k = want(pct); k > 0 && i < rest.length; k--) kindById.set(rest[i++] as number, kind);
  }

  const doors: Door[] = level.doors.map((d) => {
    const kind = kindById.get(d.id);
    return kind ? { ...d, kind } : d;
  });
  return {
    level: { ...level, doors },
    secretShort: secrets.length < requested ? { placed: secrets.length, requested } : null,
  };
}
