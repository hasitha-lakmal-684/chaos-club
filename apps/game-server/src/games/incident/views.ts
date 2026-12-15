import { INCIDENT_RULES as R, type IncidentPrivateView, type IncidentView } from '@chaos-club/shared-contracts';
import { affectedNow, cluesOf, questionBudget, rolesOf, type IncidentState } from './engine.js';

/**
 * What each player may see. Clues are private until shared; the hidden tags on clues, the cause
 * of tonight's outage, what each member of staff knows and the culprit never leave the server
 * until the game reveals them (the debrief, the post-mortem's verdict).
 */

export function incidentView(gameId: string, s: IncidentState, names: Map<string, string>, now: number): IncidentView {
  const name = (id: string) => names.get(id) ?? 'Someone';
  const week = s.week;
  const night = week && s.phase !== 'week' ? week.nights[s.night - 1]! : null;
  const ns = s.nights[s.night - 1]!;
  const clueText = (id: string | null) => {
    if (!id || !week) return null;
    for (const n of week.nights) for (const c of n.clues) if (c.id === id) return c.text;
    return null;
  };
  const clueById = (id: string) => week?.nights.flatMap((n, i) => n.clues.map((c) => ({ c, night: i + 1 }))).find((x) => x.c.id === id);
  const author = (a: number | null) => (a === null ? 'deploy bot' : (week?.staff[a]?.name ?? 'someone'));

  return {
    kind: 'incident',
    gameId,
    version: s.version,
    serverNow: now,
    phase: s.phase,
    night: s.night,
    nights: R.nights,
    deadline: s.deadline,
    week: week
      ? {
          company: week.company,
          product: week.product,
          pitch: week.pitch,
          cto: week.cto,
          systems: week.systems.map((x) => ({ name: x.name, what: x.what })),
          staff: week.staff.map((x) => ({ name: x.name, job: x.job, look: x.look, personality: x.personality })),
        }
      : null,
    source: s.source,
    aiSeat: s.aiSeat ? name(s.aiSeat) : null,
    writing: s.phase === 'week' && !!s.writer,
    aiAnswers: s.aiMode,
    pending: s.pending ? { staff: s.pending.staff, askedBy: name(s.pending.by) } : null,
    players: s.players.map((userId) => ({ userId, displayName: name(userId), roles: rolesOf(s, userId) })),
    current:
      night && s.phase !== 'postmortem' && s.phase !== 'done'
        ? {
            title: night.title,
            symptom: night.symptom,
            changes: night.changes.map((c) => ({ id: c.id, time: c.time, author: author(c.author), what: c.what })),
            startedAt: ns.startedAt,
            penalty: ns.penalty,
            wrongFixes: ns.wrongFixes,
            affected: affectedNow(ns, now),
            resolved: ns.result !== null,
            proposals: ns.proposals.map((p) => ({ id: p.id, byName: name(p.by), system: p.system, action: p.action, change: p.change, agrees: [...p.agrees] })),
            board: ns.shared.map((x) => {
              const c = clueById(x.clue)!;
              return { id: x.clue, night: c.night, role: c.c.role, text: c.c.text, byName: name(x.by) };
            }),
            questionsLeft: Math.max(0, questionBudget(s) - ns.asked),
          }
        : null,
    transcript: s.transcript.map((x) => ({ night: x.night, staff: x.staff, askedBy: name(x.by), topic: x.topic, question: x.question, clueText: clueText(x.clue), answer: x.answer, admitted: x.admitted })),
    ready: s.phase === 'page' || s.phase === 'debrief' ? [...s.ready] : [],
    nightsDone: week
      ? s.nights.flatMap((n, i) => {
          if (n.result === null) return [];
          const w = week.nights[i]!;
          const change = w.changes.find((c) => c.id === w.cause.change);
          return [
            {
              night: i + 1,
              title: w.title,
              result: n.result,
              affected: n.affected ?? 0,
              minutes: Math.round((((n.endedAt ?? 0) - (n.startedAt ?? 0)) / 60000) * 10) / 10,
              wrongFixes: n.wrongFixes,
              rightChange: n.rightChange,
              cause: { system: w.cause.system, action: w.cause.action, change: w.cause.change, changeText: change ? `${change.time} ${change.what}` : '', explanation: w.cause.explanation },
              oddDetail: w.oddDetail.text,
            },
          ];
        })
      : [],
    weekBoard: week
      ? [
          ...s.nights.flatMap((n, i) => n.shared.map((x) => ({ id: x.clue, night: i + 1, kind: 'clue' as const, text: clueText(x.clue) ?? '' }))),
          ...s.nights.flatMap((n, i) => (n.result !== null ? [{ id: `o${i + 1}`, night: i + 1, kind: 'odd' as const, text: week.nights[i]!.oddDetail.text }] : [])),
        ]
      : [],
    findings: s.findings.map((f) => ({ id: f.id, byName: name(f.by), culprit: f.culprit, motive: f.motive, evidence: [...f.evidence], agrees: [...f.agrees] })),
    outcome:
      s.outcome && week
        ? {
            result: s.outcome.result,
            stars: s.outcome.stars,
            affected: s.outcome.affected,
            budget: R.slaBudget,
            slaHeld: s.outcome.slaHeld,
            culpritRight: s.outcome.culpritRight,
            motiveRight: s.outcome.motiveRight,
            evidenceRight: s.outcome.evidenceRight,
            culprit: week.staff[week.culprit.staff]!.name,
            motive: week.culprit.motive,
            confession: week.culprit.confession,
          }
        : null,
    hostId: s.hostId,
  };
}

export function incidentPrivateView(s: IncidentState, userId: string): IncidentPrivateView {
  const ns = s.nights[s.night - 1]!;
  const live = s.phase === 'page' || s.phase === 'night' || s.phase === 'debrief';
  const agree =
    s.phase === 'postmortem'
      ? (s.findings.find((f) => f.agrees.includes(userId))?.id ?? null)
      : (ns.proposals.find((p) => p.agrees.includes(userId))?.id ?? null);
  return {
    roles: rolesOf(s, userId),
    clues: live ? cluesOf(s, userId).map((c) => ({ id: c.id, role: c.role, text: c.text, shared: ns.shared.some((x) => x.clue === c.id) })) : [],
    agree,
  };
}

