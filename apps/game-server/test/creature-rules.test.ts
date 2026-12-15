import { randomUUID } from 'node:crypto';
import { commissionProblems, CreatureDrawing, mainNoun, creatureStars, CREATURE_RULES as R, type CreatureAction, type CreatureStroke } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  answerOf,
  applyCreatureAction,
  createCreatureWorld,
  CreatureError,
  currentPart,
  deal,
  dealAll,
  installCommission,
  needed,
  partOf,
  resumeAfterRestart,
  tickCreature,
  type CreatureState,
} from '../src/games/creature-lab/engine.js';
import { loadCreatureLibrary } from '../src/games/creature-lab/library.js';
import { creaturePrivateView, creatureView } from '../src/games/creature-lab/views.js';

/** Creature Lab rules, without a server. */

const LIB = loadCreatureLibrary();
const COMMISSION = LIB[0]!.commission;
const TEAM = ['ann', 'ben', 'cy', 'dee'];
const T0 = 1_000_000;
const SCRIBBLE: CreatureStroke[] = [{ c: 0, w: 0, p: [10, 10, 200, 150, 120, 280] }];

function game(team = TEAM, seed = 42): CreatureState {
  const created = createCreatureWorld(team, seed, team[0]).state;
  return installCommission(created, COMMISSION, 'library', LIB[0]!.id, T0).state;
}
const act = (s: CreatureState, user: string, body: Record<string, unknown>, now = T0) =>
  applyCreatureAction(s, user, { actionId: randomUUID(), creature: s.creature, ...body } as CreatureAction, now).state;
const drawAll = (s: CreatureState, now = T0) => s.players.reduce((st, p) => act(st, p, { type: 'draw', strokes: SCRIBBLE }, now), s);
const tick = (s: CreatureState, now: number) => tickCreature(s, now)?.state ?? s;
const artist = (s: CreatureState) => currentPart(s)!.userId;
const others = (s: CreatureState) => s.players.filter((p) => p !== artist(s));
const rightOption = (s: CreatureState) => answerOf(s, deal(s), currentPart(s)!.part).id;
const usedOptions = (s: CreatureState) => s.results.map((r) => answerOf(s, deal(s), r.part).id);
const wrongOption = (s: CreatureState) => deal(s).options.find((o) => o.id !== rightOption(s) && !usedOptions(s).includes(o.id))!.id;
const expectError = (fn: () => unknown, code: CreatureError['code']) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(CreatureError);
    expect((err as CreatureError).code).toBe(code);
    return;
  }
  throw new Error('expected an error');
};

/** Decodes the part in the spotlight: two non-artists agree on the right (or a wrong) word, then the answer gives way. */
function decodePart(s: CreatureState, right: boolean, now: number): CreatureState {
  const optionId = right ? rightOption(s) : wrongOption(s);
  const [a, b] = others(s);
  let st = act(s, a!, { type: 'pin', part: currentPart(s)!.part, optionId }, now);
  st = act(st, b!, { type: 'pin', part: currentPart(st)!.part, optionId }, now);
  expect(st.stage).toBe('revealed');
  return tick(st, now + R.revealMs);
}

