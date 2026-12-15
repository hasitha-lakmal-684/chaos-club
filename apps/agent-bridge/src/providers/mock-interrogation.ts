import type { InterrogationCase, SuspectAnswer } from '@chaos-club/shared-contracts';

/**
 * The simulated provider's Interrogation: a fixed, valid case and answers built from the task's
 * context, so games and tests can run the "host's AI plays the suspects" path without any AI.
 */

const lines = (who: string) => ({
  alibi: `${who}: I told you where I was. Check your notes, detective.`,
  incident: `${who}: A stapler, gone? In this economy? Shocking.`,
  others: `${who}: I keep myself to myself. Mostly. Ask the others.`,
  crack: `${who}: Fine! I was not where I said I was. Happy now?`,
  deny: `${who}: That card means nothing to me. Next question.`,
});

export const MOCK_INTERROGATION_CASE: InterrogationCase = {
  title: 'The Vanishing Stapler',
  setting: 'A simulated office on a simulated space station, where the only stapler that works is treated like treasure. (Simulated case: no AI.)',
  incident: 'The golden stapler vanished from the supply cupboard between nine and ten in the evening. Four people were still on the station deck.',
  suspects: [
    {
      id: 's1',
      name: 'Dot Paperclip',
      role: 'The supply keeper',
      look: { face: 'round', hair: 'bun', hairColour: 'grey', skin: 'light', accessory: 'glasses', outfit: 'purple' },
      personality: 'Prim, precise and easily offended',
      alibi: 'Says she was counting envelopes in the mail room all evening.',
      secret: 'She was asleep in the mail room, snoring on a pile of envelopes.',
      knows: [
        { id: 'f1', topic: 'incident', text: 'The supply cupboard was locked at nine with the only key.' },
        { id: 'f2', topic: 'others', text: 'Gus asked to borrow the stapler three times this week.' },
      ],
      lines: lines('Dot'),
    },
    {
      id: 's2',
      name: 'Gus Laminate',
      role: 'The intern',
      look: { face: 'long', hair: 'wild', hairColour: 'red', skin: 'tan', accessory: 'headphones', outfit: 'orange' },
      personality: 'Eager, jumpy and talks too fast',
      alibi: 'Says he was at the gym on deck two from nine until half past ten.',
      secret: 'He borrowed the spare key at half past nine, took the stapler for his poster project, and hid it in his sock drawer.',
      knows: [
        { id: 'f3', topic: 'alibi', text: 'The gym on deck two has a sign-in sheet.' },
        { id: 'f4', topic: 'others', text: 'Rhea was in the kitchen making toast at half past nine.' },
      ],
      lines: lines('Gus'),
    },
    {
      id: 's3',
      name: 'Rhea Toner',
      role: 'The night manager',
      look: { face: 'square', hair: 'short', hairColour: 'black', skin: 'dark', accessory: 'hat', outfit: 'blue' },
      personality: 'Calm, dry and slightly bored',
      alibi: 'Says she was doing rounds on the upper deck the whole evening.',
      secret: 'She was in the kitchen eating the last of the birthday cake.',
      knows: [
        { id: 'f5', topic: 'incident', text: 'A spare key to the cupboard hangs in the kitchen.' },
        { id: 'f6', topic: 'others', text: 'Gus came into the kitchen at half past nine, out of breath.' },
      ],
      lines: lines('Rhea'),
    },
    {
      id: 's4',
      name: 'Milo Binder',
      role: 'The accountant',
      look: { face: 'heart', hair: 'curly', hairColour: 'brown', skin: 'brown', accessory: 'moustache', outfit: 'green' },
      personality: 'Grumpy, suspicious and loves numbers',
      alibi: 'Says he was working late at his desk until ten.',
      secret: 'He was in the observation lounge practising the trumpet.',
      knows: [
        { id: 'f7', topic: 'alibi', text: 'The desk lamps on the office deck turn off by themselves at nine.' },
        { id: 'f8', topic: 'incident', text: 'Gus is making a giant poster for the station fair.' },
      ],
      lines: lines('Milo'),
    },
  ],
  motives: [
    { id: 'm1', text: 'To sell the stapler to a collector' },
    { id: 'm2', text: 'To get back at the supply keeper' },
    { id: 'm3', text: 'To finish a giant poster for the station fair' },
    { id: 'm4', text: 'To stop anyone stapling the overtime forms' },
  ],
  evidence: [
    { id: 'e1', title: 'Mail room camera', text: 'The mail room camera shows Dot lying very still on the envelopes from nine until ten.', contradicts: ['s1'], key: false },
    { id: 'e2', title: 'Gym sign-in sheet', text: 'Nobody signed in at the deck two gym after eight in the evening.', contradicts: ['s2'], key: false },
    { id: 'e3', title: 'Kitchen crumbs', text: 'Cake crumbs and a manager badge were found on the kitchen counter at ten.', contradicts: ['s3'], key: false },
    { id: 'e4', title: 'Lounge noise log', text: 'Loud trumpet noises came from the observation lounge from nine until ten.', contradicts: ['s4'], key: false },
    { id: 'e5', title: 'Key hook', text: 'The kitchen key hook was empty at half past nine and full again at ten.', contradicts: [], key: true },
    { id: 'e6', title: 'Sock drawer', text: 'A gold-coloured shape was seen in the intern sock drawer during a fire drill.', contradicts: [], key: true },
    { id: 'e7', title: 'Poster plans', text: 'A sketch of a giant poster needing many staples was pinned above the intern desk.', contradicts: [], key: false },
    { id: 'e8', title: 'Cupboard lock', text: 'The cupboard lock shows no damage: it was opened with a key.', contradicts: [], key: false },
    { id: 'e9', title: 'Collector advert', text: 'An advert offers good money for rare golden stationery.', contradicts: [], key: false },
    { id: 'e10', title: 'Overtime forms', text: 'The overtime forms are due tomorrow and need stapling.', contradicts: [], key: false },
    { id: 'e11', title: 'Complaint note', text: 'Someone left a note saying the supply keeper is far too strict.', contradicts: [], key: false },
    { id: 'e12', title: 'Deck schedule', text: 'Only four people were on the station deck after nine in the evening.', contradicts: [], key: false },
  ],
  culpritId: 's2',
  motiveId: 'm3',
  solution: 'Gus took the spare key from the kitchen at half past nine, opened the cupboard and took the stapler for his giant fair poster. He hid it in his sock drawer and put the key back by ten.',
  confession: 'I just needed SO many staples! The poster was going to be magnificent!',
};

