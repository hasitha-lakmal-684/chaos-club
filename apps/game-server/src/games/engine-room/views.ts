import { ENGINE_REPAIR_TEXT, ENGINE_REPAIRS, ENGINE_RULES, type EnginePrivateView, type EngineView } from '@chaos-club/shared-contracts';
import {
  activeVoyage,
  controlLabels,
  emergencyFixed,
  emergencyText,
  orderTextFor,
  shiftTitle,
  workshopOpen,
  type EngineState,
} from './engine.js';

/**
 * What players see. The shared view never contains panels or order texts: only the server knows
 * which order names which control. A player's private view holds their own panel and order.
 */

export function engineView(gameId: string, s: EngineState, names: Map<string, string>, online: ReadonlySet<string>, now: number): EngineView {
  const name = (id: string) => names.get(id) ?? 'Someone';
  // Shift 1 is the shakedown; the voyage (maybe still being designed) is revealed after it.
  const voyage = activeVoyage(s);
  return {
    kind: 'engine-room',
    gameId,
    version: s.version,
    serverNow: now,
    phase: s.phase,
    paused: s.paused ? { reason: s.paused.reason, byName: s.paused.by ? name(s.paused.by) : null } : null,
    shift: s.shift,
    shiftsTotal: ENGINE_RULES.shifts,
    shiftTitle: shiftTitle(s),
    ship: {
      name: voyage.ship,
      setting: voyage.setting,
      captain: activeVoyage(s).captain.name,
      source: s.voyage && s.shift >= 2 ? s.voyage.source : 'built-in',
    },
    hull: s.hull,
    hullMax: s.hullMax,
    progress: s.progress,
    target: s.target,
    countdownMs: s.countdownEndsAt === null ? null : Math.max(0, s.countdownEndsAt - pausedNow(s, now)),
    crew: s.players.map((p) => {
      const order = s.orders.find((o) => o.holder === p);
      return {
        userId: p,
        displayName: name(p),
        online: online.has(p),
        order: order ? { remainingMs: Math.max(0, order.deadline - pausedNow(s, now)), totalMs: order.totalMs } : null,
        stats: s.stats[p] ?? { done: 0, relayed: 0, missed: 0, strays: 0 },
      };
    }),
    ready: [...s.ready],
    chief: { ...s.chief },
    log: s.log.map((e) => ({ ...e, text: e.text.replace(/@([\w-]+)/g, (_, id: string) => name(id)) })),
    outcome: s.outcome,
    workshop: workshopOpen(s)
      ? {
          options: ENGINE_REPAIRS.map((id) => ({
            id,
            ...ENGINE_REPAIR_TEXT[id],
            votes: s.players.filter((p) => s.votes[p] === id),
          })),
        }
      : null,
    emergency: s.emergency
      ? {
          text: emergencyText(s.emergency.kind),
          remainingMs: Math.max(0, s.emergency.endsAt - pausedNow(s, now)),
          totalMs: s.emergency.totalMs,
          fixed: s.emergency.fixes.filter((f) => emergencyFixed(s, f)).length,
          total: s.emergency.fixes.length,
        }
      : null,
    boosts: { slowerClocksMs: s.slowerClocksMs, spareHand: s.spareHand },
    design: {
      status: s.design.status,
      byName: s.design.providerUserId && (s.design.status === 'designing' || s.design.status === 'ai') ? name(s.design.providerUserId) : null,
    },
  };
}

export function enginePrivateView(s: EngineState, userId: string, now: number): EnginePrivateView {
  const order = s.orders.find((o) => o.holder === userId);
  const text = order ? orderTextFor(s, order) : null;
  const mine = s.emergency?.fixes.filter((f) => f.owner === userId) ?? null;
  return {
    panel: (s.panels[userId] ?? []).map((c) => ({ id: c.id, name: c.name, kind: c.kind, value: c.value, labels: controlLabels(c) })),
    order:
      order && text
        ? {
            id: order.id,
            kind: order.second ? 'two-hander' : order.garbled ? 'static' : 'normal',
            text,
            remainingMs: Math.max(0, order.deadline - pausedNow(s, now)),
            totalMs: order.totalMs,
          }
        : null,
    emergencyLeft: mine ? mine.filter((f) => !emergencyFixed(s, f)).length : null,
  };
}

/** While paused, timers stand still at the moment of the pause. */
function pausedNow(s: EngineState, now: number): number {
  return s.paused ? s.paused.at : now;
}
