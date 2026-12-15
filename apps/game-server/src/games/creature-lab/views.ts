import {
  CREATURE_RULES,
  type CreatureInterviewView,
  type CreaturePart,
  type CreaturePartView,
  type CreaturePrivateView,
  type CreatureRecordView,
  type CreatureStroke,
  type CreatureVerdict,
  type CreatureView,
} from '@chaos-club/shared-contracts';
import { answerOf, currentPart, hybridOf, needed, partOf, roundOf, score, tally, type CreatureRecord, type CreatureState, type Deal, type PartOutcome } from './engine.js';

/**
 * What everyone may see. Secret words never appear here before their part is decoded, drawings
 * stay hidden until the decode starts, and the decode list doesn't say which word is whose.
 * Interview answers appear only once everyone has answered (the vote).
 */
export function creatureView(gameId: string, s: CreatureState, names: Map<string, string>, now: number): CreatureView {
  const name = (id: string) => names.get(id) ?? 'Someone';
  const words = s.commission?.words ?? [];
  const live = s.phase === 'drawing' || s.phase === 'decode';
  const d = live ? s.deals[s.creature - 1] : undefined;
  const showDrawings = s.phase === 'decode';
  const results = s.phase === 'decode' ? s.results : [];
  const parts = d ? partsView(s, d, s.drawings, results, s.veiled, showDrawings, words, name) : [];
  const used = new Set(d ? results.map((r) => answerOf(s, d, r.part).id) : []);
  const current = currentPart(s);
  const pinned = s.pinned && d ? d.options.find((o) => o.id === s.pinned!.optionId) : null;
  return {
    kind: 'creature-lab',
    gameId,
    version: s.version,
    serverNow: now,
    phase: s.phase,
    creature: s.creature,
    creaturesTotal: CREATURE_RULES.creatures,
    commission: s.commission ? { title: s.commission.title, client: s.commission.client, brief: s.commission.brief } : null,
    source: s.source,
    aiSeat: s.aiSeat ? name(s.aiSeat) : null,
    writing: s.phase === 'commission' && !!s.writer?.taskId,
    deadline: s.deadline,
    players: s.players.map((userId) => ({ userId, displayName: name(userId) })),
    round: roundOf(s.creature),
    hybrid: s.commission ? hybridOf(s) : null,
    parts,
    options: showDrawings && d ? d.options.map((o) => ({ id: o.id, text: words[o.word] ?? '?', used: used.has(o.id) })) : [],
    spotlight:
      current && d
        ? {
            part: current.part,
            index: s.spot + 1,
            of: s.order.length,
            stage: s.stage,
            pinned: pinned && s.pinned ? { optionId: pinned.id, text: words[pinned.word] ?? '?', byName: name(s.pinned.by) } : null,
            agreed: [...s.agreed],
            needed: needed(s),
            reactions: s.reactions.map((r) => ({ ...r })),
          }
        : null,
    history: s.history.map((h) => recordView(s, h, words, name)),
    score: score(s),
    interview: interviewView(s, name),
    outcome: s.outcome ? { stars: s.outcome.stars, decoded: s.outcome.decoded, total: s.outcome.total, verdict: verdictView(s, name) } : null,
    hostId: s.hostId,
  };
}

export function recordView(s: CreatureState, h: CreatureRecord, words: string[], name: (id: string) => string): CreatureRecordView {
  return {
    creature: h.creature,
    round: roundOf(h.creature),
    hybrid: hybridOf(s, h.creature),
    parts: partsView(s, s.deals[h.creature - 1]!, h.drawings, h.results, h.veiled, true, words, name),
    decoded: h.results.filter((r) => r.correct).length,
    total: h.results.length,
    guide: h.guide ? { ...h.guide } : null,
  };
}

function partsView(
  s: CreatureState,
  d: Deal,
  drawings: Record<string, CreatureStroke[]>,
  results: PartOutcome[],
  veiled: CreaturePart[],
  showDrawings: boolean,
  words: string[],
  name: (id: string) => string,
): CreaturePartView[] {
  return d.parts.map((p) => {
    const r = results.find((x) => x.part === p.part);
    const guessed = r?.guessed ? d.options.find((o) => o.id === r.guessed) : null;
    const isVeiled = veiled.includes(p.part);
    return {
      part: p.part,
      artistId: p.userId,
      artist: name(p.userId),
      strokes: showDrawings ? (isVeiled ? [] : (drawings[p.userId] ?? [])) : null,
      submitted: !!drawings[p.userId],
      result: r ? { correct: r.correct, guessed: guessed ? (words[guessed.word] ?? '?') : null, actual: words[answerOf(s, d, p.part).word] ?? '?' } : null,
      veiled: isVeiled,
    };
  });
}

function interviewView(s: CreatureState, name: (id: string) => string): CreatureInterviewView | null {
  const iv = s.interview;
  if (!iv || s.phase !== 'interview' || !s.commission) return null;
  const votes = new Map(tally(iv).map((t) => [t.userId, t.votes]));
  return {
    stage: iv.stage,
    job: s.commission.job.title,
    applicant: iv.applicant,
    answered: Object.keys(iv.answers),
    voted: Object.keys(iv.votes),
    answers:
      iv.stage === 'vote'
        ? Object.entries(iv.answers)
            .sort((a, b) => a[1].at - b[1].at)
            .map(([userId, a]) => ({ userId, name: name(userId), question: s.commission!.job.questions[iv.questions[userId]!] ?? '', text: a.text, votes: votes.get(userId) ?? 0 }))
        : [],
  };
}

function verdictView(s: CreatureState, name: (id: string) => string): CreatureVerdict | null {
  const v = s.outcome?.verdict;
  if (!v) return null;
  return { ...v, best: v.best ? { name: name(v.best.userId), question: v.best.question, text: v.best.text, votes: v.best.votes } : null };
}

/** Your own word, part and drawing for the current creature; your question, answer and vote in the finale. */
export function creaturePrivateView(s: CreatureState, userId: string): CreaturePrivateView {
  const mine = s.phase === 'drawing' || s.phase === 'decode' ? partOf(s, userId) : null;
  const drawing = s.phase === 'drawing' || s.phase === 'decode' ? s.drawings[userId] : undefined;
  const iv = s.phase === 'interview' ? s.interview : null;
  const q = iv?.questions[userId];
  return {
    part: mine?.part ?? null,
    word: mine ? (s.commission?.words[mine.word] ?? null) : null,
    submitted: !!drawing,
    drawing: drawing ? drawing.map((x) => ({ ...x, p: [...x.p] })) : null,
    question: q !== undefined ? (s.commission?.job.questions[q] ?? null) : null,
    answer: iv?.answers[userId]?.text ?? null,
    votedFor: iv?.votes[userId] ?? null,
  };
}
