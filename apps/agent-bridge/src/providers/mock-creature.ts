import type { CreatureAiGuide, CreatureAiVerdict, CreatureCommission } from '@chaos-club/shared-contracts';

/**
 * Creature Lab without AI (tests and demos): a fixed commission, and field guides and letters
 * built from the task's context. Same shapes as the host's real AI returns.
 */
export const MOCK_CREATURE_COMMISSION: CreatureCommission = {
  title: 'The Lighthouse Companion',
  client: 'The Lonely Lighthouse Society',
  brief: 'A lighthouse keeper has asked for a creature to keep them company through the long winter. It should be cheerful, waterproof and good at listening.',
  words: [
    'a foghorn', 'a lost sock', 'a cold teacup', 'a bottled message', 'a creaky staircase', 'a wet dog',
    'a tangled fishing line', 'a crossword puzzle', 'a thieving seagull', 'a knitted jumper', 'a rescue boat', 'a soggy biscuit',
    'a postcard', 'a broken compass', 'a cosy blanket', 'an oil lantern', 'a leaky wellington', 'an anchor',
    'a crab', 'a life ring', 'a pair of binoculars', 'a rain cloud', 'a kettle', 'a jellyfish',
    'a treasure map', 'a sea captain hat', 'a seashell', 'a rowing oar',
  ],
  hybrids: ['pirate', 'clockwork', 'ghostly', 'woolly'],
  job: {
    title: 'Assistant Lighthouse Keeper',
    questions: [
      'How would you keep a lighthouse keeper company on a stormy night?',
      'What would you do if the light went out during a storm?',
      'Where do you see yourself in five years?',
      'What is your greatest weakness?',
      'Tell us about a time you handled conflict at work.',
      'How do you handle pressure and tight deadlines?',
      'What would your previous owner say about you?',
      'Describe your ideal working day.',
      'What salary are you expecting, in biscuits?',
      'Do you have any questions for us?',
    ],
  },
};

export function mockCreatureGuide(context: Record<string, unknown>): CreatureAiGuide {
  const parts = Array.isArray(context['parts']) ? (context['parts'] as { part?: string; realWord?: string; teamGuessed?: string | null; correct?: boolean }[]) : [];
  const first = String(parts[0]?.realWord ?? 'mystery').replace(/^(a|an|the)\s+/i, '');
  const miss = parts.find((p) => p.correct === false);
  return {
    name: `The Simulated ${first.charAt(0).toUpperCase()}${first.slice(1)}`.slice(0, 80),
    latin: 'Mockus simulatus',
    habitat: `Lives near ${String(context['client'] ?? 'the lab')}, mostly in test runs.`.slice(0, 200),
    diet: 'Feeds on fixtures and the occasional timeout.',
    weakness: 'Helpless against real AI.',
    entry: (miss
      ? `The team thought its ${miss.part} was ${miss.teamGuessed ?? 'nothing at all'}. It was ${miss.realWord}. (Simulated field guide.)`
      : 'Every part was recognised at once. (Simulated field guide.)'
    ).slice(0, 400),
  };
}

export function mockCreatureVerdict(context: Record<string, unknown>): CreatureAiVerdict {
  const name = String(context['creatureName'] ?? 'Creature');
  const job = String(context['job'] ?? 'the job');
  const hired = context['hired'] === true;
  return {
    letter: `Dear ${name},\n\nThank you for interviewing for ${job}. ${hired ? 'You start on Monday.' : 'We will not be taking things further.'}\n\nThe Interview Panel (simulated)`.slice(0, 800),
  };
}
