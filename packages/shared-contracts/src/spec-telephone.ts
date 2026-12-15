import { z } from 'zod';

/**
 * Spec Telephone (docs/spec-telephone-plan.md). A client's request for each screen of their app
 * goes PM -> Designer -> Developer -> QA, each step seeing only the one before. The requirements
 * are content; whether a build meets them is decided by the game alone.
 */

export const SPEC_RULES = {
  sprints: 3,
  kickoffMs: 30_000,
  specMs: 75_000,
  designMs: 90_000,
  buildMs: 120_000,
  qaMs: 45_000,
  demoScreenMs: 25_000,
  retroMs: 45_000,
  specMaxChars: 200,
  /** Retro boosts. */
  specBoostChars: 400,
  specBoostMs: 15_000,
  designBoostMs: 30_000,
  buildBoostMs: 30_000,
  qaFixes: 2,
  qaBoostFixes: 3,
  maxWidgets: 6,
  labelMaxChars: 20,
  /** Requirements per screen in sprint 1; each later sprint adds one and changes one. */
  firstRequirements: 3,
  /** The sketch: a phone-shaped frame (width x height units). */
  frameW: 240,
  frameH: 420,
  maxStrokes: 150,
  maxPoints: 2_400,
  /** Each widget nobody asked for adds this many requirements to a screen's total. */
  creepWeight: 0.5,
  /** Screen score bands for the client's reaction. */
  delighted: 0.9,
  fine: 0.6,
  /** Stars from the average of the sprints' moods (0..1). */
  stars: [0.55, 0.75, 0.9],
  /** Built-in clients have a screen for the biggest crew. */
  maxScreens: 8,
  /** How long the team waits for the host's AI to write the client before a built-in one (S4). */
  clientWaitMs: 90_000,
} as const;

export const SPEC_KINDS = ['button', 'toggle', 'slider', 'text', 'picture', 'counter'] as const;
export const SpecKind = z.enum(SPEC_KINDS);
export type SpecKind = z.infer<typeof SpecKind>;

export const SPEC_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;
export const SpecColor = z.enum(SPEC_COLORS);
export type SpecColor = z.infer<typeof SpecColor>;

/** How each kit colour looks (the same on the Designer's palette and in a rendered build). */
export const SPEC_COLOR_HEX: Record<SpecColor, string> = {
  red: '#d93f3f',
  orange: '#ef7d22',
  yellow: '#f2c12e',
  green: '#3d9a50',
  blue: '#3567d6',
  purple: '#8a4fc4',
};

export const SPEC_ICONS = ['cat', 'dog', 'duck', 'fish', 'plant', 'cactus', 'coffee', 'pizza', 'cake', 'ghost', 'rocket', 'crown', 'heart', 'star', 'bell', 'moon'] as const;
export const SpecIcon = z.enum(SPEC_ICONS);
export type SpecIcon = z.infer<typeof SpecIcon>;

export const SPEC_WHERE = ['top', 'bottom'] as const;
export const SpecWhere = z.enum(SPEC_WHERE);
export type SpecWhere = z.infer<typeof SpecWhere>;

/** The Designer's palette: ink, the six kit colours, and paper (the rubber). */
export const SPEC_PALETTE = ['#1f2430', ...SPEC_COLORS.map((c) => SPEC_COLOR_HEX[c]), '#fbf7ee'] as const;
export const SPEC_WIDTHS = [4, 12] as const;

/** Words a client line may use for each kind (the first is the kit's own name). */
export const SPEC_KIND_WORDS: Record<SpecKind, readonly string[]> = {
  button: ['button'],
  toggle: ['toggle', 'switch'],
  slider: ['slider'],
  text: ['text', 'heading', 'headline', 'title', 'sign'],
  picture: ['picture', 'image', 'photo', 'illustration'],
  counter: ['counter', 'number', 'tally'],
};

export const SPEC_STEPS = ['spec', 'design', 'build', 'qa'] as const;
export type SpecStep = (typeof SPEC_STEPS)[number];
export const SPEC_ROLE_NAMES: Record<SpecStep, string> = { spec: 'PM', design: 'Designer', build: 'Developer', qa: 'QA' };

export const SPEC_RETROS = ['whiteboard', 'pairing', 'qa', 'specs'] as const;
export const SpecRetro = z.enum(SPEC_RETROS);
export type SpecRetro = z.infer<typeof SpecRetro>;
export const SPEC_RETRO_TEXT: Record<SpecRetro, { title: string; effect: string }> = {
  whiteboard: { title: 'More whiteboard time', effect: 'Designers get 30 s more' },
  pairing: { title: 'Pair programming', effect: 'Developers get 30 s more' },
  qa: { title: 'An extra QA fix', effect: 'QA can make 3 fixes' },
  specs: { title: 'Longer specs', effect: 'PMs get 15 s more and 400 characters' },
};

