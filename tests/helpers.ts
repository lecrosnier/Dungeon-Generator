import type { Level } from '../src/core/model';
import type { Point, Rect } from '../src/core/geometry';
import { Rng } from '../src/core/rng';
import { normalizeParams } from '../src/core/params';
import type { GenerationParams } from '../src/core/model';
import type { Retouches } from '../src/core/retouches';
import type { ExportContext } from '../src/export/pdf';
import type { RenderOptions } from '../src/render/options';
import { KindChooser } from '../src/gen/connectionKind';
import { growLayout, workAreaSide, type Draft } from '../src/gen/layout';

/** Plan intermédiaire (croissance seule) pour une seed et des réglages donnés. */
export function draftFor(seed: string, overrides: Partial<GenerationParams>): Draft {
  const params = normalizeParams({ seed, ...overrides });
  const rng = new Rng(seed).fork('layout');
  const planned = params.roomCount - 1 + Math.round(params.loopRate * params.roomCount);
  const target = params.corridorCount === 'auto' ? null : params.corridorCount;
  const kinds = new KindChooser(rng.fork('kinds'), params, planned, target);
  return growLayout(rng, params, workAreaSide(params.roomCount, params.bigRooms, params.bigRoomSize), kinds);
}

/** Choix des types en mode auto, indépendant de la croissance du plan `d`. */
export function kindsFor(d: Draft): KindChooser {
  return new KindChooser(new Rng('kinds'), normalizeParams({ seed: 'kinds' }), d.connections.length, null);
}

/** Niveau minimal construit à la main (salles rectangulaires, couloirs, portes). */
export function levelOf(rooms: Rect[], corridors: Point[][], doors: Point[]): Level {
  return {
    index: 0,
    bounds: { x: 0, y: 0, w: 100, h: 100 },
    rooms: rooms.map((rect, id) => ({ id, shape: { kind: 'rect' as const, rect }, role: 'normal' as const, depth: 0 })),
    corridors: corridors.map((cells, id) => ({ id, cells })),
    doors: doors.map((at, id) => ({ id, at, orientation: 'h' as const, kind: 'normal' as const })),
    connections: [],
  };
}

/** Contexte d'export d'un donjon à un seul niveau (rez-de-chaussée, sans escalier). */
export function singleExport(level: Level, params: GenerationParams, render: RenderOptions, retouches: Retouches): ExportContext {
  return { levels: [{ floor: 0, level, params, render, retouches, stairs: [] }], common: render };
}
