import { SPEC_COLOR_HEX, SPEC_PALETTE, SPEC_WIDTHS, type SpecFix, type SpecIcon, type SpecKind, type SpecStep, type SpecWidget } from '@chaos-club/shared-contracts';

/** How the kit looks in the browser: icons as emoji, kinds with a short hint. */

export const ICON_EMOJI: Record<SpecIcon, string> = {
  cat: '🐱',
  dog: '🐶',
  duck: '🦆',
  fish: '🐟',
  plant: '🪴',
  cactus: '🌵',
  coffee: '☕',
  pizza: '🍕',
  cake: '🎂',
  ghost: '👻',
  rocket: '🚀',
  crown: '👑',
  heart: '❤️',
  star: '⭐',
  bell: '🔔',
  moon: '🌙',
};

export const KIND_NAMES: Record<SpecKind, string> = {
  button: 'Button',
  toggle: 'Toggle',
  slider: 'Slider',
  text: 'Text',
  picture: 'Picture',
  counter: 'Counter',
};

export const STEP_TITLES: Record<SpecStep, { role: string; verb: string; icon: string }> = {
  spec: { role: 'PM', verb: 'wrote the spec', icon: '📝' },
  design: { role: 'Designer', verb: 'sketched it', icon: '✏️' },
  build: { role: 'Developer', verb: 'built it', icon: '🛠️' },
  qa: { role: 'QA', verb: 'fixed it', icon: '🔍' },
};

export const colourHex = (c: SpecWidget['color']) => SPEC_COLOR_HEX[c];
export const strokeColour = (c: number) => SPEC_PALETTE[c] ?? SPEC_PALETTE[0];
export const strokeWidth = (w: number) => SPEC_WIDTHS[w] ?? SPEC_WIDTHS[0];

/** An SVG path through a stroke's points. */
export function strokePath(p: readonly number[]): string {
  if (p.length < 2) return '';
  let d = `M${p[0]} ${p[1]}`;
  if (p.length === 2) return `${d} l0.1 0`;
  for (let i = 2; i < p.length; i += 2) d += ` L${p[i]} ${p[i + 1]}`;
  return d;
}

/** QA's fixes on a copy of the build, in order (the same rules as the host's). Bad fixes are skipped. */
export function applyFixesLocal(build: SpecWidget[], fixes: SpecFix[]): SpecWidget[] {
  let out = build.map((w) => ({ ...w }));
  for (const f of fixes) {
    const w = out[f.widget];
    if (!w) continue;
    if (f.type === 'kind') w.kind = f.value;
    else if (f.type === 'color') w.color = f.value;
    else if (f.type === 'icon') w.icon = f.value;
    else if (f.type === 'label') w.label = f.value;
    else if (f.type === 'remove') out = out.filter((_, i) => i !== f.widget);
    else {
      out = out.filter((_, i) => i !== f.widget);
      if (f.value === 'top') out.unshift(w);
      else out.push(w);
    }
  }
  return out;
}

/** A fix in words: "#2: colour → blue". */
export function fixText(f: SpecFix): string {
  const n = `#${f.widget + 1}`;
  if (f.type === 'remove') return `${n}: removed`;
  if (f.type === 'move') return `${n}: moved to the ${f.value}`;
  if (f.type === 'icon') return `${n}: icon → ${f.value ? `${ICON_EMOJI[f.value]} ${f.value}` : 'none'}`;
  if (f.type === 'label') return `${n}: label → "${f.value}"`;
  if (f.type === 'kind') return `${n}: now a ${f.value}`;
  return `${n}: colour → ${f.value}`;
}