// ---------------------------------------------------------------------------
// Plain text and drawings
// ---------------------------------------------------------------------------

const MARKUP = /[<>{}]|https?:\/\/|www\./i;
const plain = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'Plain text only');
/** Template text: like plain, but {placeholders} are allowed. */
const template = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !/[<>]|https?:\/\/|www\./i.test(s), 'Plain text only');

export const SpecLabel = plain(1, SPEC_RULES.labelMaxChars);

export const SpecStroke = z
  .object({
    c: z.number().int().min(0).max(SPEC_PALETTE.length - 1),
    w: z.number().int().min(0).max(SPEC_WIDTHS.length - 1),
    /** Flat x,y pairs inside the phone frame. */
    p: z
      .array(z.number().int().min(0).max(Math.max(SPEC_RULES.frameW, SPEC_RULES.frameH)))
      .min(2)
      .max(SPEC_RULES.maxPoints * 2)
      .refine((p) => p.length % 2 === 0, 'Points come in x,y pairs')
      .refine((p) => p.every((v, i) => v <= (i % 2 === 0 ? SPEC_RULES.frameW : SPEC_RULES.frameH)), 'Points must be inside the frame'),
  })
  .strict();
export type SpecStroke = z.infer<typeof SpecStroke>;

export const SpecSketch = z
  .array(SpecStroke)
  .max(SPEC_RULES.maxStrokes)
  .refine((d) => d.reduce((n, s) => n + s.p.length / 2, 0) <= SPEC_RULES.maxPoints, `At most ${SPEC_RULES.maxPoints} points`);
export type SpecSketch = z.infer<typeof SpecSketch>;

/** One widget of a build, top to bottom. An empty label shows no text. */
export const SpecWidget = z
  .object({
    kind: SpecKind,
    color: SpecColor,
    icon: SpecIcon.nullable(),
    label: z
      .string()
      .trim()
      .max(SPEC_RULES.labelMaxChars)
      .refine((s) => !MARKUP.test(s), 'Plain text only'),
  })
  .strict();
export type SpecWidget = z.infer<typeof SpecWidget>;

export const SpecBuild = z.array(SpecWidget).max(SPEC_RULES.maxWidgets);
export type SpecBuild = z.infer<typeof SpecBuild>;

/** One QA fix, applied in order to the Developer's build. */
export const SpecFix = z.discriminatedUnion('type', [
  z.object({ type: z.literal('kind'), widget: z.number().int().min(0).max(SPEC_RULES.maxWidgets - 1), value: SpecKind }).strict(),
  z.object({ type: z.literal('color'), widget: z.number().int().min(0).max(SPEC_RULES.maxWidgets - 1), value: SpecColor }).strict(),
  z.object({ type: z.literal('icon'), widget: z.number().int().min(0).max(SPEC_RULES.maxWidgets - 1), value: SpecIcon.nullable() }).strict(),
  z.object({ type: z.literal('label'), widget: z.number().int().min(0).max(SPEC_RULES.maxWidgets - 1), value: SpecWidget.shape.label }).strict(),
  z.object({ type: z.literal('move'), widget: z.number().int().min(0).max(SPEC_RULES.maxWidgets - 1), value: SpecWhere }).strict(),
  z.object({ type: z.literal('remove'), widget: z.number().int().min(0).max(SPEC_RULES.maxWidgets - 1) }).strict(),
]);
export type SpecFix = z.infer<typeof SpecFix>;

// ---------------------------------------------------------------------------
// Requirements and the client (built-in JSON, or written by the host's AI)
// ---------------------------------------------------------------------------

/** What the client wants: a kind plus some extras. Content only; the game scores against it. */
export const SpecRequirementShape = z
  .object({
    kind: SpecKind,
    color: SpecColor.optional(),
    icon: SpecIcon.optional(),
    label: SpecLabel.optional(),
    where: SpecWhere.optional(),
  })
  .strict();
export type SpecRequirementShape = z.infer<typeof SpecRequirementShape>;

export const SpecRequirementLine = SpecRequirementShape.extend({
  /** One sentence in the client's voice that names every attribute. */
  line: plain(10, 220),
}).strict();
export type SpecRequirementLine = z.infer<typeof SpecRequirementLine>;

