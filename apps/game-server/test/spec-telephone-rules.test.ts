import { randomUUID } from 'node:crypto';
import {
  clientProblems,
  describeRequirement,
  lineProblems,
  SpecClient,
  SPEC_COLORS,
  SPEC_ICONS,
  SPEC_KINDS,
  SPEC_RULES as R,
  SPEC_STEPS,
  type SpecAction,
  type SpecRequirementShape,
  type SpecWidget,
} from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyFixes,
  applySpecAction,
  assignee,
  createSpecWorld,
  installClient,
  jobOf,
  labelMatches,
  mulberry32,
  resumeAfterRestart,
  scoreScreen,
  SpecTelephoneError,
  tickSpec,
  type SpecReq,
  type SpecState,
} from '../src/games/spec-telephone/engine.js';
import { loadSpecLibrary } from '../src/games/spec-telephone/library.js';
import { specPrivateView, specView } from '../src/games/spec-telephone/views.js';

/** Spec Telephone rules, without a server. */

const lib = loadSpecLibrary();
const CREW = ['ann', 'ben', 'cy', 'dee'];
const T0 = 1_000_000;
const NAMES = new Map(CREW.map((c) => [c, c.toUpperCase()]));

function world(crew = CREW, seed = 7, client: unknown = lib[0]!.client): SpecState {
  const created = createSpecWorld(crew, seed, crew[0]!).state;
  return installClient(created, client, 'library', 'test', T0).state;
}
const act = (s: SpecState, user: string, body: Record<string, unknown>, now = T0) => applySpecAction(s, user, { actionId: randomUUID(), sprint: s.sprint, ...body } as SpecAction, now).state;
const tick = (s: SpecState, now: number) => tickSpec(s, now)?.state ?? s;

/** The widgets a requirement list asks for, top and bottom in their places. */
function perfect(reqs: SpecRequirementShape[]): SpecWidget[] {
  const w = (r: SpecRequirementShape): SpecWidget => ({ kind: r.kind, color: r.color ?? 'red', icon: r.icon ?? null, label: r.label ?? '' });
  return [...reqs.filter((r) => r.where === 'top'), ...reqs.filter((r) => !r.where), ...reqs.filter((r) => r.where === 'bottom')].map(w);
}

/** Everyone ready: the PM step is on. */
function toStep(s: SpecState, now = T0): SpecState {
  for (const p of s.players) s = act(s, p, { type: 'ready' }, now);
  return s;
}

/** Plays one sprint: each step's players hand in what `play` says (undefined: nothing, time runs out). */
function playSprint(
  s: SpecState,
  play: { spec?: (i: number) => string; sketch?: boolean; build?: (i: number, s: SpecState) => SpecWidget[] | undefined; fixes?: (i: number, s: SpecState) => unknown[] | undefined },
  now = T0,
): SpecState {
  s = toStep(s, now);
  for (const step of SPEC_STEPS) {
    expect(s.phase).toBe(step);
    for (let i = 0; i < s.screens.length; i++) {
      const user = assignee(s, i, step);
      if (step === 'spec' && play.spec) s = act(s, user, { type: 'spec', screen: i, text: play.spec(i) }, now);
      if (step === 'design' && play.sketch) s = act(s, user, { type: 'sketch', screen: i, strokes: [{ c: 1, w: 0, p: [10, 10, 50, 60] }] }, now);
      const built = step === 'build' ? play.build?.(i, s) : undefined;
      if (built) s = act(s, user, { type: 'build', screen: i, widgets: built }, now);
      const fixes = step === 'qa' ? play.fixes?.(i, s) : undefined;
      if (fixes) s = act(s, user, { type: 'fix', screen: i, fixes }, now);
    }
    if (s.phase === step) s = tick(s, (s.deadline ?? now) + 1);
  }
  expect(s.phase).toBe('demo');
  return s;
}

