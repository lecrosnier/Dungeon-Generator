import type { GenerationParams } from '../core/model';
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

export function applyPlacePreset(params: GenerationParams, theme: ThemeId | 'none'): GenerationParams {
  return theme === 'none' ? params : { ...params, ...PLACE_PLAN_PRESETS[theme] };
}