export const SpecScreenBrief = z
  .object({
    title: plain(3, 40),
    /** The first sentence of the request ("The check-in screen is where it all begins."). */
    opener: plain(5, 200),
    requirements: z.array(SpecRequirementLine).length(SPEC_RULES.firstRequirements),
    /** A red herring: something the client says that isn't a requirement. */
    aside: plain(5, 200).optional(),
    /** Spare labels for the features the client adds in later sprints. */
    labels: z.array(SpecLabel).min(4).max(6),
  })
  .strict();
export type SpecScreenBrief = z.infer<typeof SpecScreenBrief>;

const Lines = (min: number) => z.array(template(8, 220)).min(min).max(6);

export const SpecVoice = z
  .object({
    /** About an unmet requirement: {req} is it in plain words. */
    nags: Lines(3),
    /** A requirement changes: {old} and {new}. */
    changes: Lines(3),
    /** A new feature: {req}. */
    additions: Lines(3),
    /** At the demo, per screen. */
    reactions: z.object({ delighted: Lines(2), fine: Lines(2), upset: Lines(2) }).strict(),
    /** The email at the start of sprints 2 and 3, by the last demo's mood. */
    emails: z.object({ delighted: template(20, 400), fine: template(20, 400), upset: template(20, 400) }).strict(),
    /** The closing letter. */
    renewed: template(20, 500),
    fired: template(20, 500),
  })
  .strict();
export type SpecVoice = z.infer<typeof SpecVoice>;

export const SpecClient = z
  .object({
    company: plain(3, 60),
    /** Name and title, e.g. "Gwendolyn Marsh, Proprietor". */
    contact: plain(3, 60),
    app: plain(2, 40),
    pitch: plain(10, 240),
    /** The kickoff email everyone reads. */
    intro: plain(40, 600),
    screens: z.array(SpecScreenBrief).min(1).max(SPEC_RULES.maxScreens),
    voice: SpecVoice,
  })
  .strict();
export type SpecClient = z.infer<typeof SpecClient>;

/** The attributes a requirement has besides its kind. */
export function extrasOf(r: SpecRequirementShape): ('color' | 'icon' | 'label' | 'where')[] {
  return (['color', 'icon', 'label', 'where'] as const).filter((k) => r[k] !== undefined);
}

/** A requirement in plain words: 'a purple button with a ghost on it that says "Boo", at the top'. */
export function describeRequirement(r: SpecRequirementShape): string {
  const article = /^[aeiou]/.test(r.color ?? r.kind) ? 'an' : 'a';
  const colour = r.color ? `${r.color} ` : '';
  const head =
    r.kind === 'picture' && r.icon
      ? `${article} ${colour}picture of a ${r.icon}`
      : r.kind === 'text'
        ? `a line of ${colour}text`
        : `${article} ${colour}${r.kind}`;
  const icon = r.icon && r.kind !== 'picture' ? ` with a ${r.icon} on it` : '';
  const label = r.label ? ` that says "${r.label}"` : '';
  const where = r.where ? `, at the ${r.where}` : '';
  return `${head}${icon}${label}${where}`;
}

/** Whether a client line names every attribute of its requirement. Empty = fine. */
export function lineProblems(r: SpecRequirementShape, line: string): string[] {
  const text = line.toLowerCase();
  const word = (w: string) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(e?s)?\\b`, 'i').test(text);
  const problems: string[] = [];
  if (!SPEC_KIND_WORDS[r.kind].some(word)) problems.push(`doesn't say "${r.kind}"`);
  if (r.color && !word(r.color)) problems.push(`doesn't say "${r.color}"`);
  if (r.icon && !word(r.icon)) problems.push(`doesn't say "${r.icon}"`);
  if (r.label && !text.includes(r.label.toLowerCase())) problems.push(`doesn't quote the label "${r.label}"`);
  if (r.where && !word(r.where)) problems.push(`doesn't say "${r.where}"`);
  return problems;
}

