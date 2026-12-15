import {
  describeRequirement,
  SPEC_COLORS,
  SPEC_ICONS,
  SPEC_KIND_WORDS,
  SPEC_KINDS,
  SPEC_RULES,
  specMood,
  type SpecRequirementShape,
} from '@chaos-club/shared-contracts';
import { screensFor, type SpecState, type SprintPlan } from './engine.js';

/**
 * What the host's AI is asked for Spec Telephone. Contexts hold only game content: a business
 * idea, the kit's words, the client's own requirements (which the client or a built-in file
 * wrote), screen titles, scores and which requirements were met. Never anything a player typed or
 * drew: no specs, no labels from builds, no sketches, not even display names. Answers are checked
 * against strict schemas and the line rules before they are used.
 */

/** Business ideas, picked by the game's seed. Fictional and office-safe. */
const IDEAS = [
  'a dragon-sitting service for busy wizards',
  'a retirement home for old robots',
  'a bakery run entirely by cats',
  'a dating agency for garden gnomes',
  'a moving company for hermit crabs',
  'a five-star hotel for houseplants',
  'a ghost-hunting agency that is afraid of ghosts',
  'a yoga studio for very stressed penguins',
  'a lost-and-found office for socks',
  'a cloud-shaping studio that sells custom clouds',
  'a gym for retired superheroes',
  'a hairdresser for sheep',
  'a library where the books borrow the people',
  'a weather shop that rents out rainy days',
  'a taxi service for snails who are always late',
  'a castle-cleaning company for absent-minded kings',
];

export const CLIENT_INSTRUCTIONS = `You write the client for one game of "Spec Telephone", a silly, cooperative party game that colleagues play together on a video call.

How the game works: the players are a small app agency. You are the client: an eccentric owner of a fictional business who wants an app. Each player's screen of the app goes down a chain: the PM reads the client's request and writes a short spec, a Designer sketches it from the spec alone, a Developer builds it from the sketch alone using a kit, and QA fixes it with the request in front of them. At the demo the game checks the build against the client's requirements. Over three sprints the client nags about what is missing, changes their mind and adds features: the game decides what changes and fills your voice templates in.

The kit (use only these words):
- kinds: ${SPEC_KINDS.join(', ')}
- colours: ${SPEC_COLORS.join(', ')}
- icons: ${SPEC_ICONS.join(', ')}
- positions: top, bottom

Write a JSON object with:
- company (3-60 characters), contact ("Name, Title", 3-60), app (the app's name, 2-40), pitch (one sentence, 10-240).
- intro: the kickoff email everyone reads (40-600 characters), in the client's voice, warm and eccentric. It must not list the requirements.
- screens: exactly the number in the context's "screens". Each: { title (3-40, unique), opener (the first sentence of that screen's request, 5-200), requirements (exactly 3), aside (optional red herring: something the client mentions that is not a requirement, 5-200), labels (4-6 spare labels for later features, 1-20 characters each) }.
- Each requirement: { kind, then exactly TWO of color, icon, label, where, then line }. label is 1-20 characters. where is "top" or "bottom"; at most one requirement per screen at the top and one at the bottom. Labels unique within a screen; spare labels must not repeat them.
- line: one sentence (10-220 characters) in the client's voice that names EVERY attribute of its requirement: the kind (or one of its words in the context's "kindWords"), the colour word, the icon word, the label exactly in double quotes, and the word "top" or "bottom". Example for { kind: "button", color: "purple", label: "Boo" }: A purple button that says "Boo", obviously.
- voice: lines the game fills in. {req} is replaced by a requirement in plain words (for example: a purple button that says "Boo", at the top); {old} and {new} by the old and new version.
  - nags: 3-6 lines, each containing {req}: the client nagging about something still missing.
  - changes: 3-6 lines, each containing {old} and {new}: the client changing their mind.
  - additions: 3-6 lines, each containing {req}: a new feature request.
  - reactions: { delighted, fine, upset }, 2-6 lines each (8-220 characters): what the client says when a screen is shown at the demo.
  - emails: { delighted, fine, upset }: the email at the start of sprints 2 and 3 after a demo that went that way (20-400 characters each).
  - renewed and fired: the closing letter when the agency keeps or loses the contract (20-500 characters each).

Every text is plain: no markup, no links, no emoji. Use the business idea in the context as inspiration; you may twist it. Make the requests chatty and specific, so a PM has to pick the requirements out from the waffle.

Keep it kind and office-safe: no real people, brands, companies, products, places of work, politics, religion, violence, insults or innuendo. Do not copy characters or settings from existing films, games, books or apps: invent your own.`;