describe('Creature Lab: the commission and the deal', () => {
  it('every built-in commission keeps the rules', () => {
    for (const c of LIB) expect(commissionProblems(c.commission)).toEqual([]);
  });

  it('gives every player one part and one secret word, with decoys on the list', () => {
    const s = game();
    expect(s.phase).toBe('drawing');
    expect(s.deadline).toBe(T0 + R.drawMs);
    const d = deal(s);
    expect(d.parts.map((p) => p.part)).toEqual(['head', 'body', 'legs', 'tail']);
    expect(new Set(d.parts.map((p) => p.userId))).toEqual(new Set(TEAM));
    expect(d.options).toHaveLength(4 + 2); // four real words, two decoys
    for (const p of d.parts) expect(d.options.some((o) => o.word === p.word)).toBe(true);
    // The two creatures use different words and usually different artists per part.
    const words = s.deals.flatMap((x) => x.options.map((o) => o.word));
    expect(new Set(words).size).toBe(words.length);
  });

  it('crews of the same size with the same seed get the same words on the same parts (events)', () => {
    const a = dealAll(7, ['a1', 'a2', 'a3', 'a4', 'a5'], 28, 4);
    const b = dealAll(7, ['b1', 'b2', 'b3', 'b4', 'b5'], 28, 4);
    const shape = (d: typeof a) => d.map((x) => ({ parts: x.parts.map((p) => [p.part, p.word]), options: x.options }));
    expect(shape(a)).toEqual(shape(b));
    expect(a[0]!.parts.map((p) => p.part)).toEqual(['head', 'body', 'legs', 'tail', 'arms']);
  });

  it('rejects a commission with repeated words or markup', () => {
    const base = createCreatureWorld(TEAM, 1).state;
    const repeated = { ...COMMISSION, words: [...COMMISSION.words.slice(0, 27), COMMISSION.words[0]!.toUpperCase()] };
    expectError(() => installCommission(base, repeated, 'ai', null, T0), 'invalid_action');
    const markup = { ...COMMISSION, brief: 'See <script>alert(1)</script> for details' };
    expectError(() => installCommission(base, markup, 'ai', null, T0), 'invalid_action');
    const tooFew = { ...COMMISSION, words: COMMISSION.words.slice(0, 10) };
    expectError(() => installCommission(base, tooFew, 'ai', null, T0), 'invalid_action');
  });

  it('rejects two words with the same main noun (they would be drawn alike)', () => {
    expect(mainNoun('a sleepy owl')).toBe('owl');
    expect(mainNoun('a stack of pancakes')).toBe('pancake');
    expect(mainNoun('a walkie-talkie')).toBe('walkie-talkie');
    expect(mainNoun('a glass')).toBe('glass');
    expect(mainNoun('a potted cactus')).toBe('cactus');
    expect(mainNoun('a giraffe in a scarf')).toBe('giraffe');
    expect(mainNoun('a pelican with a suitcase')).toBe('pelican');
    expect(mainNoun('a pair of sunglasses')).toBe('sunglass');
    const twins = { ...COMMISSION, words: [...COMMISSION.words.slice(0, 26), 'a sleepy owl', 'two grumpy owls'] };
    expect(commissionProblems(twins).join()).toContain('"owl"');
    expectError(() => installCommission(createCreatureWorld(TEAM, 1).state, twins, 'ai', null, T0), 'invalid_action');
  });
});

describe('Creature Lab: drawing', () => {
  it('validates drawings: bounds, pairs and size', () => {
    expect(CreatureDrawing.safeParse(SCRIBBLE).success).toBe(true);
    expect(CreatureDrawing.safeParse([{ c: 0, w: 0, p: [10, 10, 301, 5] }]).success).toBe(false); // outside the frame
    expect(CreatureDrawing.safeParse([{ c: 0, w: 0, p: [10, 10, 20] }]).success).toBe(false); // odd count
    expect(CreatureDrawing.safeParse([{ c: 9, w: 0, p: [1, 1] }]).success).toBe(false); // no such colour
    expect(CreatureDrawing.safeParse([{ c: 0, w: 0, p: [1.5, 1] }]).success).toBe(false); // whole numbers only
    const big = Array.from({ length: 3 }, () => ({ c: 0, w: 0, p: Array.from({ length: 1400 }, (_, i) => i % 300) }));
    expect(CreatureDrawing.safeParse(big).success).toBe(false); // 2,100 points
    expect(CreatureDrawing.safeParse(Array.from({ length: R.maxStrokes + 1 }, () => SCRIBBLE[0])).success).toBe(false);
  });

  it('keeps words and drawings private until the decode', () => {
    let s = game();
    s = act(s, 'ann', { type: 'draw', strokes: SCRIBBLE });
    const view = creatureView('g', s, new Map(), T0);
    const json = JSON.stringify(view);
    for (const p of deal(s).parts) expect(json).not.toContain(COMMISSION.words[p.word]!);
    expect(view.parts.every((p) => p.strokes === null)).toBe(true);
    expect(view.parts.find((p) => p.artistId === 'ann')!.submitted).toBe(true);
    expect(view.options).toEqual([]);
    const me = creaturePrivateView(s, 'ann');
    expect(me).toMatchObject({ part: partOf(s, 'ann')!.part, word: COMMISSION.words[partOf(s, 'ann')!.word], submitted: true });
    expect(creaturePrivateView(s, 'ben').drawing).toBeNull();
  });

  it('one drawing per player; the decode starts when everyone has drawn', () => {
    let s = game();
    s = act(s, 'ann', { type: 'draw', strokes: SCRIBBLE });
    expectError(() => act(s, 'ann', { type: 'draw', strokes: SCRIBBLE }), 'invalid_state');
    expectError(() => act(s, 'zed', { type: 'draw', strokes: SCRIBBLE }), 'forbidden');
    s = drawAll({ ...s, drawings: {} });
    expect(s.phase).toBe('decode');
    expect(s.order).toHaveLength(4);
    expect(s.deadline).toBe(T0 + R.spotlightMs);
    // Everyone sees the drawings and the list now, but not whose word is whose.
    const view = creatureView('g', s, new Map(), T0);
    expect(view.parts.every((p) => p.strokes !== null)).toBe(true);
    expect(view.options).toHaveLength(6);
    expect(JSON.stringify(view.options)).not.toContain('"word"');
  });

  it('time runs out: missing parts become empty stumps and the decode starts', () => {
    let s = game();
    s = act(s, 'ann', { type: 'draw', strokes: SCRIBBLE });
    expect(tickCreature(s, T0 + R.drawMs - 1)).toBeNull();
    s = tick(s, T0 + R.drawMs);
    expect(s.phase).toBe('decode');
    expect(s.drawings['ben']).toEqual([]);
    expect(s.drawings['ann']).toEqual(SCRIBBLE);
  });
});

