import type { ShipItCardKind, ShipItEpilogue, ShipItStartup } from '@chaos-club/shared-contracts';

/**
 * The simulated provider's Ship It: a valid startup built from a template, and a Demo Day story
 * built from the task's facts, so games and tests can run the "host's AI" path without any AI.
 */

const CARDS: Record<ShipItCardKind, string[]> = {
  feature: ['Snack radar', 'Group orders', 'Crisp ratings', 'Night delivery', 'Gift boxes', 'Allergy filter', 'Snack streaks', 'Office plans'],
  fix: ['Doubled crisps', 'Lost postcodes', 'Slow checkout', 'Wrong flavours', 'Login wobble'],
  refactor: ['Tidy the order code', 'Write real tests', 'Update the libraries', 'Merge the two databases'],
  team: ['Pizza Friday', 'A quiet afternoon', 'New office chairs'],
  sales: ['Corner shop deal', 'Gym partnership', 'Yearly plans'],
  marketing: ['Free sample day', 'Snack van tour', 'Referral crisps'],
};

export function mockShipItStartup(context: Record<string, unknown>): ShipItStartup {
  const idea = typeof context['productIdea'] === 'string' ? context['productIdea'] : 'snacks';
  let n = 0;
  const cards = (Object.entries(CARDS) as [ShipItCardKind, string[]][]).flatMap(([kind, titles]) =>
    titles.map((title) => ({
      id: `c${++n}`,
      kind,
      title,
      blurb: `${title}: a simulated card for rehearsals.`,
      ...(kind === 'refactor' || kind === 'team' ? {} : { shortcut: { skip: 'Skip the testing', bite: `${title} went wrong in a simulated way. Nobody is surprised.` } }),
    })),
  );
  const look = { face: 'round', hair: 'short', hairColour: 'brown', skin: 'tan', accessory: 'glasses', outfit: 'blue' } as const;
  return {
    company: 'Simulated Snacks Ltd',
    product: 'SnackDrop',
    pitch: `A box of snacks at your desk every morning. Inspired by ${idea.slice(0, 120)}. (Simulated startup: no AI.)`.slice(0, 240),
    rival: { name: 'Crumb Corp', product: 'snacks, but stale' },
    customer: { name: 'Mr Biscotti', about: 'Orders twice a day and reviews every crisp.' },
    investors: [
      { name: 'Ina Vest', firm: 'Sim Capital', style: 'brisk', look, ask: 'features', visit: 'Show me features after sprint three.', pleased: 'Features! I am in.', disappointed: 'No features, no money.' },
      { name: 'Otto Fund', firm: 'Mock Ventures', style: 'cheerful', look: { ...look, face: 'square', outfit: 'red' }, ask: 'users', visit: 'Users, users, users. Sprint seven.', pleased: 'Look at that curve!', disappointed: 'Too few users.' },
    ],
    cards,
    events: [
      { id: 'e1', kind: 'windfall', meter: 'users', title: 'A food blog likes you', text: 'A food blog writes about SnackDrop. Simulated sign-ups arrive.' },
      { id: 'e2', kind: 'windfall', meter: 'runway', title: 'A small grant', text: 'The simulated council gives SnackDrop a small grant.' },
      { id: 'e3', kind: 'setback', meter: 'bugs', title: 'A bad update', text: 'A simulated update breaks something small.' },
      { id: 'e4', kind: 'setback', meter: 'morale', title: 'The kettle breaks', text: 'The office kettle breaks. Morale suffers, in a simulated way.' },
      { id: 'e5', kind: 'opportunity', meter: 'users', title: 'A snack festival', text: 'A simulated snack festival wants a stand.', card: { kind: 'feature', title: 'Festival mode', blurb: 'A special festival menu.', shortcut: { skip: 'Build it on one van only', bite: 'Festival mode leaked to every order. Everyone got candyfloss.' } } },
      { id: 'e6', kind: 'opportunity', meter: 'runway', title: 'A hotel calls', text: 'A simulated hotel wants snacks in every room.', card: { kind: 'sales', title: 'Hotel deal', blurb: 'Snacks in every room.', shortcut: { skip: 'Sign without reading', bite: 'The hotel contract says we pay them. Oops.' } } },
      { id: 'e7', kind: 'dilemma', meter: 'users', cost: 'morale', title: 'A weekend launch', text: 'Launch in a new town this weekend?', yes: 'Launch', no: 'Wait' },
      { id: 'e8', kind: 'dilemma', meter: 'runway', cost: 'users', title: 'Raise the price', text: 'Raise the price a little?', yes: 'Raise it', no: 'Keep it' },
      { id: 'e9', kind: 'windfall', meter: 'morale', title: 'A thank-you card', text: 'Mr Biscotti sends a thank-you card.' },
      { id: 'e10', kind: 'setback', meter: 'users', title: 'Crumb Corp copies you', text: 'Crumb Corp launches the same thing, half price.' },
      { id: 'e11', kind: 'setback', meter: 'runway', title: 'Rent goes up', text: 'The landlord raises the rent.' },
      { id: 'e12', kind: 'dilemma', meter: 'morale', cost: 'runway', title: 'A team trip', text: 'A day out for the team?', yes: 'Go', no: 'Not now' },
    ],
  };
}

export function mockShipItEpilogue(context: Record<string, unknown>): ShipItEpilogue {
  const company = typeof context['company'] === 'string' ? context['company'] : 'The startup';
  const outcome = (context['outcome'] ?? {}) as { result?: unknown; users?: unknown };
  const won = outcome.result === 'victory';
  const users = typeof outcome.users === 'number' ? outcome.users.toLocaleString('en-GB') : 'some';
  return {
    headline: `${company} ${won ? 'wins Demo Day' : 'misses Demo Day'} (simulated)`.slice(0, 100),
    story: `The founders spent ten sprints building ${company}. They ended with ${users} users. This story was written by the simulated storyteller, not an AI.`,
    whereNow: ['The founders: telling everyone about it.', 'The product: still running, in simulation.'],
  };
}
