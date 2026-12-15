import { ENGINE_POOL_MIN } from '@chaos-club/shared-contracts';
import type { EngineState } from './engine.js';

/**
 * What the host's AI is asked when it designs an Engine Room voyage. The context holds only game
 * data (a theme idea, the crew size, the counts needed), never anything a player typed, so there
 * is nothing in it for a prompt injection to ride on. The answer is checked against the strict
 * EngineAiVoyage schema before it is used.
 */

/** How many names to ask for: comfortably above the pool minimums, so panels vary. */
export const VOYAGE_COUNTS = { button: 12, switch: 12, dial: 12, lever: 10, selector: 10 } as const satisfies Record<keyof typeof ENGINE_POOL_MIN, number>;

/** Theme ideas, picked by the game's seed so every voyage feels different. */
const THEMES = [
  'a submarine bakery delivering birthday cakes to a deep-sea town',
  'a ferry full of retired circus animals crossing a stormy lake',
  'an ice-cream truck that is also, somehow, a ship, racing a heatwave',
  'a cargo ship carrying the world’s largest jigsaw puzzle',
  'a cloud-ship collecting lost socks from the sky',
  'a lighthouse on wheels towed by a very nervous tugboat',
  'a pirate ship run by extremely polite librarians',
  'a space-trawler fishing for runaway comets',
  'a houseboat entered in an underwater flower show',
  'a tanker of hot chocolate heading for a frozen village',
  'a sushi conveyor belt that escaped and became a boat',
  'a ghost ship haunted by a choir of friendly seagulls',
  'a paddle steamer full of competitive knitters',
  'a hovercraft delivering a wedding cake across a swamp',
  'a research vessel studying a sea made entirely of jelly',
  'a tiny tugboat pulling a whole island to a new address',
];

export const VOYAGE_INSTRUCTIONS = `You design one voyage for "Engine Room Panic", a fast, silly, cooperative party game that colleagues play together on a video call.

How the game works: each player has a panel of controls (buttons, switches, dials, levers and three-stop selectors). Every few seconds each player gets an order such as "Set the Gravy Valve to 3", and the control is usually on someone else's panel, so players shout control names across the call. Your job is the content: the ship, the captain and every control name.

Write a JSON object with:
- ship: a funny ship name.
- setting: one or two sentences: where the ship is going, what it carries, and why it is in trouble.
- captain: { name, style } where style describes how the captain talks, in a few words.
- shiftTitles: exactly 3 short titles for the three legs of the voyage, getting more dramatic.
- controls: button (${VOYAGE_COUNTS.button} names), switch (${VOYAGE_COUNTS.switch}), dial (${VOYAGE_COUNTS.dial}), lever (${VOYAGE_COUNTS.lever}) and selector (${VOYAGE_COUNTS.selector} objects { name, stops }). Each selector has exactly 3 stops, 2 to 12 characters each, in a natural order (for example MILD, WARM, VOLCANIC).
- lines, in the captain's voice: shiftStart (4 to 6 lines), lowHull (4 to 6 lines, panicky), cleared (4 to 6 lines, relieved), won (one line), lost (one line). Each list line under 140 characters; won and lost under 200.

Control names are the heart of the game:
- 2 or 3 words, 3 to 24 characters, funny and in the voyage's theme ("Kraken Tickler", "Soup Pressure", "Duck Launcher").
- Easy to say out loud and easy to hear on a noisy call. Every name must sound clearly different from every other: avoid near-rhymes, and do not start more than two names with the same word.
- All names unique across all kinds. No numbers, no punctuation beyond spaces and hyphens.

Keep it kind and office-safe: no real people, brands, companies, places of work, politics, religion, violence, insults or innuendo. Do not copy ships, characters or settings from existing films, games or books: invent your own. Use the theme idea in the context as inspiration; you may twist it.`;

export function voyageContext(s: EngineState, seed: number): Record<string, unknown> {
  return {
    themeIdea: THEMES[Math.abs(seed) % THEMES.length],
    crewSize: s.players.length,
    counts: VOYAGE_COUNTS,
    /** Ships the team may already know from the built-in voyages: make something new. */
    avoidShipNames: [s.shakedown.voyage.ship, ...(s.fallback ? [s.fallback.voyage.ship] : [])],
  };
}
