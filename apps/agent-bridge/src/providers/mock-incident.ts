import { INCIDENT_ROLES, type IncidentFixAction, type IncidentStaffAnswer, type IncidentWeek } from '@chaos-club/shared-contracts';

/**
 * The simulated provider's 3 AM Incident: a valid week built from a template, and staff answers
 * built from the task's context, so games and tests can run the "host's AI" path without any AI.
 */

const SYSTEMS = [
  { name: 'Checkout', what: 'Takes the money for every snack box.' },
  { name: 'Menu Service', what: 'Lists this week’s snacks.' },
  { name: 'Snack Database', what: 'Remembers every order and every subscriber.' },
  { name: 'Push Alerts', what: 'Tells subscribers their box is on its way.' },
  { name: 'Image Cache', what: 'Keeps the snack photos fast.' },
  { name: 'Courier Planner', what: 'Plans the morning rounds.' },
];

const STAFF: IncidentWeek['staff'] = [
  { name: 'Ada Crumb', job: 'Backend developer', look: { face: 'round', hair: 'bun', hairColour: 'black', skin: 'brown', accessory: 'glasses', outfit: 'green' }, personality: 'cheerful and fast-talking', shrugs: ['Not my bit, sorry!', 'Never seen that before. Is that bad?'] },
  { name: 'Bram Toast', job: 'Database administrator', look: { face: 'square', hair: 'short', hairColour: 'grey', skin: 'light', accessory: 'moustache', outfit: 'grey' }, personality: 'gruff, as few words as possible', shrugs: ['Not mine.', 'Ask someone awake.'] },
  { name: 'Cleo Jam', job: 'Product manager', look: { face: 'heart', hair: 'long', hairColour: 'red', skin: 'tan', accessory: 'none', outfit: 'yellow' }, personality: 'turns everything into a meeting', shrugs: ['Can we take that offline?', 'Let me check my notes. In the morning.'] },
  { name: 'Dex Waffle', job: 'Junior developer', look: { face: 'long', hair: 'wild', hairColour: 'blue', skin: 'light', accessory: 'headphones', outfit: 'orange' }, personality: 'nervous, apologises a lot', shrugs: ['Sorry, I don’t know that one.', 'Was that me? I hope that wasn’t me.'] },
  { name: 'Effie Scone', job: 'Data scientist', look: { face: 'round', hair: 'curly', hairColour: 'blond', skin: 'dark', accessory: 'hat', outfit: 'purple' }, personality: 'vague and a little too relaxed', shrugs: ['Hmm. Interesting graph.', 'No idea. Probably fine.'] },
];
const CULPRIT = 4;

interface NightPlan {
  title: string;
  symptom: string;
  system: number;
  action: IncidentFixAction;
  causeWhat: string;
  causeAuthor: number | null;
  odd: { text: string; staff: number };
}

const NIGHTS: NightPlan[] = [
  { title: 'Monday: nobody can pay', symptom: 'Checkout spins forever, then says the snack does not exist.', system: 2, action: 'rollback', causeWhat: 'Snack Database: connection limit raised from 100 to 5,000', causeAuthor: 1, odd: { text: 'The database’s busiest visitor all night was a laptop called EFFIE-LAPTOP.', staff: CULPRIT } },
  { title: 'Wednesday: alerts every minute', symptom: 'Every subscriber gets a "your box is on its way" alert once a minute.', system: 3, action: 'flag-off', causeWhat: 'Push Alerts: new flag "nudge-test" turned on', causeAuthor: null, odd: { text: 'The flag was added by a team called "SnackBrain" that is not on any org chart.', staff: CULPRIT } },
  { title: 'Friday: every photo is a sock', symptom: 'Every snack on the menu shows the same photo of a sock.', system: 4, action: 'flush-cache', causeWhat: 'Image Cache: cache key shortened to save memory', causeAuthor: 3, odd: { text: 'The sock in the photo belongs to Dex, who left it in the office.', staff: 3 } },
];

