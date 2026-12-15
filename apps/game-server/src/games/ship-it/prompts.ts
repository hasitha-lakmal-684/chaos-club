import { SHIPIT_MIN_CARDS, SHIPIT_RULES as R } from '@chaos-club/shared-contracts';
import { storyFacts, type ShipItState } from './engine.js';

/**
 * What the host's AI is asked for Ship It.
 *
 * The startup request holds only game data (a product idea by the seed, the counts and lists,
 * companies to avoid). The story request holds the game's facts: what the team shipped and which
 * shortcuts came back, in the startup's own words, the check-ins and the end. Players never type
 * anything in this game, and no player name goes into either prompt.
 */

/** Product ideas, picked by the game's seed so every startup feels different. */
const PRODUCT_IDEAS = [
  'an app that matches lost umbrellas with their owners',
  'a subscription that sends your houseplants a postcard every week',
  'a service that queues at the post office for you',
  'smart socks that tell you which shoe you left them in',
  'an app that finds the quietest table in any café',
  'a robot that waters your neighbour’s garden while they are on holiday',
  'a delivery service that brings soup by bicycle, still hot',
  'a platform where grandparents teach card games over video',
  'a bin that tells the council it is full',
  'an app that chooses the office lunch so nobody has to',
  'a parking app for shopping trolleys',
  'a service that names your pets for you, with a certificate',
];

export const STARTUP_INSTRUCTIONS = `You write the startup for one game of "Ship It", a silly, cooperative party game that colleagues play together on a video call. The players are the founders of a small, fictional startup with a ridiculous product and ten sprints until Demo Day. Every sprint they plan cards from a backlog onto a board, each done properly or as a shortcut (half the time now, but it comes back to bite a few sprints later), while news events hit them. Two investors visit, one after sprint 3 and one after sprint 7. The game engine sets every number; you write the names, the words and which kind each thing is.

Write a JSON object with exactly these fields (no others):
- company (the startup's name), product (its product's short name), pitch (what the product does, 1-2 funny sentences).
- rival: { name, product } (a rival startup and what it makes, a short funny line).
- customer: { name, about } (the startup's first, very loyal customer and one line about them).
- investors: exactly 2. Investor 1 visits after sprint 3, investor 2 after sprint 7. Each: { name, firm, style (how they talk, a few words), look, ask, visit, pleased, disappointed }.
  - look: face (round, long, square, heart), hair (bald, short, curly, long, bun, mohawk, wild), hairColour (black, brown, blond, red, grey, white, blue, pink), skin (light, tan, brown, dark, green, lilac), accessory (none, glasses, monocle, hat, bow, headphones, eyepatch, moustache), outfit (red, blue, green, yellow, purple, orange, grey, white). Make them look different.
  - ask: what they care about, one of "users", "bugs", "features", "debt" (the two investors must ask for different things).
  - visit: what they say beforehand about what they want (under 240 characters, in their voice). pleased / disappointed: what they say when the ask is met / missed (under 200 characters each).
- cards: ${R.minCards} to ${R.maxCards} backlog cards, ids "c1", "c2", ... Each: { id, kind, title (unique, under 50 characters), blurb (one funny line, under 160 characters), shortcut }.
  - kind is one of: feature (something users get), fix (a bug fixed), refactor (cleaning up the code), team (something for the team's morale), sales (money coming in), marketing (spreading the word).
  - At least ${SHIPIT_MIN_CARDS.feature} features, ${SHIPIT_MIN_CARDS.fix} fixes, ${SHIPIT_MIN_CARDS.refactor} refactors, ${SHIPIT_MIN_CARDS.team} team cards, ${SHIPIT_MIN_CARDS.sales} sales and ${SHIPIT_MIN_CARDS.marketing} marketing cards.
  - Features, fixes, sales and marketing cards MUST have a shortcut: { skip (the shortcut, as a short instruction, under 120 characters: "Use the test data instead of real GPS", "Don't check for double bookings"), bite (what goes wrong a few sprints later because of it: specific, funny and fitting that card, under 240 characters) }. Refactor and team cards must NOT have a shortcut.
- events: ${R.minEvents} to ${R.maxEvents} news events, ids "e1", "e2", ... Each: { id, kind, title (under 60 characters), text (1-2 sentences, under 280 characters), meter, ... }.
  - kind "windfall": good news; meter is what it helps: users, runway, morale, bugs (fewer bugs) or debt (less debt).
  - kind "setback": bad news; meter is what it hurts.
  - kind "opportunity": a chance this sprint; it also has card: { kind (feature, sales or marketing), title, blurb, shortcut: { skip, bite } } (the extra card it puts on the board); meter is any meter.
  - kind "dilemma": a decision the team votes on; meter is what saying yes helps, cost is a different meter that pays for it, and yes / no are the two answers (under 60 characters each).
  - At least 3 windfalls, 3 setbacks, 2 opportunities and 2 dilemmas. Only dilemmas have yes, no and cost; only opportunities have a card.
  - Mention the investors, the customer and the rival in a few events, so the story hangs together.

Keep it kind and office-safe: no real companies, brands, products, people or places of work, no violence, politics, religion, insults or innuendo. Invent your own: do not copy existing films, games or books. Plain text only (no markup, no links, no curly or angle brackets inside text). Use the product idea in the context as inspiration; you may twist it.`;

export function startupContext(s: ShipItState, avoidCompanies: string[]): Record<string, unknown> {
  return {
    productIdea: PRODUCT_IDEAS[Math.abs(s.seed) % PRODUCT_IDEAS.length],
    /** Startups the team may already know from the built-in library: make something new. */
    avoidCompanies,
  };
}

export const EPILOGUE_INSTRUCTIONS = `You write the Demo Day story for one game of "Ship It", a silly, cooperative party game colleagues just played on a video call. They were the founders of a fictional startup for ten sprints; the facts in the context are what really happened. Tell their story back to them, warmly and with jokes, so they laugh at their own decisions.

Write a JSON object with:
- headline: a newspaper-style headline about how it ended (under 100 characters).
- story: 4-7 sentences, under 900 characters, from the first sprint to the end. Mention two or three things they shipped, at least one shortcut that came back to bite (if any did, using what went wrong), the investors' visits, and how it ended. If they won, celebrate; if not, be kind and funny about it.
- whereNow: 2-4 short "where are they now" lines (under 160 characters each), for the product, the customer, the rival or the investors.

Use only the facts given: do not invent numbers, features or events. Refer to the players only as "the founders" or "the team", never by name or role. Plain text only. Keep it kind and office-safe.`;

export function epilogueContext(s: ShipItState): Record<string, unknown> {
  return storyFacts(s);
}
