import { ENGINE_POOL_MIN, LAUNCH_STANDUP_EFFECT } from '@chaos-club/shared-contracts';
import { actTitle, productName, type LaunchState } from './engine.js';

/**
 * What the host's AI is asked for Launch Night. Contexts hold only game data (a theme idea, counts,
 * the planted flag, what happened, people by their role), never anything a player typed, not even
 * display names, so there is nothing in them for a prompt injection to ride on. Answers are
 * checked against strict schemas before they are used.
 */

/** How many controls to ask for: comfortably above the pool minimums, so panels vary. */
export const PRODUCT_COUNTS = { button: 12, switch: 12, dial: 12, lever: 10, selector: 10 } as const satisfies Record<keyof typeof ENGINE_POOL_MIN, number>;

/** Product ideas, picked by the game's seed so every night feels different. */
const IDEAS = [
  'a smart umbrella that refuses to open if it thinks you are being dramatic',
  'a social network for office chairs',
  'an app that translates what your cat is thinking into formal business emails',
  'a toaster that live-streams breakfast to a global audience',
  'a fitness tracker for houseplants',
  'a doorbell that interviews visitors before letting them in',
  'a parking app where cars bid for spaces in an auction',
  'a lunchbox that reviews your sandwiches out loud',
  'a dating app for lost socks',
  'a weather service that sends apology letters for bad days',
  'a self-driving shopping trolley with opinions',
  'a karaoke machine for meetings that scores how well people agree',
  'a smart pillow that books your dreams like a travel agent',
  'a subscription service delivering one surprising vegetable a day',
  'a robot vacuum that writes poetry about what it finds',
  'a bike lock that only opens if you compliment it',
];

export const PRODUCT_INSTRUCTIONS = `You write the product for one game of "Launch Night", a fast, silly, cooperative party game that colleagues play together on a video call.

How the game works: the players are the on-call team for the launch of a ridiculous product. Each player looks after one part of the system and has a panel of controls: buttons, feature flags (ON/OFF), replica counts (0-4), sliders (LOW/MID/HIGH) and three-stop selectors. Every few seconds each player gets an order such as "Switch the Kale Detector ON", and the control is usually on someone else's panel, so players shout control names across the call. Act 1 (the code freeze) used the platform's usual controls; your product takes over for acts 2, 3 and 4. Between acts the team holds a stand-up and votes on one of three options. In act 3 there is an incident, caused by a feature flag that someone flipped during the code freeze; the context tells you which flag. The team must work out which flag it was from the symptom.

Write a JSON object with:
- product: { name, company, pitch }. A funny product name and a made-up company. pitch: one or two sentences: what it is and why tonight's launch is a big deal. Use the product idea in the context as inspiration; you may twist it.
- cto: { name, style }: the product's CTO, who talks to the team all night. style: how they talk, in a few words.
- actTitles: exactly 3 short titles for acts 2, 3 and 4 (go-live, the incident, the final push), getting more dramatic.
- controls: button (${PRODUCT_COUNTS.button}), switch (${PRODUCT_COUNTS.switch}), dial (${PRODUCT_COUNTS.dial}), lever (${PRODUCT_COUNTS.lever}) and selector (${PRODUCT_COUNTS.selector}). Each is { name, buzz }; each selector also has stops: exactly 3 stops, 2 to 12 characters each, in a natural order (for example MILD, WARM, VOLCANIC).
- standups: exactly 3, before acts 2, 3 and 4. Each is { situation, options: { hotfix, pushback, intern } }. situation: one or two sentences about what is going on with the product right now. Each option is { title, after }: title is what the team could do (under 60 characters), after is what the CTO says at the start of the next act if the team chose it (under 160 characters). The options always have these effects, so the titles must fit them: hotfix = ${LAUNCH_STANDUP_EFFECT.hotfix} (a quick fix); pushback = ${LAUNCH_STANDUP_EFFECT.pushback} (buying time); intern = ${LAUNCH_STANDUP_EFFECT.intern} (someone extra to catch a slip).
- lines, in the CTO's voice: actStart (4 to 6 lines), lowUptime (4 to 6 lines, panicky), cleared (4 to 6 lines, relieved), won (one line), lost (one line). Each list line under 140 characters; won and lost under 200.
- incident: { title, symptom }: what the planted flag (in the context) is doing to this product in act 3. title under 60 characters. symptom: one or two sentences, under 200 characters, describing what users see. It must point at the flag (a clever team should be able to connect the two) without naming the flag.

Control names are the heart of the game:
- 2 or 3 words, 3 to 24 characters, funny and in the product's world ("Kale Detector", "Snack Shamer", "Fridge Voice").
- Easy to say out loud and easy to hear on a noisy call. Every name must sound clearly different from every other: avoid near-rhymes, and do not start more than two names with the same word.
- All names unique across all kinds, and none of the names in the context's avoidNames. No numbers, no punctuation beyond spaces and hyphens.
- buzz is the same control in corporate jargon, starting with "the", 6 to 60 characters: a paraphrase a clever listener could match to the name ("Cache Warmer" -> "the thermal pre-hydration layer", "Snack Shamer" -> "the behavioural nudge engine"). Never repeat the control's own words in its buzz.

Keep it kind and office-safe: no real people, brands, companies, products, places of work, politics, religion, violence, insults or innuendo. Do not copy products, characters or settings from existing films, games, books or apps: invent your own.`;

