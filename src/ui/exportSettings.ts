import { PAPERS, type PaperId } from '../export/pages';
import { t } from '../i18n';

export type ExportKind = 'plan-mj' | 'grand-format' | 'salles' | 'vtt' | 'plan';
export const EXPORT_KINDS: readonly ExportKind[] = ['plan-mj', 'grand-format', 'salles', 'vtt', 'plan'];

export interface ExportSettings {
  kind: ExportKind;
  paper: PaperId;
  cellMm: number;
  maskRooms: boolean;
  pxPerCell: number;
  pngGrid: boolean;
}

export const DEFAULT_EXPORT: ExportSettings = {
  kind: 'plan-mj', paper: 'a4', cellMm: 25.4, maskRooms: true, pxPerCell: 100, pngGrid: false,
};

const FIELDS: Record<ExportKind, (keyof ExportSettings)[]> = {
  'plan-mj': ['paper'],
  'grand-format': ['paper', 'cellMm'],
  salles: ['paper', 'cellMm', 'maskRooms'],
  vtt: ['pxPerCell', 'pngGrid'],
  plan: [],
};

export function visibleExportFields(kind: ExportKind): (keyof ExportSettings)[] {
  return [...FIELDS[kind]];
}

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function normalizeExport(p: Partial<ExportSettings>): ExportSettings {
  const d = DEFAULT_EXPORT;
  return {
    kind: EXPORT_KINDS.includes(p.kind as ExportKind) ? (p.kind as ExportKind) : d.kind,
    paper: p.paper !== undefined && p.paper in PAPERS ? p.paper : d.paper,
    cellMm: clamp(p.cellMm, 10, 40, d.cellMm),
    maskRooms: p.maskRooms ?? d.maskRooms,
    pxPerCell: Math.round(clamp(p.pxPerCell, 20, 300, d.pxPerCell)),
    pngGrid: p.pngGrid ?? d.pngGrid,
  };
}

/** Valeur d'un champ numérique : vide (ou blanc) ⇒ `undefined`, pour que `normalizeExport` mette le défaut. */
export function numberField(value: string): number | undefined {
  return value.trim() === '' ? undefined : Number(value);
}

// png.ts est chargé à la demande : on reconnaît ses erreurs par leur nom plutôt que par `instanceof`.
const ERROR_KEYS = { CanvasTooLargeError: 'error.canvasTooLarge', ImageLoadError: 'error.imageLoad' } as const;

/** Message français affiché après un export échoué. */
export function exportErrorMessage(e: unknown): string {
  if (e instanceof Error && e.name in ERROR_KEYS) return t(ERROR_KEYS[e.name as keyof typeof ERROR_KEYS]);
  return t('error.export', { message: e instanceof Error ? e.message : String(e) });
}