/** Rules beyond the shape. Empty = fine. */
export function clientProblems(c: SpecClient): string[] {
  const problems: string[] = [];
  const titles = c.screens.map((s) => s.title.toLowerCase());
  if (new Set(titles).size !== titles.length) problems.push('screen titles must be unique');
  c.screens.forEach((s, i) => {
    const at = `screen ${i + 1} (${s.title})`;
    for (const [j, r] of s.requirements.entries()) {
      if (extrasOf(r).length !== 2) problems.push(`${at}, requirement ${j + 1}: needs exactly two of colour, icon, label and position`);
      for (const p of lineProblems(r, r.line)) problems.push(`${at}, requirement ${j + 1}: the line ${p}`);
    }
    for (const where of SPEC_WHERE) {
      if (s.requirements.filter((r) => r.where === where).length > 1) problems.push(`${at}: only one requirement can be at the ${where}`);
    }
    const labels = s.requirements.flatMap((r) => (r.label ? [r.label.toLowerCase()] : []));
    if (new Set(labels).size !== labels.length) problems.push(`${at}: labels must be unique`);
    const spare = s.labels.map((l) => l.toLowerCase());
    if (new Set(spare).size !== spare.length || spare.some((l) => labels.includes(l))) problems.push(`${at}: spare labels must be unique and unused`);
  });
  const v = c.voice;
  if (!v.nags.every((l) => l.includes('{req}'))) problems.push('every nag line needs {req}');
  if (!v.additions.every((l) => l.includes('{req}'))) problems.push('every new-feature line needs {req}');
  if (!v.changes.every((l) => l.includes('{old}') && l.includes('{new}'))) problems.push('every change line needs {old} and {new}');
  return problems;
}

// ---------------------------------------------------------------------------
// Player actions. Every action carries an id so a retry is never applied twice.
// ---------------------------------------------------------------------------

const Sprint = z.number().int().min(1).max(SPEC_RULES.sprints);
const Screen = z.number().int().min(0).max(SPEC_RULES.maxScreens - 1);

export const SpecAction = z.discriminatedUnion('type', [
  /** Kickoff: I've read the email. */
  z.object({ type: z.literal('ready'), actionId: z.string().uuid(), sprint: Sprint }).strict(),
  /** PM: the spec for your screen (an empty spec is allowed). */
  z.object({ type: z.literal('spec'), actionId: z.string().uuid(), sprint: Sprint, screen: Screen, text: z.string().trim().max(SPEC_RULES.specBoostChars) }).strict(),
  /** Designer: the sketch. */
  z.object({ type: z.literal('sketch'), actionId: z.string().uuid(), sprint: Sprint, screen: Screen, strokes: SpecSketch }).strict(),
  /** Developer: the whole screen, top to bottom. */
  z.object({ type: z.literal('build'), actionId: z.string().uuid(), sprint: Sprint, screen: Screen, widgets: SpecBuild }).strict(),
  /** QA: the fixes, in order (none is fine). */
  z.object({ type: z.literal('fix'), actionId: z.string().uuid(), sprint: Sprint, screen: Screen, fixes: z.array(SpecFix).max(SPEC_RULES.qaBoostFixes) }).strict(),
  /** Demo: on to the next screen (the screen being shown, so a double click moves only once). */
  z.object({ type: z.literal('next'), actionId: z.string().uuid(), sprint: Sprint, screen: Screen }).strict(),
  /** Retro: your vote (change it any time until the vote closes). */
  z.object({ type: z.literal('vote'), actionId: z.string().uuid(), sprint: Sprint, option: SpecRetro }).strict(),
  /** The game's creator hides a sketch at the demo. */
  z.object({ type: z.literal('veil'), actionId: z.string().uuid(), sprint: Sprint, screen: Screen }).strict(),
  /** The game's creator stops waiting for the host's AI: a built-in client comes in. */
  z.object({ type: z.literal('skip'), actionId: z.string().uuid(), sprint: Sprint }).strict(),
]);
export type SpecAction = z.infer<typeof SpecAction>;

// ---------------------------------------------------------------------------
// The host's AI: the client's lines for sprints 2 and 3 (task 'spec-sprint'). The game plans
// what changes; the AI only words it. Each line is checked against its requirement, and one that
// fails is replaced by the template line.
// ---------------------------------------------------------------------------

export const SpecAiSprint = z
  .object({
    /** The client's email at the next sprint's kickoff, about the demo they just saw. */
    email: plain(20, 400),
    /** One line per item in the context: {screen, req} as given there. */
    lines: z
      .array(z.object({ screen: Screen, req: z.number().int().min(1).max(999), line: plain(10, 220) }).strict())
      .max(SPEC_RULES.maxScreens * 6),
  })
  .strict();
export type SpecAiSprint = z.infer<typeof SpecAiSprint>;

// ---------------------------------------------------------------------------
// Views. SpecView is safe for everyone; the private view holds your current job.
// ---------------------------------------------------------------------------

/** 'client': waiting for the client (the host's AI writing it). */
export type SpecPhase = 'client' | 'kickoff' | SpecStep | 'demo' | 'retro' | 'done';
export type SpecMood = 'delighted' | 'fine' | 'upset';

