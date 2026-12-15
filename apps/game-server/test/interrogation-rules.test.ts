import { randomUUID } from 'node:crypto';
import { caseProblems, INTERROGATION_RULES as R, type InterrogationAction, type InterrogationCase } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyInterrogationAction,
  confirmationsNeeded,
  createInterrogationWorld,
  dropToTopics,
  installCase,
  InterrogationError,
  pendingQuestion,
  resolveAnswer,
  type InterrogationState,
} from '../src/games/interrogation/engine.js';
import { loadInterrogationLibrary } from '../src/games/interrogation/library.js';

/** The Interrogation rules, without a server. */

const CASE = loadInterrogationLibrary()[0]!.case;
const TEAM = ['ann', 'ben', 'cy', 'dee'];

function game(aiMode = false, team = TEAM): InterrogationState {
  const created = createInterrogationWorld(team, 42, aiMode).state;
  return installCase(created, CASE, 'library', 'sourdough').state;
}
const act = (s: InterrogationState, user: string, body: Record<string, unknown>) =>
  applyInterrogationAction(s, user, { actionId: randomUUID(), ...body } as InterrogationAction).state;
const holder = (s: InterrogationState, evidenceId: string) => Object.entries(s.hands).find(([, h]) => h.includes(evidenceId))![0];