/** Clicks through the demo and the retro (everyone votes for `vote`, or the first option). */
function finishSprint(s: SpecState, vote?: string): SpecState {
  while (s.phase === 'demo') s = act(s, s.players[0]!, { type: 'next', screen: s.demo });
  if (s.phase === 'retro') for (const p of s.players) s = act(s, p, { type: 'vote', option: vote ?? s.retro!.options[0]! });
  return s;
}

describe('Spec Telephone: content', () => {
  it('loads the built-in clients, each with a screen for the biggest crew', () => {
    expect(lib.length).toBeGreaterThanOrEqual(2);
    for (const l of lib) {
      expect(l.client.screens).toHaveLength(R.maxScreens);
      expect(clientProblems(l.client)).toEqual([]);
    }
  });

  it('checks that every client line names its requirement', () => {
    const r: SpecRequirementShape = { kind: 'toggle', color: 'red', where: 'bottom' };
    expect(lineProblems(r, 'At the very bottom, a red switch.')).toEqual([]);
    expect(lineProblems(r, 'A red toggle, somewhere.')).toEqual(['doesn\'t say "bottom"']);
    expect(lineProblems({ kind: 'button', label: 'Boo' }, 'A button that says hello')).toEqual(['doesn\'t quote the label "Boo"']);
    expect(lineProblems({ kind: 'picture', icon: 'duck' }, 'A picture of three ducks')).toEqual([]);
  });

  it('describes any requirement in words that pass the same check', () => {
    const rand = mulberry32(5);
    for (let i = 0; i < 300; i++) {
      const r: SpecRequirementShape = { kind: SPEC_KINDS[Math.floor(rand() * 6)]! };
      if (rand() < 0.6) r.color = SPEC_COLORS[Math.floor(rand() * 6)]!;
      if (rand() < 0.6) r.icon = SPEC_ICONS[Math.floor(rand() * 16)]!;
      if (rand() < 0.6) r.label = 'Hello there';
      if (rand() < 0.4) r.where = rand() < 0.5 ? 'top' : 'bottom';
      expect(lineProblems(r, describeRequirement(r))).toEqual([]);
    }
  });

  it('rejects a client that breaks the rules', () => {
    const c = structuredClone(lib[0]!.client);
    c.screens[0]!.requirements[0]!.line = 'Something vague about a button.';
    c.screens[1]!.title = c.screens[2]!.title;
    const problems = clientProblems(SpecClient.parse(c));
    expect(problems.join('; ')).toMatch(/doesn't say "duck"/);
    expect(problems.join('; ')).toMatch(/titles must be unique/);
    expect(() => installClient(createSpecWorld(CREW, 1, null).state, c, 'ai', null, T0)).toThrow(SpecTelephoneError);
  });
});

describe('Spec Telephone: the chain', () => {
  it('a crew of four gets four screens, then the kickoff email', () => {
    const s = world();
    expect(s.screens).toHaveLength(4);
    expect(s.phase).toBe('kickoff');
    expect(s.email).toBe(lib[0]!.client.intro);
    expect(s.screens.every((sc) => sc.reqs.length === R.firstRequirements)).toBe(true);
    expect(world(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']).screens).toHaveLength(8);
  });

  it('everyone has one job per step, and works on four different screens over a sprint', () => {
    for (const crew of [CREW, ['a', 'b', 'c', 'd', 'e', 'f']]) {
      const s = world(crew);
      for (const p of crew) {
        const screens = SPEC_STEPS.map((step) => jobOf(s, p, step));
        expect(screens.every((x) => x >= 0)).toBe(true);
        expect(new Set(screens).size).toBe(4);
      }
      for (const step of SPEC_STEPS) expect(new Set(s.screens.map((_, i) => assignee(s, i, step))).size).toBe(crew.length);
    }
  });

  it('each step sees only the step before (and QA sees the original request)', () => {
    let s = toStep(world());
    const pm = specPrivateView(s, assignee(s, 0, 'spec')).job!;
    expect(pm).toMatchObject({ step: 'spec', screen: 0, spec: null, sketch: null, built: null });
    expect(pm.request).toContain(lib[0]!.client.screens.find((x) => x.title === s.screens[0]!.title)!.opener);
    for (let i = 0; i < 4; i++) s = act(s, assignee(s, i, 'spec'), { type: 'spec', screen: i, text: `spec ${i}` });
    expect(s.phase).toBe('design');
    const designer = specPrivateView(s, assignee(s, 0, 'design')).job!;
    expect(designer).toMatchObject({ step: 'design', screen: 0, request: null, spec: 'spec 0', sketch: null });
    // Nothing of the chain is in the shared view while the steps run.
    const shared = JSON.stringify(specView('g', s, NAMES, T0));
    expect(shared).not.toContain('spec 0');
    expect(shared).not.toContain(pm.request!.slice(0, 30));
    for (let i = 0; i < 4; i++) s = act(s, assignee(s, i, 'design'), { type: 'sketch', screen: i, strokes: [{ c: 2, w: 1, p: [i, i, 20, 20] }] });
    const dev = specPrivateView(s, assignee(s, 0, 'build')).job!;
    expect(dev).toMatchObject({ step: 'build', request: null, spec: null, sketch: [{ c: 2, w: 1, p: [0, 0, 20, 20] }], built: null });
    for (let i = 0; i < 4; i++) s = act(s, assignee(s, i, 'build'), { type: 'build', screen: i, widgets: [{ kind: 'button', color: 'red', icon: null, label: `b${i}` }] });
    const qa = specPrivateView(s, assignee(s, 0, 'qa')).job!;
    expect(qa).toMatchObject({ step: 'qa', spec: null, sketch: null, built: [{ label: 'b0' }], fixes: R.qaFixes });
    expect(qa.request).toBe(pm.request);
  });

  it('refuses work on someone else’s screen, twice, or too much of it', () => {
    let s = toStep(world());
    const mine = assignee(s, 0, 'spec');
    const other = assignee(s, 1, 'spec');
    expect(() => act(s, other, { type: 'spec', screen: 0, text: 'x' })).toThrow(/not yours/);
    expect(() => act(s, mine, { type: 'spec', screen: 0, text: 'x'.repeat(R.specMaxChars + 1) })).toThrow(/at most/);
    s = act(s, mine, { type: 'spec', screen: 0, text: 'ok' });
    expect(() => act(s, mine, { type: 'spec', screen: 0, text: 'again' })).toThrow(/Already/);
    expect(() => act(s, mine, { type: 'sketch', screen: 0, strokes: [] })).toThrow(/isn't the design step/);
  });

  it('time running out fills the gaps: empty spec, blank sketch, the screen unchanged, no fixes', () => {
    let s = playSprint(world(), {});
    for (const r of s.records[0]!) {
      expect(r).toMatchObject({ spec: '', sketch: [], built: [], fixes: [], final: [] });
      expect(r.score).toBe(0);
    }
    s = finishSprint(s);
    expect(s.phase).toBe('kickoff');
    expect(s.sprint).toBe(2);
  });

  it('QA can fix at most two things, on widgets that exist', () => {
    const s = playSprint(world(), {
      build: () => [{ kind: 'button', color: 'red', icon: null, label: 'x' }],
      fixes: (i, st) => {
        const user = assignee(st, i, 'qa');
        expect(() => act(st, user, { type: 'fix', screen: i, fixes: [{ type: 'color', widget: 3, value: 'blue' }] })).toThrow(/no widget 4/);
        expect(() =>
          act(st, user, { type: 'fix', screen: i, fixes: [{ type: 'remove', widget: 0 }, { type: 'remove', widget: 0 }, { type: 'remove', widget: 0 }] }),
        ).toThrow(/at most 2/);
        return [{ type: 'label', widget: 0, value: 'Fixed' }];
      },
    });
    expect(s.records[0]!.every((r) => r.final[0]!.label === 'Fixed')).toBe(true);
  });
});

describe('Spec Telephone: scoring', () => {
  const reqs: SpecRequirementShape[] = [
    { kind: 'button', color: 'purple', label: 'Boo' },
    { kind: 'picture', icon: 'moon', where: 'top' },
    { kind: 'counter', color: 'green', label: 'Guests alive' },
  ];

  it('a build that matches everything scores 100%', () => {
    const r = scoreScreen(reqs, perfect(reqs));
    expect(r.score).toBe(1);
    expect(r.checks.every((c) => c.met)).toBe(true);
    expect(r.creep).toBe(0);
  });

  it('partial matches earn partial points; extra widgets are scope creep', () => {
    const build = perfect(reqs);
    build[1]!.color = 'blue'; // the Boo button in the wrong colour: 2 of 3
    const r = scoreScreen(reqs, build);
    expect(r.score).toBeCloseTo((1 + 2 / 3 + 1) / 3);
    const creep = scoreScreen(reqs, [...perfect(reqs).slice(0, 2), { kind: 'slider', color: 'red', icon: 'cat', label: 'nope' }, perfect(reqs)[2]!]);
    expect(creep.creep).toBe(1);
    expect(creep.score).toBeCloseTo(3 / 3.5);
  });

  it('position counts: "at the top" means first', () => {
    const build = perfect(reqs);
    const moved = [build[1]!, build[0]!, build[2]!];
    expect(scoreScreen(reqs, moved).checks[1]).toMatchObject({ met: false, matched: [{ attr: 'kind', ok: true }, { attr: 'icon', ok: true }, { attr: 'where', ok: false }] });
  });

  it('labels match ignoring case, spaces and punctuation, with a typo per five letters', () => {
    expect(labelMatches('Guests alive', 'guests-alive!')).toBe(true);
    expect(labelMatches('Guests alive', 'Guest alive')).toBe(true);
    expect(labelMatches('Guests alive', 'Gusts alve')).toBe(true);
    expect(labelMatches('Guests alive', 'Hosts alive')).toBe(false);
    expect(labelMatches('Boo', 'Boo!')).toBe(true);
    expect(labelMatches('Boo', 'Bo')).toBe(false);
  });

  it('pairs widgets with requirements the best way for the team', () => {
    // Two buttons: greedy pairing would give the first requirement the wrong one.
    const two: SpecRequirementShape[] = [
      { kind: 'button', color: 'red' },
      { kind: 'button', color: 'red', label: 'Go' },
    ];
    const build: SpecWidget[] = [
      { kind: 'button', color: 'red', icon: null, label: 'Go' },
      { kind: 'button', color: 'red', icon: null, label: '' },
    ];
    expect(scoreScreen(two, build).score).toBe(1);
  });

  it('QA’s fixes apply in order: change, move, remove', () => {
    const build: SpecWidget[] = [
      { kind: 'button', color: 'red', icon: null, label: 'a' },
      { kind: 'toggle', color: 'blue', icon: null, label: 'b' },
      { kind: 'slider', color: 'green', icon: null, label: 'c' },
    ];
    const out = applyFixes(build, [
      { type: 'move', widget: 2, value: 'top' },
      { type: 'remove', widget: 1 },
    ]);
    expect(out.map((w) => w.label)).toEqual(['c', 'b']);
    expect(build).toHaveLength(3); // not changed in place
  });
});

describe('Spec Telephone: sprints', () => {
  const perfectBuild = (i: number, s: SpecState) => perfect(s.screens[i]!.reqs);

  it('the demo shows one screen at a time; a double click moves on only once', () => {
    let s = playSprint(world(), { build: perfectBuild });
    expect(specView('g', s, NAMES, T0).reveals).toHaveLength(1);
    const user = s.players[1]!;
    s = act(s, user, { type: 'next', screen: 0 });
    const again = applySpecAction(s, user, { actionId: randomUUID(), sprint: 1, type: 'next', screen: 0 }, T0);
    expect(again.state).toBe(s);
    const v = specView('g', s, NAMES, T0);
    expect(v.demo).toEqual({ index: 1, of: 4 });
    expect(v.reveals.map((r) => r.screen)).toEqual([0, 1]);
    expect(v.reveals[0]).toMatchObject({ score: 1, mood: 'delighted', chain: SPEC_STEPS.map((step) => ({ step })) });
    s = tick(s, s.deadline! + 1);
    expect(s.demo).toBe(2);
  });

  it('the retro vote decides next sprint’s boost (a tie goes to the first option)', () => {
    let s = playSprint(world(), { build: perfectBuild });
    while (s.phase === 'demo') s = act(s, 'ann', { type: 'next', screen: s.demo });
    expect(s.phase).toBe('retro');
    expect(s.moods).toEqual([1]);
    const [a, b] = s.retro!.options;
    s = act(s, 'ann', { type: 'vote', option: b });
    s = act(s, 'ben', { type: 'vote', option: b });
    s = act(s, 'cy', { type: 'vote', option: a });
    s = act(s, 'cy', { type: 'vote', option: b }); // changed their mind
    expect(s.phase).toBe('retro');
    s = act(s, 'dee', { type: 'vote', option: a });
    expect(s.boost).toBe(b);
    expect(s.phase).toBe('kickoff');

    let t = playSprint(world(), { build: perfectBuild });
    while (t.phase === 'demo') t = act(t, 'ann', { type: 'next', screen: t.demo });
    const options = t.retro!.options;
    t = act(t, 'ann', { type: 'vote', option: options[2]! });
    t = act(t, 'ben', { type: 'vote', option: options[1]! });
    t = tick(t, t.deadline! + 1);
    expect(t.boost).toBe(options[1]);
  });

  it('boosts change the next sprint: more design time, an extra fix, longer specs', () => {
    for (const option of ['whiteboard', 'qa', 'specs', 'pairing'] as const) {
      let s = world(CREW, 11);
      s = finishSprint(playSprint(s, {}));
      if (s.boost === null) continue;
      expect(s.sprint).toBe(2);
      const forced: SpecState = { ...s, boost: option };
      let t = toStep(forced, T0);
      expect(specPrivateView(t, assignee(t, 0, 'spec')).job!.specMaxChars).toBe(option === 'specs' ? R.specBoostChars : R.specMaxChars);
      expect(t.deadline).toBe(T0 + R.specMs + (option === 'specs' ? R.specBoostMs : 0));
      const at = t.deadline! + 1;
      t = tick(t, at);
      expect(t.phase).toBe('design');
      expect(t.deadline).toBe(at + R.designMs + (option === 'whiteboard' ? R.designBoostMs : 0));
      for (let i = 0; i < 4; i++) t = act(t, assignee(t, i, 'design'), { type: 'sketch', screen: i, strokes: [] }, at);
      expect(t.deadline).toBe(at + R.buildMs + (option === 'pairing' ? R.buildBoostMs : 0));
      t = tick(t, t.deadline! + 1);
      expect(specPrivateView(t, assignee(t, 0, 'qa')).job!.fixes).toBe(option === 'qa' ? R.qaBoostFixes : R.qaFixes);
    }
  });

  it('sprint 2: the screen carries over, one requirement changes, one is added, unmet ones are nagged about', () => {
    // Screen 0 built perfectly, screen 1 left empty.
    let s = playSprint(world(), { build: (i, st) => (i === 0 ? perfect(st.screens[0]!.reqs) : undefined) });
    const before = structuredClone(s.screens);
    s = finishSprint(s);
    expect(s.sprint).toBe(2);
    expect(s.email).toBe(lib[0]!.client.voice.emails.upset); // 25% on average
    for (const [i, sc] of s.screens.entries()) {
      expect(sc.reqs).toHaveLength(4);
      expect(sc.reqs.filter((r) => r.since === 2)).toHaveLength(1);
      expect(sc.reqs.filter((r) => r.changedIn === 2)).toHaveLength(1);
      expect(s.work[i]!.before).toEqual(before[i]!.build);
    }
    // Screen 0 was all right: the change is to a requirement that was met, and there is nothing to nag about.
    const nags = lib[0]!.client.voice.nags.map((n) => n.split('{req}')[0]!);
    expect(nags.some((n) => s.work[0]!.request.includes(n))).toBe(false);
    // Screen 1 got nothing: every old requirement that didn't change is nagged about.
    const unchanged = s.screens[1]!.reqs.filter((r: SpecReq) => r.since === 1 && r.changedIn === null);
    for (const r of unchanged) expect(s.work[1]!.request).toContain(describeRequirement(r));
    // Doing nothing now keeps what was right (screen 0) except the change and the addition.
    s = playSprint(s, {});
    const sc0 = s.records[1]![0]!;
    expect(sc0.final).toEqual(before[0]!.build);
    expect(sc0.checks.filter((c) => c.met)).toHaveLength(2);
    expect(sc0.checks.map((c) => c.status).sort()).toEqual(['carried', 'carried', 'changed', 'new']);
  });

  it('a perfect team wins three stars; a silent one gets fired', () => {
    let s = world();
    for (let k = 1; k <= R.sprints; k++) s = finishSprint(playSprint(s, { build: perfectBuild, spec: () => 'all of it' }));
    expect(s.phase).toBe('done');
    expect(s.screens.every((sc) => sc.reqs.length === 5)).toBe(true);
    expect(s.outcome).toMatchObject({ result: 'victory', stars: 3, letter: lib[0]!.client.voice.renewed });
    expect(s.outcome!.awards.map((a) => a.title)).toContain('Clearest chain');

    let t = world();
    for (let k = 1; k <= R.sprints; k++) t = finishSprint(playSprint(t, {}));
    expect(t.outcome).toMatchObject({ result: 'defeat', stars: 0, letter: lib[0]!.client.voice.fired });
    expect(specView('g', t, NAMES, T0).history).toHaveLength(3);
  });

  it('QA saving a screen earns the QA hero award', () => {
    let s = world();
    for (let k = 1; k <= R.sprints; k++) {
      s = finishSprint(
        playSprint(s, {
          build: (i, st) => perfect(st.screens[i]!.reqs).map((w, j) => (j === 0 ? { ...w, kind: w.kind === 'button' ? 'toggle' : 'button' } : w)),
          fixes: (i, st) => [{ type: 'kind', widget: 0, value: perfect(st.screens[i]!.reqs)[0]!.kind }],
        }),
      );
    }
    const hero = s.outcome!.awards.find((a) => a.title === 'QA hero');
    expect(hero).toBeDefined();
    expect(s.records.flat().every((r) => r.score > r.scoreBeforeQa)).toBe(true);
  });

  it('only the game’s creator can veil a sketch, and only once it has been shown', () => {
    let s = playSprint(world(), { sketch: true });
    expect(() => act(s, 'ben', { type: 'veil', screen: 0 })).toThrow(/creator/);
    expect(() => act(s, 'ann', { type: 'veil', screen: 2 })).toThrow(/not been shown/);
    s = act(s, 'ann', { type: 'veil', screen: 0 });
    const r = specView('g', s, NAMES, T0).reveals[0]!;
    expect(r).toMatchObject({ veiled: true, sketch: null });
  });

  it('after a restart a running timer gets a little time back', () => {
    const s = toStep(world());
    const late = s.deadline! + 60_000;
    const resumed = resumeAfterRestart(s, late)!.state;
    expect(resumed.deadline).toBe(late + 15_000);
    expect(resumed.phase).toBe('spec');
  });
});
