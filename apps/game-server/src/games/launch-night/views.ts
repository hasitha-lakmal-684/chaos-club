import {
  LAUNCH_RULES,
  LAUNCH_STANDUP_EFFECT,
  LAUNCH_STANDUPS,
  type LaunchIncidentView,
  type LaunchPrivateView,
  type LaunchView,
} from '@chaos-club/shared-contracts';
import {
  actTitle,
  controlLabels,
  incidentHint,
  incidentText,
  orderTextFor,
  speakerName,
  standupFor,
  standupOpen,
  stormFixed,
  stormText,
  type LaunchState,
} from './engine.js';

/**
 * What players see. The shared view never contains panels or order texts: only the server knows
 * which order names which control. A player's private view holds their own panel and order.
 */

export function launchView(gameId: string, s: LaunchState, names: Map<string, string>, online: ReadonlySet<string>, now: number): LaunchView {
  const name = (id: string) => names.get(id) ?? 'Someone';
  /** Engine texts keep user ids as @placeholders. */
  const fill = (text: string) => text.replace(/@([\w-]+)/g, (_, id: string) => name(id));
  const standup = standupOpen(s) ? standupFor(s) : null;
  // Act 1 is the code freeze; the product is revealed at the first stand-up.
  const product = s.act >= 2 && s.product ? s.product : null;
  return {
    kind: 'launch-night',
    gameId,
    version: s.version,
    serverNow: now,
    phase: s.phase,
    paused: s.paused ? { reason: s.paused.reason, byName: s.paused.by ? name(s.paused.by) : null } : null,
    act: s.act,
    actsTotal: LAUNCH_RULES.acts,
    actTitle: actTitle(s),
    product: product
      ? { name: product.product.product.name, company: product.product.product.company, pitch: product.product.product.pitch, source: product.source }
      : null,
    speaker: { name: speakerName(s), line: fill(s.speaker.line), mood: s.speaker.mood },
    uptime: s.uptime,
    uptimeMax: s.uptimeMax,
    progress: s.progress,
    target: s.target,
    countdownMs: s.countdownEndsAt === null ? null : Math.max(0, s.countdownEndsAt - pausedNow(s, now)),
    crew: s.players.map((p) => {
      const order = s.orders.find((o) => o.holder === p);
      return {
        userId: p,
        displayName: name(p),
        role: s.roles[p] ?? 'Engineer',
        online: online.has(p),
        order: order ? { remainingMs: Math.max(0, order.deadline - pausedNow(s, now)), totalMs: order.totalMs } : null,
        stats: s.stats[p] ?? { done: 0, relayed: 0, missed: 0, strays: 0 },
      };
    }),
    ready: [...s.ready],
    log: s.log.map((e) => ({ ...e, text: fill(e.text) })),
    outcome: s.outcome,
    standup: standup
      ? {
          situation: standup.situation,
          options: LAUNCH_STANDUPS.map((id) => ({
            id,
            title: standup.options[id].title,
            effect: LAUNCH_STANDUP_EFFECT[id],
            votes: s.players.filter((p) => s.votes[p] === id),
          })),
        }
      : null,
    storm: s.storm
      ? {
          text: stormText(s.storm.kind),
          remainingMs: Math.max(0, s.storm.endsAt - pausedNow(s, now)),
          totalMs: s.storm.totalMs,
          fixed: s.storm.fixes.filter((f) => stormFixed(s, f)).length,
          total: s.storm.fixes.length,
        }
      : null,
    boosts: { pushbackMs: s.pushbackMs, intern: s.intern },
    design: {
      status: s.design.status,
      byName: s.design.providerUserId && (s.design.status === 'designing' || s.design.status === 'ai') ? name(s.design.providerUserId) : null,
    },
    incident: incidentView(s, name, fill, now),
    postmortem: s.postmortem
      ? {
          title: fill(s.postmortem.text.title),
          summary: fill(s.postmortem.text.summary),
          wentWell: s.postmortem.text.wentWell.map(fill),
          wentWrong: s.postmortem.text.wentWrong.map(fill),
          rootCause: fill(s.postmortem.text.rootCause),
          quote: fill(s.postmortem.text.quote),
          source: s.postmortem.source,
          byName: s.postmortem.providerUserId ? name(s.postmortem.providerUserId) : null,
          writing: s.postmortem.source === 'template' && s.postmortem.taskId !== null,
        }
      : null,
  };
}

/** The incident from the moment it starts: what's wrong, the suspects, the hints, and finally the cause. */
function incidentView(s: LaunchState, name: (id: string) => string, fill: (text: string) => string, now: number): LaunchIncidentView | null {
  const inc = s.incident;
  if ((inc.status !== 'active' && inc.status !== 'resolved') || inc.startedAt === null) return null;
  const text = incidentText(s);
  const end = inc.status === 'resolved' ? (inc.resolvedAt ?? now) : s.paused ? s.paused.at : now;
  const hint = incidentHint(s, inc.hints);
  return {
    status: inc.status,
    title: text.title,
    symptom: text.symptom,
    openMs: Math.max(0, end - inc.startedAt),
    hint: hint ? fill(hint) : null,
    hints: inc.hints,
    changeLog: s.changeLog.map((e) => ({ who: e.by ? name(e.by) : 'Nobody remembers', flag: e.name, value: e.on ? 'ON' : 'OFF' })),
    cause: inc.status === 'resolved' ? { flag: s.plant.flag, by: inc.resolvedBy ? name(inc.resolvedBy) : 'Someone' } : null,
  };
}

export function launchPrivateView(s: LaunchState, userId: string, now: number): LaunchPrivateView {
  const order = s.orders.find((o) => o.holder === userId);
  const text = order ? orderTextFor(s, order) : null;
  const mine = s.storm?.fixes.filter((f) => f.owner === userId) ?? null;
  return {
    role: s.roles[userId] ?? 'Engineer',
    panel: (s.panels[userId] ?? []).map((c) => ({ id: c.id, name: c.name, kind: c.kind, value: c.value, labels: controlLabels(c) })),
    order:
      order && text
        ? {
            id: order.id,
            kind: order.second ? 'merge' : order.ceo ? 'ceo' : 'normal',
            text,
            remainingMs: Math.max(0, order.deadline - pausedNow(s, now)),
            totalMs: order.totalMs,
          }
        : null,
    stormLeft: mine ? mine.filter((f) => !stormFixed(s, f)).length : null,
  };
}

/** While paused, timers stand still at the moment of the pause. */
function pausedNow(s: LaunchState, now: number): number {
  return s.paused ? s.paused.at : now;
}
