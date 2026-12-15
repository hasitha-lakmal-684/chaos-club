import {
  INTERROGATION_RULES,
  type InterrogationEvidenceView,
  type InterrogationPrivateView,
  type InterrogationView,
} from '@chaos-club/shared-contracts';
import { confirmationsNeeded, questionsPerRound, type InterrogationState } from './engine.js';

/**
 * What players see. Cards in someone's hand stay private (only the count is shared); the truth
 * (culprit, motive, secrets, solution) appears only once the case is closed.
 */

function card(s: InterrogationState, id: string): InterrogationEvidenceView {
  const e = s.case!.evidence.find((x) => x.id === id)!;
  return { id: e.id, title: e.title, text: e.text };
}

export function interrogationView(gameId: string, s: InterrogationState, names: Map<string, string>): InterrogationView {
  const name = (id: string) => names.get(id) ?? 'Someone';
  const c = s.case;
  const closed = s.phase === 'solved' || s.phase === 'unsolved';
  return {
    kind: 'interrogation',
    gameId,
    version: s.version,
    phase: s.phase,
    round: s.round,
    roundsTotal: INTERROGATION_RULES.rounds,
    questionsLeft: s.questionsLeft,
    questionsPerRound: questionsPerRound(s),
    aiMode: s.aiMode,
    caseSource: s.source,
    aiSeat: s.aiSeat ? name(s.aiSeat) : null,
    case: c ? { title: c.title, setting: c.setting, incident: c.incident, motives: c.motives.map((m) => ({ ...m })) } : null,
    suspects: c
      ? c.suspects.map((x) => ({
          id: x.id,
          name: x.name,
          role: x.role,
          look: { ...x.look },
          personality: x.personality,
          alibi: x.alibi,
          stress: s.suspects[x.id].stress,
          cracked: s.suspects[x.id].cracked,
          revealed: s.suspects[x.id].revealed.map((f) => x.knows.find((k) => k.id === f)?.text ?? '').filter(Boolean),
        }))
      : [],
    transcript: s.transcript.map((e) => ({
      id: e.id,
      round: e.round,
      askerName: name(e.askerId),
      suspectId: e.suspectId,
      question: e.question,
      shownEvidence: e.evidenceId && c ? card(s, e.evidenceId) : null,
      answer: e.answer,
      stress: e.stress,
      lying: e.lying,
      cracked: e.cracked,
    })),
    board: c ? s.board.map((b) => ({ ...card(s, b.evidenceId), sharedBy: name(b.userId) })) : [],
    hands: s.players.map((p) => ({ userId: p, displayName: name(p), cards: s.hands[p]?.length ?? 0 })),
    accusation:
      s.accusation && c
        ? {
            proposalId: s.accusation.proposalId,
            proposedBy: name(s.accusation.proposedBy),
            suspectId: s.accusation.suspectId,
            motiveId: s.accusation.motiveId,
            evidence: s.accusation.evidenceIds.map((id) => card(s, id)),
            confirmedBy: s.accusation.confirmedBy.map(name),
            needed: confirmationsNeeded(s),
          }
        : null,
    outcome:
      closed && c && s.outcome
        ? {
            solved: s.outcome.solved,
            stars: s.outcome.stars,
            culpritId: c.culpritId,
            motive: c.motives.find((m) => m.id === c.motiveId)!.text,
            keyEvidence: c.evidence.filter((e) => e.key).map((e) => card(s, e.id)),
            solution: c.solution,
            confession: c.confession,
            secrets: c.suspects.map((x) => ({ suspectId: x.id, secret: x.secret })),
          }
        : null,
  };
}

export function interrogationPrivateView(s: InterrogationState, userId: string): InterrogationPrivateView {
  return { hand: s.case ? (s.hands[userId] ?? []).map((id) => card(s, id)) : [] };
}
