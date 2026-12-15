import {
  DEFAULT_OMEGA_THEME,
  OMEGA_ROLE_INFO,
  OMEGA_RULES,
  type OmegaPrivateView,
  type OmegaView,
} from '@chaos-club/shared-contracts';
import { decisionStep, intelFor, isTerminal, OPTION_IDS, type OmegaState } from './engine.js';

/**
 * What players may see. OMEGA's secrets (objective, strategy, core, unfound weaknesses, judging
 * criteria, solutions, option tiers) stay on the host until the game ends; only then is the
 * dossier revealed. Role intel goes only to its owner (and role partners) unless shared.
 */
export function omegaView(gameId: string, s: OmegaState, names: Map<string, string>): OmegaView {
  const name = (id: string) => names.get(id) ?? 'Unknown';
  const scenario = s.scenario;
  const over = isTerminal(s.phase);
  const challenge = s.challenge;
  return {
    kind: 'omega',
    gameId,
    version: s.version,
    phase: s.phase,
    round: s.round,
    step: decisionStep(s),
    protocol: s.protocol,
    protocolMax: OMEGA_RULES.protocolMax,
    weaknessesFound: s.discovered.length,
    weaknessesTotal: OMEGA_RULES.weaknesses,
    omega: scenario ? { codename: scenario.codename, archetype: scenario.personality.archetype, theme: scenario.theme ?? DEFAULT_OMEGA_THEME } : null,
    mission: scenario ? { ...scenario.mission } : null,
    challenge: challenge
      ? {
          round: challenge.round,
          title: challenge.data.title,
          situation: challenge.data.situation,
          objective: challenge.data.objective,
          // Fixed options are only offered when OMEGA can't judge free text. Tiers stay secret.
          options: s.aiMode ? [] : OPTION_IDS.map((id, i) => ({ id, text: challenge.data.options[challenge.optionOrder[i]!]!.text })),
          opportunity: challenge.opportunity,
        }
      : null,
    freeTextAllowed: s.aiMode,
    omegaThinking: s.phase === 'genesis' || s.phase === 'deliberation',
    pending: s.pending ? { userId: s.pending.userId, displayName: name(s.pending.userId), text: s.pending.text } : null,
    transmissions: s.transmissions.map((t) => ({ ...t })),
    discoveries: scenario
      ? s.discovered.map((d) => ({ round: d.round, name: scenario.weaknesses[d.weakness]!.name, reveal: scenario.weaknesses[d.weakness]!.reveal }))
      : [],
    sharedIntel: s.sharedIntel.map((i) => {
      const role = s.players.find((p) => p.userId === i.userId)?.roleId;
      return { userId: i.userId, displayName: name(i.userId), roleName: role ? OMEGA_ROLE_INFO[role].name : '', round: i.round, text: i.text };
    }),
    rounds: s.rounds.map((r) => ({
      round: r.round,
      title: r.title,
      decidedBy: name(r.userId),
      decision: r.decision,
      tier: r.tier,
      protocolBefore: r.protocolBefore,
      protocolAfter: r.protocolAfter,
      weaknessFound: r.found && scenario ? scenario.weaknesses[r.weakness]!.name : null,
      assessment: r.assessment,
    })),
    crew: s.players.map((p) => ({ userId: p.userId, displayName: name(p.userId), roleId: p.roleId, roleName: OMEGA_ROLE_INFO[p.roleId].name })),
    final:
      s.final && scenario
        ? {
            candidates: OPTION_IDS.map((id, i) => {
              const c = s.final!.order[i]!;
              const named = c === 0 ? scenario.core : scenario.decoys[c - 1]!;
              return { id, name: named.name, description: named.description };
            }),
            attemptsLeft: s.final.attemptsLeft,
            wrongPicks: [...s.final.wrong],
          }
        : null,
    outcome: over ? { result: s.phase as 'victory' | 'defeat', reason: s.endReason ?? '' } : null,
    dossier:
      over && scenario
        ? {
            codename: scenario.codename,
            archetype: scenario.personality.archetype,
            objective: scenario.objective,
            strategy: scenario.strategy,
            core: { ...scenario.core },
            decoys: scenario.decoys.map((d) => ({ ...d })),
            weaknesses: scenario.weaknesses.map((w, i) => ({ name: w.name, reveal: w.reveal, found: s.discovered.some((d) => d.weakness === i) })),
            source: s.source === 'ai' ? 'ai' : 'library',
          }
        : null,
  };
}

/** The caller's role and this round's intel. Null for someone who is not in the team. */
export function omegaPrivateView(s: OmegaState, userId: string, names: Map<string, string>): OmegaPrivateView | null {
  const me = s.players.find((p) => p.userId === userId);
  if (!me) return null;
  const info = OMEGA_ROLE_INFO[me.roleId];
  const live = s.phase === 'investigation' || s.phase === 'deliberation';
  return {
    roleId: me.roleId,
    roleName: info.name,
    roleBrief: info.brief,
    partners: s.players.filter((p) => p.roleId === me.roleId && p.userId !== userId).map((p) => names.get(p.userId) ?? 'Unknown'),
    intel: live ? intelFor(s, userId) : [],
    intelShared: s.sharedIntel.some((i) => i.userId === userId && i.round === s.round),
  };
}