describe('The Interrogation: the case', () => {
  it('the built-in case keeps the rules', () => {
    expect(caseProblems(CASE)).toEqual([]);
  });

  it('deals every card, fairly, and opens round 1 with 2 questions per player', () => {
    const s = game();
    const dealt = Object.values(s.hands).flat();
    expect(dealt.sort()).toEqual(CASE.evidence.map((e) => e.id).sort());
    const sizes = Object.values(s.hands).map((h) => h.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    expect(s).toMatchObject({ phase: 'interview', round: 1, questionsLeft: R.questionsPerPlayer * 4 });
  });

  it('rejects a case without a way to prove the culprit', () => {
    const broken: InterrogationCase = { ...CASE, evidence: CASE.evidence.map((e) => ({ ...e, key: false })) };
    expect(caseProblems(broken)).toContain('at least two key cards are needed');
    expect(() => installCase(createInterrogationWorld(TEAM, 1).state, broken, 'ai')).toThrow(InterrogationError);
  });
});

describe('The Interrogation: questions without AI (topics)', () => {
  it('a topic gets the pre-written answer and lets slip the facts on that topic', () => {
    let s = game();
    s = act(s, 'ann', { type: 'ask', suspectId: 's2', topic: 'incident' });
    const last = s.transcript.at(-1)!;
    expect(last).toMatchObject({ suspectId: 's2', answer: CASE.suspects[1]!.lines.incident, revealed: ['f3'], cracked: false });
    expect(s.suspects.s2.revealed).toEqual(['f3']);
    expect(s.questionsLeft).toBe(R.questionsPerPlayer * 4 - 1);
  });

  it('showing the card that breaks a story cracks the suspect; another card gets a denial', () => {
    let s = game();
    const breaker = 'e6'; // the gym log breaks Olu's (s4) story
    s = act(s, holder(s, breaker), { type: 'ask', suspectId: 's4', topic: 'alibi', evidenceId: breaker });
    expect(s.transcript.at(-1)).toMatchObject({ cracked: true, stress: 3, answer: CASE.suspects[3]!.lines.crack });
    expect(s.suspects.s4).toMatchObject({ cracked: true, stress: 3 });
    s = act(s, holder(s, 'e11'), { type: 'ask', suspectId: 's1', topic: 'alibi', evidenceId: 'e11' });
    expect(s.transcript.at(-1)).toMatchObject({ cracked: false, answer: CASE.suspects[0]!.lines.deny });
  });

  it('you can only show your own cards or shared ones; sharing puts a card on the board', () => {
    let s = game();
    const mine = s.hands['ann']![0]!;
    const theirs = s.hands['ben']![0]!;
    expect(() => act(s, 'ann', { type: 'ask', suspectId: 's1', topic: 'alibi', evidenceId: theirs })).toThrow(/own cards/);
    s = act(s, 'ben', { type: 'share', evidenceId: theirs });
    expect(s.board).toEqual([{ evidenceId: theirs, userId: 'ben', round: 1 }]);
    expect(s.hands['ben']).not.toContain(theirs);
    s = act(s, 'ann', { type: 'ask', suspectId: 's1', topic: 'alibi', evidenceId: theirs });
    expect(() => act(s, 'cy', { type: 'share', evidenceId: mine })).toThrow(/not in your hand/);
  });

  it('runs out of questions, then three rounds lead to the accusation', () => {
    let s = game(false, ['ann', 'ben']);
    for (let i = 0; i < 4; i++) s = act(s, 'ann', { type: 'ask', suspectId: 's1', topic: 'others' });
    expect(() => act(s, 'ann', { type: 'ask', suspectId: 's1', topic: 'others' })).toThrow(/No questions left/);
    s = act(s, 'ben', { type: 'end-round', round: 1 });
    expect(() => act(s, 'ann', { type: 'end-round', round: 1 })).toThrow(/already over/); // a double click doesn't skip a round
    expect(s).toMatchObject({ round: 2, questionsLeft: 4 });
    s = act(s, 'ann', { type: 'end-round', round: 2 });
    s = act(s, 'ann', { type: 'end-round', round: 3 });
    expect(s.phase).toBe('accusation');
    expect(() => act(s, 'ann', { type: 'ask', suspectId: 's1', topic: 'others' })).toThrow(/interviews are over/);
  });
});

describe('The Interrogation: the accusation', () => {
  function accusing(team = TEAM): InterrogationState {
    let s = game(false, team);
    for (let r = 1; r <= R.rounds; r++) s = act(s, team[0]!, { type: 'end-round', round: r });
    return s;
  }

  it('the right culprit, motive and both key cards: solved with three stars, once enough agree', () => {
    let s = accusing();
    expect(confirmationsNeeded(s)).toBe(2);
    s = act(s, 'ann', { type: 'propose', suspectId: 's3', motiveId: 'm2', evidenceIds: ['e3', 'e4'] });
    expect(s.phase).toBe('accusation');
    s = act(s, 'ben', { type: 'confirm', proposalId: s.accusation!.proposalId });
    expect(s.phase).toBe('solved');
    expect(s.outcome).toEqual({ solved: true, stars: 3, culpritRight: true, motiveRight: true, keyCards: 2 });
  });

  it('a wrong culprit is unsolved; a new proposal resets agreement', () => {
    let s = accusing();
    s = act(s, 'ann', { type: 'propose', suspectId: 's4', motiveId: 'm3', evidenceIds: ['e13', 'e6'] });
    const first = s.accusation!.proposalId;
    s = act(s, 'cy', { type: 'propose', suspectId: 's2', motiveId: 'm4', evidenceIds: ['e11', 'e5'] });
    expect(() => act(s, 'ben', { type: 'confirm', proposalId: first })).toThrow(/changed/);
    s = act(s, 'ben', { type: 'confirm', proposalId: s.accusation!.proposalId });
    expect(s.phase).toBe('unsolved');
    expect(s.outcome).toMatchObject({ solved: false, stars: 0 });
  });

  it('accuse now: a proposal during the interviews; questions go on until enough agree, which ends them', () => {
    let s = game();
    s = act(s, 'ann', { type: 'propose', suspectId: 's3', motiveId: 'm2', evidenceIds: ['e3', 'e4'] });
    expect(s).toMatchObject({ phase: 'interview', round: 1 });
    s = act(s, 'ben', { type: 'ask', suspectId: 's1', topic: 'alibi' }); // still allowed while the team decides
    s = act(s, 'cy', { type: 'confirm', proposalId: s.accusation!.proposalId });
    expect(s.phase).toBe('solved');
    expect(s.outcome).toMatchObject({ stars: 3 });
    expect(() => act(s, 'ann', { type: 'ask', suspectId: 's1', topic: 'alibi' })).toThrow(/case is closed/);
  });

  it('accuse now waits for a pending answer and rejects a suspect who is not in the case', () => {
    let s = game(true);
    expect(() => act(s, 'ann', { type: 'propose', suspectId: 's9', motiveId: 'm2', evidenceIds: ['e3', 'e4'] })).toThrow();
    s = act(s, 'ann', { type: 'propose', suspectId: 's3', motiveId: 'm2', evidenceIds: ['e3', 'e4'] });
    s = act(s, 'ben', { type: 'ask', suspectId: 's1', question: 'Where were you?' });
    expect(() => act(s, 'cy', { type: 'confirm', proposalId: s.accusation!.proposalId })).toThrow(/Wait for the suspect/);
    expect(() => act(s, 'cy', { type: 'propose', suspectId: 's2', motiveId: 'm1', evidenceIds: ['e1', 'e2'] })).toThrow(/Wait for the suspect/);
    s = resolveAnswer(s, s.pending!.exchangeId, { answer: 'In the lounge.', stress: 0, lying: false, revealedFactIds: [] }).state;
    s = act(s, 'cy', { type: 'confirm', proposalId: s.accusation!.proposalId });
    expect(s.phase).toBe('solved');
  });

  it('right culprit with the wrong motive and one key card: one star', () => {
    let s = accusing();
    s = act(s, 'ann', { type: 'propose', suspectId: 's3', motiveId: 'm1', evidenceIds: ['e3', 'e2'] });
    s = act(s, 'dee', { type: 'confirm', proposalId: s.accusation!.proposalId });
    expect(s.outcome).toEqual({ solved: true, stars: 1, culpritRight: true, motiveRight: false, keyCards: 1 });
  });
});

describe('The Interrogation: typed questions (AI)', () => {
  it('a typed question waits for the AI; the server decides what the reply can change', () => {
    let s = game(true);
    s = act(s, 'ann', { type: 'ask', suspectId: 's1', question: 'Who has the code to the cabinet?' });
    expect(pendingQuestion(s)).toMatchObject({ suspectId: 's1', answer: null });
    expect(() => act(s, 'ben', { type: 'ask', suspectId: 's2', question: 'And you?' })).toThrow(/Wait for the suspect/);
    expect(() => act(s, 'ben', { type: 'end-round', round: 1 })).toThrow(/Wait for the suspect/);
    // The AI claims a crack (no card shown: refused) and a fact Rex knows (not Marguerite's: dropped).
    s = resolveAnswer(s, s.pending!.exchangeId, { answer: 'The four of us, darling. Next.', stress: 1, lying: false, revealedFactIds: ['f1', 'f3'] }).state;
    expect(s.transcript.at(-1)).toMatchObject({ answer: 'The four of us, darling. Next.', cracked: false, revealed: ['f1'], stress: 1 });
    expect(s.pending).toBeNull();
  });

  it('showing a story-breaking card cracks the suspect whatever the AI says', () => {
    let s = game(true);
    const who = holder(s, 'e2');
    s = act(s, who, { type: 'ask', suspectId: 's3', question: 'The lounge camera says otherwise. Well?', evidenceId: 'e2' });
    s = resolveAnswer(s, s.pending!.exchangeId, { answer: 'I was walking! Lots of people walk.', stress: 0, lying: true, revealedFactIds: [] }).state;
    expect(s.transcript.at(-1)).toMatchObject({ cracked: true, stress: 3, lying: false });
    expect(s.suspects.s3.cracked).toBe(true);
  });

  it('a malformed reply is refused and changes nothing', () => {
    let s = game(true);
    s = act(s, 'ann', { type: 'ask', suspectId: 's1', question: 'Hello?' });
    expect(() => resolveAnswer(s, s.pending!.exchangeId, { answer: '<b>hi</b>', stress: 9, lying: 'no', revealedFactIds: [] })).toThrow();
    expect(s.pending).not.toBeNull();
  });

  it('losing the AI gives the question back and switches to topics', () => {
    let s = game(true);
    const before = s.questionsLeft;
    s = act(s, 'ann', { type: 'ask', suspectId: 's1', question: 'Where were you at 02:40?' });
    s = dropToTopics(s, 'no AI').state;
    expect(s).toMatchObject({ aiMode: false, pending: null, questionsLeft: before });
    expect(s.transcript).toHaveLength(0);
    s = act(s, 'ann', { type: 'ask', suspectId: 's1', topic: 'alibi' });
    expect(s.transcript.at(-1)!.source).toBe('topic');
  });
});