interface AnswerContext {
  you?: { name?: unknown; knows?: unknown; isCulprit?: unknown };
  conversationSoFar?: unknown;
  shownCard?: unknown;
  cardBreaksYourStory?: unknown;
  crackLine?: unknown;
}

/** A simulated suspect's reply. It never repeats the question (player text). */
export function mockSuspectAnswer(context: Record<string, unknown>): SuspectAnswer {
  const c = context as AnswerContext;
  const name = String(c.you?.name ?? 'The suspect').slice(0, 40);
  const culprit = c.you?.isCulprit === true;
  if (c.cardBreaksYourStory === true) {
    return { answer: String(c.crackLine ?? 'Fine! I was not where I said I was!').slice(0, 300), stress: 3, lying: false, revealedFactIds: [] };
  }
  if (c.shownCard) {
    return { answer: `${name} glances at the card. "Never seen that before. Next question." (Simulated suspect: no AI.)`, stress: culprit ? 2 : 1, lying: culprit, revealedFactIds: [] };
  }
  const knows = Array.isArray(c.you?.knows) ? (c.you.knows as { id?: unknown; text?: unknown }[]) : [];
  const asked = Array.isArray(c.conversationSoFar) ? c.conversationSoFar.length : 0;
  const fact = knows.length ? knows[asked % knows.length] : undefined;
  if (!fact || typeof fact.id !== 'string') {
    return { answer: `${name} shrugs. "I have nothing to add." (Simulated suspect: no AI.)`, stress: culprit ? 1 : 0, lying: culprit, revealedFactIds: [] };
  }
  return {
    answer: `${name}: "Well, since you ask: ${String(fact.text ?? '').slice(0, 200)}" (Simulated suspect: no AI.)`,
    stress: culprit ? 2 : 1,
    lying: false,
    revealedFactIds: [fact.id],
  };
}