/** `screens`: one per player (an event asks for the biggest crew's count). */
export function clientContext(s: SpecState, avoidCompanies: string[], screens = screensFor(s.players.length)): Record<string, unknown> {
  return {
    businessIdea: IDEAS[Math.abs(s.seed) % IDEAS.length],
    screens,
    kindWords: SPEC_KIND_WORDS,
    labelMaxChars: SPEC_RULES.labelMaxChars,
    avoidCompanies,
  };
}

export const SPRINT_INSTRUCTIONS = `You are the client in one game of "Spec Telephone", a silly, cooperative party game in which colleagues play a small app agency building your app. You just watched a demo of the latest sprint. The game has decided what you bring up next sprint; you only word it, in your own voice: the context has your company, your name, the app, and "voiceSamples" (things you have already said). Stay in character: the same personality, quirks and running jokes.

Write a JSON object with:
- email: your email to the team at the start of the next sprint (20-400 characters), reacting to the demo: the context's "lastDemo" says how it went overall and per screen. Do not list the requirements in it.
- lines: one entry for every item of every screen in the context, as { screen, req, line } with screen and req copied from the item. line is one or two sentences (10-220 characters) in your voice:
  - what "unmet": you are still waiting for it (nag).
  - what "changed": you changed your mind; it used to be "old" (plain words) and now must be the "requirement".
  - what "new": a new feature you want.
  Each line must name EVERY attribute in the item's "mustMention": the kind (or one of the item's "kindWords"), the colour word, the icon word, the label exactly in double quotes, and "top" or "bottom". A line that misses one is thrown away.

Plain text only: no markup, no links, no emoji. Keep it kind and office-safe.`;

/** The next sprint, as the client would put it: the plan's items with what each must mention. */
export function sprintContext(s: SpecState, plan: SprintPlan): Record<string, unknown> {
  const client = s.client!;
  const records = s.records[s.sprint - 1] ?? [];
  const mood = records.reduce((n, r) => n + r.score, 0) / Math.max(1, records.length);
  return {
    client: { company: client.company, contact: client.contact, app: client.app, pitch: client.pitch },
    // The client's own words (built-in or AI-written content, never a player's).
    voiceSamples: [client.intro, client.voice.nags[0], client.voice.changes[0], client.voice.emails[specMood(mood)]],
    nextSprint: plan.sprint,
    of: SPEC_RULES.sprints,
    lastDemo: {
      overall: specMood(mood),
      screens: records.map((r) => ({ title: s.screens[r.screen]?.title ?? '', percentOfWhatYouAskedFor: Math.round(r.score * 100), reaction: r.mood })),
    },
    screens: plan.screens.map((screen, i) => ({
      screen: i,
      title: screen.title,
      items: plan.items[i]!.map((item) => {
        const req = screen.reqs.find((r) => r.id === item.req)!;
        return {
          req: item.req,
          what: item.what,
          requirement: describeRequirement(req),
          ...(item.old ? { old: item.old } : {}),
          mustMention: mustMention(req),
          kindWords: SPEC_KIND_WORDS[req.kind],
        };
      }),
    })),
  };
}

function mustMention(r: SpecRequirementShape): Record<string, string> {
  return {
    kind: r.kind,
    ...(r.color ? { color: r.color } : {}),
    ...(r.icon ? { icon: r.icon } : {}),
    ...(r.label ? { label: `"${r.label}"` } : {}),
    ...(r.where ? { where: r.where } : {}),
  };
}