function night(k: number, plan: NightPlan): IncidentWeek['nights'][number] {
  const id = (x: string) => `n${k}${x}`;
  const sys = SYSTEMS[plan.system]!.name;
  const changes: IncidentWeek['nights'][number]['changes'] = [
    { id: id('d1'), time: '00:30', author: 0, what: 'Checkout: new colour for the pay button' },
    { id: id('d2'), time: '01:10', author: null, what: 'Menu Service: nightly menu refresh' },
    { id: id('d3'), time: '02:05', author: plan.causeAuthor, what: plan.causeWhat },
    { id: id('d4'), time: '02:20', author: 2, what: 'Courier Planner: new round for the east side' },
    { id: id('d5'), time: '02:40', author: 3, what: 'Push Alerts: typo fixed in the morning message' },
  ];
  const cause = id('d3');
  // Two clues per role: what the role's dashboard shows. Four roles point at the cause.
  const texts: Record<(typeof INCIDENT_ROLES)[number], [string, IncidentWeek['nights'][number]['clues'][number]['points']][]> = {
    backend: [
      [`Logs: ${sys} errors started at 02:06.`, { system: plan.system }],
      ['Logs: Checkout itself is healthy, just waiting.', {}],
    ],
    sre: [
      [`Graph: ${sys} load went from flat to the ceiling after 02:05.`, { system: plan.system }],
      ['Graph: the other systems look calm.', {}],
    ],
    support: [
      [`Ticket: "${plan.symptom.slice(0, 80)}"`, {}],
      ['Ticket: a subscriber says it all worked yesterday.', {}],
    ],
    release: [
      [`Deploy note for the 02:05 change: "quick test, will undo in the morning".`, { change: cause }],
      ['Deploy note: the 01:10 menu refresh runs every night without trouble.', { change: id('d2') }],
    ],
    security: [
      ['Badge log: Effie Scone badged into the empty office at 01:58.', { staff: CULPRIT }],
      ['Badge log: nobody else came in tonight.', {}],
    ],
    data: [
      [`Database: most traffic tonight follows the 02:05 change.`, { change: cause }],
      ['Database: no orders were lost.', {}],
    ],
  };
  const clues = INCIDENT_ROLES.flatMap((role, r) => texts[role].map(([text, points], j) => ({ id: id(`c${r * 2 + j + 1}`), role, text, points })));
  const badge = clues.find((c) => c.role === 'security')!.id;
  return {
    title: plan.title,
    symptom: plan.symptom,
    changes,
    cause: { system: plan.system, action: plan.action, change: cause, explanation: `The 02:05 change (${plan.causeWhat}) broke ${sys}. The fix: ${plan.action}. (Simulated week: no AI.)` },
    clues,
    staff: STAFF.map((st, i) => ({
      staff: i,
      story: i === CULPRIT ? 'I was asleep all night. Like a log. Is something wrong?' : `${st.name.split(' ')[0]} here. I was asleep; my changes tonight were small ones.`,
      admissions: i === CULPRIT ? [{ clue: badge, text: 'Fine, I popped into the office. I forgot my charger. That is all.' }] : [],
    })),
    oddDetail: plan.odd,
  };
}

export function mockIncidentWeek(context: Record<string, unknown>): IncidentWeek {
  const idea = typeof context['productIdea'] === 'string' ? context['productIdea'] : 'snack boxes';
  return {
    company: 'Simulated Snacks Ltd',
    product: 'SnackDrop',
    pitch: `A box of snacks at your door every morning. Inspired by ${idea.slice(0, 120)}. (Simulated week: no AI.)`.slice(0, 240),
    cto: { name: 'Morag Bun', style: 'calm and very tired' },
    systems: SYSTEMS.map((s) => ({ ...s })),
    staff: structuredClone(STAFF),
    nights: NIGHTS.map((plan, i) => night(i + 1, plan)),
    culprit: { staff: CULPRIT, motive: 'side-project', confession: 'SnackBrain was my side project: it guesses your snack before you do. I was going to show everyone on Friday. With slides.' },
  };
}

export function mockIncidentAnswer(context: Record<string, unknown>): IncidentStaffAnswer {
  const you = (context['you'] ?? {}) as { name?: unknown; story?: unknown };
  const name = typeof you.name === 'string' ? you.name.split(' ')[0] : 'Me';
  const admission = typeof context['admission'] === 'string' ? context['admission'] : null;
  const shown = typeof context['shownClue'] === 'string';
  const story = typeof you.story === 'string' ? you.story : 'I was asleep.';
  const answer = admission ? `*yawn* ${admission}` : shown ? `${name}: never seen that before. Can I go back to sleep?` : `*yawn* ${story}`;
  return { answer: `${answer} (Simulated staff: no AI.)`.slice(0, 400) };
}