/** One requirement as scored at a demo: which attributes the paired widget matched. */
export interface SpecCheck {
  text: string;
  kind: SpecKind;
  /** The attributes this requirement has (kind first) and whether each matched. */
  matched: { attr: 'kind' | 'color' | 'icon' | 'label' | 'where'; ok: boolean }[];
  /** Index of the paired widget in the final build, or null. */
  widget: number | null;
  met: boolean;
  /** 'new' this sprint, 'changed' this sprint, or carried from before. */
  status: 'new' | 'changed' | 'carried';
}

export interface SpecChainLink {
  step: SpecStep;
  userId: string;
  name: string;
}

/** One screen's whole chain in one sprint, once demoed. */
export interface SpecReveal {
  screen: number;
  title: string;
  sprint: number;
  chain: SpecChainLink[];
  request: string;
  spec: string;
  sketch: SpecStroke[] | null;
  /** The screen before this sprint (sprint 2 on). */
  before: SpecWidget[];
  built: SpecWidget[];
  fixes: SpecFix[];
  final: SpecWidget[];
  checks: SpecCheck[];
  /** Score before and after QA (0..1). */
  scoreBeforeQa: number;
  score: number;
  creep: number;
  mood: SpecMood;
  reaction: string;
  veiled: boolean;
}

export interface SpecScreenView {
  index: number;
  title: string;
  /** Who works on it in each step of the current sprint. */
  chain: SpecChainLink[];
  /** Handed in for the current step. */
  done: boolean;
}

export interface SpecAward {
  title: string;
  text: string;
  /** Who it goes to (names), if people. */
  names: string[];
}

export interface SpecView {
  kind: 'spec-telephone';
  gameId: string;
  version: number;
  serverNow: number;
  phase: SpecPhase;
  sprint: number;
  sprints: number;
  deadline: number | null;
  client: { company: string; contact: string; app: string; pitch: string } | null;
  source: 'ai' | 'library' | null;
  aiSeat: string | null;
  writing: boolean;
  /** This sprint's client notes and email came from the host's AI (sprints 2 and 3). */
  aiLines: boolean;
  /** The kickoff email (sprint 1: the intro; later: the client's mood after the last demo). */
  email: string | null;
  players: { userId: string; displayName: string }[];
  screens: SpecScreenView[];
  /** Kickoff: who is ready. */
  ready: string[];
  /** This sprint's boost from the last retro. */
  boost: SpecRetro | null;
  /** Demo: which screen is showing (0-based) and the reveals so far this sprint. */
  demo: { index: number; of: number } | null;
  reveals: SpecReveal[];
  /** Earlier sprints, every screen. */
  history: { sprint: number; mood: number; reveals: SpecReveal[] }[];
  retro: { options: SpecRetro[]; votes: Record<string, number>; voted: string[]; chosen: SpecRetro | null } | null;
  /** The client's mood per finished sprint (0..1). */
  moods: number[];
  outcome: { result: 'victory' | 'defeat'; stars: number; mood: number; letter: string; awards: SpecAward[] } | null;
  hostId: string | null;
}

/** Your job right now (null between steps, or when you have none). */
export interface SpecJob {
  step: SpecStep;
  screen: number;
  title: string;
  /** PM and QA: the client's request. */
  request: string | null;
  /** Designer: the spec. */
  spec: string | null;
  /** Developer: the sketch. */
  sketch: SpecStroke[] | null;
  /** The screen as it stood before this sprint (everyone from sprint 2; empty in sprint 1). */
  before: SpecWidget[];
  /** QA: the Developer's build. */
  built: SpecWidget[] | null;
  /** Limits for this step. */
  specMaxChars: number;
  fixes: number;
  submitted: boolean;
}

export interface SpecPrivateView {
  job: SpecJob | null;
  /** Your retro vote. */
  vote: SpecRetro | null;
}

export interface SpecMeUpdate {
  gameId: string;
  version: number;
  me: SpecPrivateView;
}

export interface SpecStateResponse {
  view: SpecView;
  me: SpecPrivateView;
}

export interface SpecActionResponse {
  outcome: 'applied' | 'duplicate';
  view: SpecView;
  me: SpecPrivateView;
}

/** 0–3 stars from the average client mood (0..1). */
export function specStars(mood: number): number {
  const [one, two, three] = SPEC_RULES.stars;
  return mood >= three ? 3 : mood >= two ? 2 : mood >= one ? 1 : 0;
}

export function specMood(score: number): SpecMood {
  return score >= SPEC_RULES.delighted ? 'delighted' : score >= SPEC_RULES.fine ? 'fine' : 'upset';
}
