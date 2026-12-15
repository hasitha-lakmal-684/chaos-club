import type { CrewView, DayRecordView, PrivateView, RoleSummary, StoryEntryView } from '@chaos-club/shared-contracts';
import type { GameContent } from './content.js';
import { getChallenge, intelStatus, votesNeeded, type DayRecord, type StoryEntry, type WorldState } from './engine.js';

/**
 * Projections of the world state. The crew view must never contain an unshared clue; the
 * private view is only ever sent to its owner. Privacy tests depend on this split.
 */

export function roleSummary(content: GameContent, roleId: string): RoleSummary {
  const role = content.roles.get(roleId);
  return { id: roleId, name: role?.name ?? roleId, tagline: role?.tagline ?? '' };
}

export function planText(content: GameContent, challengeId: string, choices: Record<string, string>): string {
  const challenge = content.challenges.get(challengeId);
  if (!challenge) return '';
  return challenge.slots.map((s) => s.options.find((o) => o.id === choices[s.id])?.label ?? '?').join(' · ');
}

export function dayRecordView(content: GameContent, r: DayRecord, name: (id: string) => string): DayRecordView {
  return {
    day: r.day,
    challengeTitle: content.challenges.get(r.challengeId)?.title ?? r.challengeId,
    plan: planText(content, r.challengeId, r.choices),
    tier: r.tier,
    delta: { ...r.delta },
    proposedByName: name(r.proposedBy),
  };
}

export function storyEntryView(e: StoryEntry, name: (id: string) => string): StoryEntryView {
  return {
    id: e.id,
    day: e.day,
    kind: e.kind,
    title: e.title,
    text: e.text,
    delta: { ...e.delta },
    narratedByName: e.narratedBy ? name(e.narratedBy) : null,
    narrationPending: e.narrationPending,
  };
}

export function crewView(gameId: string, state: WorldState, content: GameContent, names: Map<string, string>): CrewView {
  const challenge = getChallenge(content, state.challenge.id);
  const clueText = new Map<string, { text: string; roleId: string }>();
  for (const [roleId, clues] of Object.entries(challenge.clues)) for (const c of clues) clueText.set(c.id, { text: c.text, roleId });
  const name = (id: string) => names.get(id) ?? 'Unknown';
  const intel = intelStatus(state, content);
  const contributions = new Map<string, number>();
  for (const c of state.challenge.sharedClues) contributions.set(c.userId, (contributions.get(c.userId) ?? 0) + 1);

  return {
    gameId,
    version: state.version,
    day: state.day,
    totalDays: content.challengeOrder.length,
    phase: state.phase,
    resources: { ...state.resources },
    crew: state.players.map((p) => ({
      userId: p.userId,
      displayName: name(p.userId),
      role: roleSummary(content, p.roleId),
      cluesShared: contributions.get(p.userId) ?? 0,
      stats: { ...p.stats },
    })),
    challenge: {
      id: challenge.id,
      title: challenge.title,
      briefing: challenge.briefing,
      slots: challenge.slots.map((s) => ({
        id: s.id,
        label: s.label,
        options: s.options.map((o) => ({ id: o.id, label: o.label, description: o.description })),
      })),
      sharedClues: state.challenge.sharedClues.map((c) => {
        const clue = clueText.get(c.clueId);
        return {
          clueId: c.clueId,
          text: clue?.text ?? '',
          roleName: roleSummary(content, clue?.roleId ?? '').name,
          sharedBy: c.userId,
          sharedByName: name(c.userId),
        };
      }),
      proposals: state.challenge.proposals.map((p) => ({
        proposalId: p.proposalId,
        proposedBy: p.userId,
        proposedByName: name(p.userId),
        choices: { ...p.choices },
        votes: Object.entries(state.challenge.votes)
          .filter(([, pid]) => pid === p.proposalId)
          .map(([uid]) => uid),
      })),
      intel: {
        minContributors: intel.minContributors,
        requiredRoles: intel.requiredRoles.map((r) => roleSummary(content, r)),
        contributors: intel.contributors,
        missingRoles: intel.missingRoles.map((r) => roleSummary(content, r)),
        met: intel.met,
      },
      votesNeeded: votesNeeded(state),
      outcome: state.challenge.outcome ? structuredClone(state.challenge.outcome) : null,
    },
    history: state.history.map((r) => dayRecordView(content, r, name)),
    story: state.story.map((e) => storyEntryView(e, name)),
    ready: [...state.ready],
    readyNeeded: votesNeeded(state),
    endReason: state.endReason,
  };
}

export function privateView(state: WorldState, content: GameContent, userId: string): PrivateView | null {
  const player = state.players.find((p) => p.userId === userId);
  if (!player) return null;
  const role = content.roles.get(player.roleId);
  const challenge = getChallenge(content, state.challenge.id);
  const shared = new Set(state.challenge.sharedClues.map((c) => c.clueId));
  return {
    role: { ...roleSummary(content, player.roleId), description: role?.description ?? '' },
    clues: (challenge.clues[player.roleId] ?? []).map((c) => ({ clueId: c.id, text: c.text, shared: shared.has(c.id) })),
  };
}
