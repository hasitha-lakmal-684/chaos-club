import { CREATURE_PALETTE, CREATURE_RULES, CREATURE_WIDTHS, type CreaturePart, type CreatureStroke } from '@chaos-club/shared-contracts';

/**
 * Where each part's square frame sits on the creature (figure units; the figure's viewBox is
 * FIGURE_W x FIGURE_H). Parts are drawn back to front in PAINT_ORDER, so arms and wings tuck
 * behind the body and the head sits on top of it.
 */
export const FRAME = CREATURE_RULES.frame;
export const FIGURE_W = 900;
export const FIGURE_H = 1060;

export interface PartPlace {
  x: number;
  y: number;
  scale: number;
}

export const LAYOUT: Record<CreaturePart, PartPlace> = {
  // Frames overlap by about a third: people leave margins, and the parts should still touch.
  wings: { x: 120, y: 180, scale: 2.2 },
  arms: { x: 180, y: 320, scale: 1.8 },
  tail: { x: 510, y: 400, scale: 1.1 },
  legs: { x: 300, y: 540, scale: 1.0 },
  feet: { x: 337, y: 770, scale: 0.75 },
  body: { x: 300, y: 330, scale: 1.0 },
  head: { x: 315, y: 150, scale: 0.9 },
  crest: { x: 360, y: 30, scale: 0.6 },
};

/** The figure's viewBox, cropped to the parts this crew has (with a little room around them). */
export function figureBox(parts: CreaturePart[], pad = 24): string {
  if (!parts.length) return `0 0 ${FIGURE_W} ${FIGURE_H}`;
  const rects = parts.map((p) => LAYOUT[p]).map((l) => [l.x, l.y, l.x + FRAME * l.scale, l.y + FRAME * l.scale] as const);
  const x0 = Math.min(...rects.map((r) => r[0])) - pad;
  const y0 = Math.min(...rects.map((r) => r[1])) - pad;
  const x1 = Math.max(...rects.map((r) => r[2])) + pad;
  const y1 = Math.max(...rects.map((r) => r[3])) + pad;
  return `${x0} ${y0} ${x1 - x0} ${y1 - y0}`;
}

export const PAINT_ORDER: CreaturePart[] = ['wings', 'arms', 'tail', 'legs', 'feet', 'body', 'head', 'crest'];

export const PART_NAMES: Record<CreaturePart, string> = {
  head: 'head',
  body: 'body',
  legs: 'legs',
  tail: 'tail',
  arms: 'arms',
  wings: 'wings',
  crest: 'crest (horns, hat or hair)',
  feet: 'feet',
};

/** What to draw, in a few words, shown with the canvas. */
export const PART_HINTS: Record<CreaturePart, string> = {
  head: 'The neck joins the body at the bottom middle.',
  body: 'The head sits on top, the legs hang below.',
  legs: 'They hang from the bottom of the body (the top of your frame).',
  tail: 'It grows out of the body (the ghost on the left).',
  arms: 'Both arms: the body is the ghost in the middle.',
  wings: 'Both wings, behind the body (the ghost in the middle).',
  crest: 'It sits on top of the head (the bottom of your frame).',
  feet: 'Under the legs (the top of your frame).',
};

export function placeTransform(part: CreaturePart): string {
  const p = LAYOUT[part];
  return `translate(${p.x} ${p.y}) scale(${p.scale})`;
}

/** An SVG path for one stroke. A single point becomes a dot (round caps). */
export function strokePath(p: readonly number[]): string {
  if (p.length < 2) return '';
  let d = `M${p[0]} ${p[1]}`;
  if (p.length === 2) return `${d}l0.01 0`;
  for (let i = 2; i < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
  return d;
}

export function strokeColour(s: CreatureStroke): string {
  return CREATURE_PALETTE[s.c] ?? CREATURE_PALETTE[0];
}

export function strokeWidth(s: CreatureStroke): number {
  return CREATURE_WIDTHS[s.w] ?? CREATURE_WIDTHS[0];
}

/** A rough outline of each part in its own frame, for the ghost guides on the canvas. */
const GHOSTS: Record<CreaturePart, string> = {
  head: 'M150 40a110 110 0 1 1 -0.1 0z',
  body: 'M150 10c80 0 120 60 120 140s-40 140-120 140S30 230 30 150 70 10 150 10z',
  legs: 'M95 0h40v270h-40zM165 0h40v270h-40z',
  tail: 'M0 150C80 150 120 60 280 40',
  arms: 'M10 40h50v190h-50zM240 40h50v190h-50z',
  wings: 'M20 60c60 0 110 40 120 90-60 30-100 70-120 120zM280 60c-60 0-110 40-120 90 60 30 100 70 120 120z',
  crest: 'M60 280l30-120 30 120 30-160 30 160 30-120 30 120z',
  feet: 'M40 120h100v60h-100zM160 120h100v60h-100z',
};

/**
 * The other parts' outlines in `part`'s own frame (so you can see where your part joins them),
 * as SVG transforms + paths.
 */
export function ghostsFor(part: CreaturePart, crew: CreaturePart[]): { part: CreaturePart; transform: string; d: string }[] {
  const me = LAYOUT[part];
  return crew
    .filter((q) => q !== part)
    .map((q) => {
      const o = LAYOUT[q];
      const s = o.scale / me.scale;
      return { part: q, transform: `translate(${(o.x - me.x) / me.scale} ${(o.y - me.y) / me.scale}) scale(${s})`, d: GHOSTS[q] };
    });
}
