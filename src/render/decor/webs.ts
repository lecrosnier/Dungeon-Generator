import type { Cocoon, Strand, WebLayout } from '../../decor/webs';
import { f } from '../fmt';

/** Opacité du voile d'une nappe (encre du style). */
const WASH = 0.05;
/** Cocon : demi-axes (cases). */
const COCOON_RX = 0.17;
const COCOON_RY = 0.36;
/**
 * Épaisseurs des fils, en part du trait du décor du style (`decorStroke`, 0,06 case pour les styles encrés) :
 * orbe, ancrages, grands fils, liaisons, éventails, contour et bandes des cocons.
 */
const W = { orb: 0.47, anchor: 0.42, thread: 0.33, link: 0.22, fan: 0.3, cocoon: 0.5, band: 0.3 } as const;

/** Tracé `d` d'une liste de fils. */
function strandsD(strands: readonly Strand[]): string {
  let d = '';
  for (const s of strands) {
    d += s.length === 4
      ? `M${f(s[0]!)} ${f(s[1]!)}L${f(s[2]!)} ${f(s[3]!)}`
      : `M${f(s[0]!)} ${f(s[1]!)}Q${f(s[2]!)} ${f(s[3]!)} ${f(s[4]!)} ${f(s[5]!)}`;
  }
  return d;
}

/** Cocon : ellipse au papier cerclée d'encre, cinq bandes de soie en travers. */
function cocoonSvg(c: Cocoon, ink: string, paper: string, sw: number): string {
  let d = '';
  for (let k = -2; k <= 2; k++) {
    const yy = k * COCOON_RY * 0.32;
    const w = COCOON_RX * Math.sqrt(1 - (yy / COCOON_RY) ** 2);
    d += `M${f(-w)} ${f(yy - 0.04)}Q0 ${f(yy + 0.06)} ${f(w)} ${f(yy + 0.04)}`;
  }
  return `<g transform="translate(${f(c.x)} ${f(c.y)}) rotate(${f(c.angle)})">`
    + `<ellipse rx="${COCOON_RX}" ry="${COCOON_RY}" fill="${paper}" stroke="${ink}" stroke-width="${f(sw * W.cocoon)}"/>`
    + `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${f(sw * W.band)}"/></g>`;
}

/**
 * Calque des toiles d'araignées (spec §6.3) : voile des nappes, grands fils, liaisons, éventails, puis l'orbe du
 * repaire et ses ancrages (découpés aux cases du repaire, clip `webs-lair-clip`), puis les cocons. À l'encre et
 * au papier du style, épaisseurs proportionnelles à `stroke`. Chaîne vide s'il n'y a rien à dessiner. Le
 * découpage au sol est fait par le groupe appelant.
 */
export function websSvg(layout: WebLayout, ink: string, paper: string, stroke: number): string {
  const { lair, sheets } = layout;
  if (!lair && sheets.length === 0) return '';
  const line = (strands: readonly Strand[], w: number, opacity?: number) => {
    const d = strandsD(strands);
    return d ? `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${f(stroke * w)}"${opacity ? ` stroke-opacity="${opacity}"` : ''} stroke-linecap="round"/>` : '';
  };
  let wash = '';
  for (const s of sheets) for (const c of s.cells) wash += `M${c.x} ${c.y}h1v1h-1z`;
  let out = wash ? `<path d="${wash}" fill="${ink}" fill-opacity="${WASH}"/>` : '';
  out += line(sheets.flatMap((s) => s.threads), W.thread, 0.85);
  out += line(sheets.flatMap((s) => s.links), W.link, 0.7);
  out += line(sheets.flatMap((s) => s.fans.flatMap((w) => w.strands)), W.fan);
  if (lair) {
    let clip = '';
    for (const c of lair.cells) clip += `M${c.x} ${c.y}h1v1h-1z`;
    out += `<clipPath id="webs-lair-clip"><path d="${clip}"/></clipPath><g clip-path="url(#webs-lair-clip)">`
      + line(lair.orb, W.orb) + line(lair.anchors, W.anchor) + '</g>';
  }
  const cocoons = [...sheets.flatMap((s) => s.cocoons), ...(lair?.cocoons ?? [])];
  for (const c of cocoons) out += cocoonSvg(c, ink, paper, stroke);
  return out;
}