describe('Creature Lab: the decode', () => {
  it('the artist cannot pin; a word locks once half the others agree, then the answer shows', () => {
    let s = drawAll(game());
    const part = currentPart(s)!.part;
    expectError(() => act(s, artist(s), { type: 'pin', part, optionId: rightOption(s) }), 'forbidden');
    expect(needed(s)).toBe(2); // three non-artists, half rounded up
    const [a, b, c] = others(s);
    s = act(s, a!, { type: 'pin', part, optionId: wrongOption(s) });
    s = act(s, b!, { type: 'pin', part, optionId: rightOption(s) }); // a different word replaces it
    expect(s.agreed).toEqual([b]);
    expect(s.stage).toBe('guessing');
    s = act(s, c!, { type: 'pin', part, optionId: rightOption(s) });
    expect(s.stage).toBe('revealed');
    expect(s.results).toEqual([expect.objectContaining({ part, correct: true })]);
    // While the answer shows, nobody can pin; then the next part takes the spotlight.
    expectError(() => act(s, a!, { type: 'pin', part, optionId: rightOption(s) }), 'invalid_state');
    s = tick(s, T0 + R.revealMs);
    expect(s.spot).toBe(1);
    expect(currentPart(s)!.part).not.toBe(part);
  });

  it('a decoded word leaves the list; pinning it again is refused', () => {
    let s = drawAll(game());
    const used = rightOption(s);
    s = decodePart(s, true, T0);
    expectError(() => act(s, others(s)[0]!, { type: 'pin', part: currentPart(s)!.part, optionId: used }), 'invalid_state');
    expect(creatureView('g', s, new Map(), T0).options.find((o) => o.id === used)!.used).toBe(true);
  });

  it('only the artist reacts, and not too fast; pins on another part are refused', () => {
    let s = drawAll(game());
    const part = currentPart(s)!.part;
    s = act(s, artist(s), { type: 'react', part, reaction: 'warmer' }, T0 + 2000);
    expect(s.reactions).toEqual([expect.objectContaining({ reaction: 'warmer', at: T0 + 2000 })]);
    expectError(() => act(s, artist(s), { type: 'react', part, reaction: 'colder' }, T0 + 2500), 'invalid_state');
    s = act(s, artist(s), { type: 'react', part, reaction: 'agony' }, T0 + 2000 + R.reactionGapMs);
    expect(s.reactions).toHaveLength(2);
    expectError(() => act(s, others(s)[0]!, { type: 'react', part, reaction: 'warmer' }), 'forbidden');
    const elsewhere = s.order.find((p) => p !== part)!;
    expectError(() => act(s, others(s)[0]!, { type: 'pin', part: elsewhere, optionId: rightOption(s) }), 'invalid_state');
  });

  it('time runs out: the pinned word counts, or nothing does', () => {
    let s = drawAll(game());
    s = act(s, others(s)[0]!, { type: 'pin', part: currentPart(s)!.part, optionId: rightOption(s) });
    s = tick(s, T0 + R.spotlightMs);
    expect(s.results[0]).toMatchObject({ correct: true });
    s = tick(s, T0 + R.spotlightMs + R.revealMs);
    s = tick(s, s.deadline!); // nothing pinned
    expect(s.results[1]).toMatchObject({ guessed: null, correct: false });
  });

  it('two creatures (Specimen, then Hybrid), the Job Interview, then the result', () => {
    let s = drawAll(game());
    let now = T0;
    expect(creatureView('g', s, new Map(), now)).toMatchObject({ round: 'specimen', hybrid: null });
    for (let i = 0; i < 4; i++) s = decodePart(s, i < 3, now); // 3 of 4
    expect(s.phase).toBe('review');
    expect(s.history[0]!.results.filter((r) => r.correct)).toHaveLength(3);
    // A field guide from the creature's words, and the miss in its entry.
    const guide = s.history[0]!.guide;
    expect(guide).toMatchObject({ source: 'template' });
    expect(guide.name).toMatch(/^The /);
    expect(guide.entry).toMatch(/The team believed its \w+ (was|were) “.+”\. It was “.+”\./);
    expectError(() => act(s, 'ann', { type: 'next', creature: 2 } as never), 'invalid_state'); // wrong creature number
    s = act(s, 'ben', { type: 'next' });
    expect(s).toMatchObject({ phase: 'drawing', creature: 2 });
    const hybrid = creatureView('g', s, new Map(), now);
    expect(hybrid.round).toBe('hybrid');
    expect(COMMISSION.hybrids).toContain(hybrid.hybrid);
    expect(creaturePrivateView(s, 'ann').part).toBe(partOf(s, 'ann')!.part);
    now = T0 + 10_000;
    s = drawAll(s, now);
    for (let i = 0; i < 4; i++) s = decodePart(s, true, now); // 4 of 4
    expect(s.history[1]!.guide.name).toContain(hybrid.hybrid!.charAt(0).toUpperCase() + hybrid.hybrid!.slice(1));
    expect(s.history[1]!.guide.entry).toContain('insufferable');

    // The finale: pick the applicant, everyone answers their own question, everyone votes.
    expect(s).toMatchObject({ phase: 'interview', interview: { stage: 'apply' } });
    expect(s.deadline).toBe(now + R.revealMs + R.applyMs);
    const questions = TEAM.map((p) => creaturePrivateView(s, p).question);
    expect(new Set(questions).size).toBe(4);
    for (const q of questions) expect(COMMISSION.job.questions).toContain(q);
    s = act(s, 'cy', { type: 'apply', pick: 1 }, now);
    expectError(() => act(s, 'dee', { type: 'apply', pick: 2 }, now), 'invalid_state'); // the first pick counts
    expect(s.interview).toMatchObject({ stage: 'answer', applicant: 1 });
    s = act(s, 'ann', { type: 'answer', text: 'I bring snacks.' }, now + 1);
    expectError(() => act(s, 'ann', { type: 'answer', text: 'Twice.' }, now + 2), 'invalid_state');
    // Answers stay hidden until everyone has answered.
    expect(creatureView('g', s, new Map(), now).interview!.answers).toEqual([]);
    for (const [i, p] of ['ben', 'cy', 'dee'].entries()) s = act(s, p, { type: 'answer', text: `Answer ${i}` }, now + 2 + i);
    expect(s.interview!.stage).toBe('vote');
    expect(creatureView('g', s, new Map(), now).interview!.answers.map((a) => a.text)).toEqual(['I bring snacks.', 'Answer 0', 'Answer 1', 'Answer 2']);
    expectError(() => act(s, 'ann', { type: 'vote', userId: 'ann' }, now), 'forbidden'); // not your own
    for (const p of ['ann', 'ben', 'cy']) s = act(s, p, { type: 'vote', userId: p === 'ben' ? 'cy' : 'ben' }, now);
    s = act(s, 'dee', { type: 'vote', userId: 'ann' }, now);
    expect(s.phase).toBe('done');
    expect(s.outcome).toMatchObject({ stars: 3, decoded: 7, total: 8 });
    const v = creatureView('g', s, new Map([['ben', 'Ben']]), now).outcome!.verdict!;
    expect(v).toMatchObject({ applicant: 1, applicantName: guide.name, job: COMMISSION.job.title, hired: true, best: { name: 'Ben', text: 'Answer 0', votes: 2 } });
    expect(v.letter).toContain('delighted');
    expect(s.deadline).toBeNull();
    const view = creatureView('g', s, new Map(), now);
    expect(view.history).toHaveLength(2);
    expect(view.history[1]!.parts.every((p) => p.result?.correct)).toBe(true);
  });

  it('the finale on the clock: an applicant is picked, silence skips the vote; a weak team is not hired', () => {
    let s = drawAll(game());
    for (let i = 0; i < 4; i++) s = decodePart(s, false, T0);
    s = act(s, 'ann', { type: 'next' });
    s = drawAll(s);
    for (let i = 0; i < 4; i++) s = decodePart(s, i === 0, T0); // 1 of 8 overall
    s = tick(s, s.deadline!); // nobody picked: the better creature (2) applies
    expect(s.interview).toMatchObject({ stage: 'answer', applicant: 2 });
    s = tick(s, s.deadline!); // nobody answered: straight to the verdict
    expect(s.phase).toBe('done');
    expect(s.outcome).toMatchObject({ stars: 0, verdict: { hired: false, best: null } });
  });

  it('the applicant is judged on its own parts, not on the whole session', () => {
    let s = drawAll(game());
    for (let i = 0; i < 4; i++) s = decodePart(s, false, T0); // creature 1: 0 of 4
    s = act(s, 'ann', { type: 'next' });
    s = drawAll(s);
    for (let i = 0; i < 4; i++) s = decodePart(s, true, T0); // creature 2: 4 of 4
    s = act(s, 'ben', { type: 'apply', pick: 2 });
    s = tick(s, s.deadline!);
    s = tick(s, s.deadline!);
    expect(s.outcome).toMatchObject({ stars: 1, decoded: 4, total: 8, verdict: { applicant: 2, hired: true } });
  });

  it('a poorly decoded applicant is not hired, and the letter says why', () => {
    let s = drawAll(game());
    for (let i = 0; i < 4; i++) s = decodePart(s, true, T0); // creature 1: 4 of 4
    s = act(s, 'ann', { type: 'next' });
    s = drawAll(s);
    for (let i = 0; i < 4; i++) s = decodePart(s, i === 0, T0); // creature 2: 1 of 4
    s = act(s, 'ben', { type: 'apply', pick: 2 });
    s = tick(s, s.deadline!);
    s = tick(s, s.deadline!);
    expect(s.outcome).toMatchObject({ stars: 2, verdict: { applicant: 2, hired: false } }); // 5 of 8 overall, but the applicant was 1 of 4
    expect(s.outcome!.verdict!.letter).toContain('1 of your 4 parts');
  });

  it('the game creator veils a part: it drops out of the decode with no penalty', () => {
    let s = drawAll(game());
    const part = currentPart(s)!.part;
    expectError(() => act(s, 'ben', { type: 'veil', part }), 'forbidden'); // only the creator (ann)
    s = act(s, 'ann', { type: 'veil', part });
    expect(s.veiled).toEqual([part]);
    expect(s.order).toHaveLength(3); // skipped straight to the next part
    expect(currentPart(s)!.part).not.toBe(part);
    const view = creatureView('g', s, new Map(), T0);
    expect(view.parts.find((p) => p.part === part)).toMatchObject({ veiled: true, strokes: [] });
    for (let i = 0; i < 3; i++) s = decodePart(s, true, T0);
    expect(s.phase).toBe('review');
    expect(s.history[0]!.results).toHaveLength(3);
    expect(s.history[0]!.guide.entry).toContain('redacted');
    // Filed creatures can still be veiled (the drawing goes; before the end, the score too).
    const other = s.history[0]!.results[0]!.part;
    s = act(s, 'ann', { type: 'veil', creature: 1, part: other } as never);
    expect(s.history[0]!.results).toHaveLength(2);
    expectError(() => act(s, 'ann', { type: 'veil', creature: 1, part: other } as never), 'invalid_state');
  });

  it('stars: 85% three, 60% two, 35% one', () => {
    expect([creatureStars(7, 8), creatureStars(5, 8), creatureStars(3, 8), creatureStars(2, 8), creatureStars(0, 0)]).toEqual([3, 2, 1, 0, 0]);
  });

  it('two players (dev): one non-artist, so a pin locks at once', () => {
    let s = drawAll(game(['ann', 'ben']));
    expect(deal(s).parts.map((p) => p.part)).toEqual(['head', 'body']);
    expect(needed(s)).toBe(1);
    s = act(s, others(s)[0]!, { type: 'pin', part: currentPart(s)!.part, optionId: rightOption(s) });
    expect(s.stage).toBe('revealed');
  });

  it('after a host restart, a running timer gets time back', () => {
    const s = game();
    expect(resumeAfterRestart(s, T0)).toBeNull(); // 90 s left: enough
    const late = resumeAfterRestart(s, T0 + R.drawMs + 60_000)!.state;
    expect(late.deadline).toBe(T0 + R.drawMs + 60_000 + 15_000);
  });
});