export function productContext(s: LaunchState, seed: number, avoidNames: string[]): Record<string, unknown> {
  const flag = s.codeFreeze.pack.plantable.find((x) => x.flag === s.plant.flag);
  return {
    productIdea: IDEAS[Math.abs(seed) % IDEAS.length],
    teamSize: s.players.length,
    counts: PRODUCT_COUNTS,
    plantedFlag: { name: s.plant.flag, whatItDidInTheBuiltInVersion: flag?.symptom ?? '' },
    avoidNames,
  };
}

export const POSTMORTEM_INSTRUCTIONS = `You write the post-mortem for one finished game of "Launch Night", a silly, cooperative party game in which colleagues were the on-call team for a ridiculous product's launch night. The players are reading it together at the end of the game, so make it short and funny, in the voice of a slightly over-serious incident review.

The context has the facts, decided by the game: the product, whether the launch survived, the uptime, how far the team got, the act 3 incident (which flag caused it, who flipped it during the code freeze and who found it, by their role), the stand-up decisions, and each role's figures. Keep every fact exactly as given. Refer to people only by their role (for example "Backend" or "the DevOps engineer"). Never invent names.

Write a JSON object with:
- title: under 80 characters.
- summary: two or three sentences, 20 to 600 characters.
- wentWell: 1 to 3 short points (each under 160 characters).
- wentWrong: 1 to 3 short points (each under 160 characters). Be gentle: tease the situation, never a person.
- rootCause: one sentence under 240 characters, naming the flag.
- quote: the CTO's closing line, in their voice, under 200 characters.

Plain text only. Keep it kind and office-safe.`;

/** The facts for the post-mortem, with people as roles. */
export function postmortemContext(s: LaunchState): Record<string, unknown> {
  const role = (id: string | null) => (id ? (s.roles[id] ?? 'someone') : 'nobody remembers who');
  const inc = s.incident;
  const p = s.product?.product;
  return {
    product: { name: productName(s), pitch: p?.product.pitch ?? '', cto: p?.cto ?? s.codeFreeze.pack.lead },
    result: s.phase === 'victory' ? 'the launch survived the night' : `outage in act ${s.act} (${actTitle(s)})`,
    uptimePercent: Math.round((100 * s.uptime) / s.uptimeMax),
    actsCompleted: s.phase === 'victory' ? 4 : s.act - 1,
    incident: {
      flag: s.plant.flag,
      flippedDuringCodeFreezeBy: role(s.plant.by),
      happened: inc.status === 'active' || inc.status === 'resolved',
      prevented: inc.status === 'prevented',
      foundBy: inc.status === 'resolved' ? role(inc.resolvedBy) : null,
      secondsToFind: inc.resolvedAt !== null && inc.startedAt !== null ? Math.round((inc.resolvedAt - inc.startedAt) / 1000) : null,
      hintsNeeded: inc.hints,
    },
    standupDecisions: s.decisions.map((d) => ({ beforeAct: d.beforeAct, decided: d.title })),
    roles: s.players.map((id) => ({ role: s.roles[id], ...s.stats[id] })),
  };
}
