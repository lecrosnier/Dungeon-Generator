import { CAVE_MODES, type GenerationParams } from '../core/model';
import type { Side } from '../core/geometry';
import type { ThemeId } from '../decor/ids';

/** Les sept réglages de forme du plan qu'un lieu écrase (spec refonte UI §5). */
export type PlanPreset = Pick<
  GenerationParams,
  'roomShapes' | 'symmetric' | 'footprint' | 'roundRooms' | 'bigRooms' | 'bigRoomSize' | 'connectionPreference'
>;

const preset = (p: Partial<PlanPreset>): PlanPreset => ({
  roomShapes: 'rect', symmetric: false, footprint: 'auto', roundRooms: 'auto', bigRooms: 0, bigRoomSize: 'large', connectionPreference: 'corridor', ...p,
});

export const PLACE_PLAN_PRESETS: Record<ThemeId, PlanPreset> = {
  flotilla: preset({ bigRooms: 2 }),
  castle: preset({ symmetric: true }),
  temple: preset({ roomShapes: 'varied', symmetric: true, footprint: 't' }),
  elven: preset({ roomShapes: 'varied', symmetric: true }),
  crypt: preset({ roomShapes: 'varied', symmetric: true, footprint: 'cross' }),
  dwarf: preset({}),
  sewer: preset({}),
  wizard: preset({ roomShapes: 'varied', roundRooms: 3 }),
  mine: preset({ roomShapes: 'mixed' }),
  goblin: preset({ roomShapes: 'mixed' }),
  dragon: preset({ roomShapes: 'caves', bigRooms: 1, bigRoomSize: 'xlarge' }),
  cave: preset({ roomShapes: 'cavern' }),
};

/**
 * Niveau réglé par le panneau (spec multi-niveaux §6.3, §10) : étage relatif, contour figé (menu Emprise masqué),
 * plusieurs niveaux. La case Symétrique n'est jamais verrouillée : un étage suit son propre réglage (choix B).
 */
export interface PanelLevel {
  floor: number;
  contourFrozen: boolean;
  multiLevel: boolean;
  /** Côté d'entrée du contour figé du rez-de-chaussée, quand il en porte un : Entrée n'agit plus. */
  frozenSide?: Side;
}

/** Rez-de-chaussée d'un donjon à un seul niveau : aucune règle de niveau. */
export const SINGLE_LEVEL: PanelLevel = { floor: 0, contourFrozen: false, multiLevel: false };

/** Réglages ramenés aux règles du niveau : un étage n'est jamais en grottes (→ Variées). */
export function levelParams(params: GenerationParams, level: PanelLevel): GenerationParams {
  const cave = level.floor > 0 && CAVE_MODES.has(params.roomShapes);
  return cave ? { ...params, roomShapes: 'varied' } : params;
}

export function applyPlacePreset(params: GenerationParams, theme: ThemeId | 'none', level: PanelLevel = SINGLE_LEVEL): GenerationParams {
  return theme === 'none' ? params : levelParams({ ...params, ...PLACE_PLAN_PRESETS[theme] }, level);
}
