import { SHIPIT_RULES as R, type ShipItCardInsight, type ShipItMeter, type ShipItPrivateView, type ShipItRole, type ShipItView } from '@chaos-club/shared-contracts';
import { capacity, card, checkinBar, costOf, eventEffects, eventOf, NOTE_HURT, rolesOf, used, type CardState, type ShipItState } from './engine.js';

/**
 * What each player may see. Every card's true numbers, when the sticky notes go off, next
 * sprint's news and the investors' asks stay on the server; each role sees only its own slice
 * (docs/ship-it-plan.md#roles-and-private-information).
 */

export function shipItView(gameId: string, s: ShipItState, names: Map<string, string>, now: number): ShipItView {
  const name = (id: string) => names.get(id) ?? 'Someone';
  const st = s.startup;
  const e = st && s.phase !== 'startup' && s.phase !== 'done' ? eventOf(s) : null;
  const votes = Object.entries(s.votes);
  return {
    kind: 'ship-it',
    gameId,
    version: s.version,
    serverNow: now,
    phase: s.phase,
    sprint: s.sprint,
    sprints: R.sprints,
    deadline: s.deadline,
    startup: st
      ? {
          company: st.company,
          product: st.product,
          pitch: st.pitch,
          rival: st.rival,
          customer: st.customer,
          investors: st.investors.map((i) => ({ name: i.name, firm: i.firm, style: i.style, look: i.look })),
        }
      : null,
    source: s.source,
    aiSeat: s.aiSeat ? name(s.aiSeat) : null,
    writing: s.phase === 'startup' && !!s.writer,
    players: s.players.map((userId) => ({ userId, displayName: name(userId), roles: rolesOf(s, userId) })),
    meters: { ...s.meters },
    target: R.usersTarget,
    capacity: capacity(s),
    used: s.phase === 'plan' ? used(s) : 0,
    event: e
      ? {
          id: e.id,
          kind: e.kind,
          title: e.title,
          text: e.text,
          effects: eventEffects(s),
          yes: e.yes ?? null,
          no: e.no ?? null,
          votes: { yes: votes.filter(([, v]) => v === 'yes').map(([u]) => name(u)), no: votes.filter(([, v]) => v === 'no').map(([u]) => name(u)) },
          decided: s.decided,
        }
      : null,
    board: s.board.map((id) => {
      const c = card(s, id);
      return {
        id,
        kind: c.kind,
        title: c.title,
        blurb: c.blurb,
        cost: c.cost,
        effects: c.shown.map((x) => ({ ...x })),
        shortcut: c.shortcut ? { cost: costOf(c, 'shortcut'), skip: c.shortcut.skip } : null,
        defuses: c.kind === 'refactor',
        extra: id.startsWith('x'),
      };
    }),
    plan: s.plan.map((p) => ({ ...p })),
    ship: s.ship.map(name),
    ready: s.phase === 'news' || s.phase === 'result' ? [...s.ready] : [],
    wall: s.notes.filter((n) => n.status === 'waiting').map((n) => ({ title: n.title, planted: n.planted })),
    last: s.last,
    history: s.history.map((h) => ({ sprint: h.sprint, meters: { ...h.meters } })),
    checkins: [...s.checkins],
    outcome:
      s.outcome && st
        ? {
            result: s.outcome.result,
            reason: s.outcome.reason,
            stars: s.outcome.stars,
            users: s.meters.users,
            target: R.usersTarget,
            healthyTeam: s.outcome.healthyTeam,
            cleanCode: s.outcome.cleanCode,
            notesLeft: s.notes.filter((n) => n.status === 'waiting').map((n) => ({ title: n.title, bite: n.bite })),
          }
        : null,
    epilogue: s.phase === 'done' ? s.epilogue : null,
    hostId: s.hostId,
  };
}

/** What a role knows about one card that the card doesn't say. */
function insights(c: CardState, role: ShipItRole): ShipItCardInsight[] {
  const truth = (meter: ShipItMeter) => c.truth.find((x) => x.meter === meter)?.amount ?? 0;
  const one = (meter: ShipItMeter, amount: number, shortcut = false): ShipItCardInsight => ({ card: c.id, role, meter, amount, shortcut });
  switch (role) {
    case 'designer':
      return c.kind === 'feature' ? [one('users', truth('users'))] : [];
    case 'growth':
      return c.kind === 'marketing' ? [one('users', truth('users'))] : [];
    case 'support':
      return c.kind === 'fix' ? [one('bugs', truth('bugs'))] : [];
    case 'people':
      return c.kind === 'feature' || c.kind === 'team' ? [one('morale', truth('morale'))] : [];
    case 'ceo':
      return c.kind === 'sales' ? [one('runway', truth('runway'))] : [];
    case 'cto':
      return [...(c.kind === 'refactor' ? [one('debt', truth('debt'))] : []), ...(c.shortcut ? [one('debt', c.shortcutDebt, true)] : [])];
  }
}

export function shipItPrivateView(s: ShipItState, userId: string): ShipItPrivateView {
  const roles = rolesOf(s, userId);
  const has = (r: ShipItRole) => roles.includes(r);
  const live = s.phase !== 'startup' && s.phase !== 'done' && !!s.startup;
  const waiting = s.notes.filter((n) => n.status === 'waiting');
  // The next check-in still to come (after this sprint's ship, or a later one).
  const ci = R.checkins.findIndex((c) => c.after >= s.sprint && !(c.after === s.sprint && s.phase === 'result'));
  const inv = ci !== -1 && s.startup ? s.startup.investors[ci]! : null;
  const remaining = R.sprints - s.sprint + (s.phase === 'result' ? 0 : 1);
  const next = s.sprint < R.sprints ? eventOf(s, s.sprint + 1) : null;
  const due = waiting.filter((n) => n.goesOff <= s.sprint);
  const trouble = new Map<ShipItMeter, number>();
  for (const n of due) for (const h of NOTE_HURT[n.kind]) trouble.set(h.meter, (trouble.get(h.meter) ?? 0) + 1);
  return {
    roles,
    cards: live ? s.board.flatMap((id) => roles.flatMap((r) => insights(card(s, id), r))) : [],
    nextCheckin:
      live && has('ceo') && inv ? { sprint: R.checkins[ci]!.after, investor: inv.name, ask: inv.ask, threshold: checkinBar(inv.ask, ci), visit: inv.visit } : null,
    forecast: live && has('ceo') ? Array.from({ length: Math.min(4, Math.max(0, remaining)) }, (_, k) => s.meters.runway - R.burn * (k + 1)) : null,
    notes: live && has('cto') ? waiting.map((n) => ({ title: n.title, inSprints: n.goesOff - s.sprint })) : null,
    nextEvent: live && has('growth') && next ? { title: next.title, kind: next.kind } : null,
    trouble: live && has('support') ? [...trouble].map(([meter, count]) => ({ meter, count })) : null,
  };
}
