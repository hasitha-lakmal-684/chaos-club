import { describeRequirement, SPEC_COLORS, SPEC_ICONS, SPEC_RULES, type SpecRequirementShape } from '@chaos-club/shared-contracts';

/**
 * Simulated Spec Telephone content (no AI): a rehearsal client with as many screens as the
 * context asks for, and the next sprint's lines built from the context's own items. Used by tests
 * and for rehearsing without an approved AI provider.
 */

const TITLES = ['Front Desk', 'Bookings', 'Rehearsal Room', 'Settings', 'Gift Shop', 'Help Line', 'Rewards', 'Goodbye Page'];
const MIDDLE = ['slider', 'toggle', 'counter'] as const;

function screen(i: number) {
  const c1 = SPEC_COLORS[i % SPEC_COLORS.length]!;
  const c2 = SPEC_COLORS[(i + 3) % SPEC_COLORS.length]!;
  const icon = SPEC_ICONS[(i * 3) % SPEC_ICONS.length]!;
  const reqs: SpecRequirementShape[] = [
    { kind: 'button', color: c1, label: `Go ${i + 1}` },
    { kind: MIDDLE[i % MIDDLE.length]!, icon, where: 'top' },
    { kind: 'picture', color: c2, where: 'bottom' },
  ];
  return {
    title: TITLES[i % TITLES.length]!,
    opener: `Rehearsal screen ${i + 1}: nothing real here, but please build it properly.`,
    requirements: reqs.map((r) => ({ ...r, line: `Please make ${describeRequirement(r)}.` })),
    aside: 'This is a simulated client, written by the game without any AI.',
    labels: ['Again', 'Encore', 'Bravo', 'Curtain'],
  };
}

export function mockSpecClient(context: Record<string, unknown>): unknown {
  const n = Math.max(1, Math.min(SPEC_RULES.maxScreens, Number(context['screens']) || 4));
  return {
    company: 'Rehearsal Rooms Ltd',
    contact: 'Sim Client, Rehearsal Manager',
    app: 'RehearsalApp',
    pitch: 'A simulated client for rehearsing Spec Telephone without any AI.',
    intro: 'Hello agency! I am a simulated client: the game wrote me, not an AI. Each screen I want is in my notes. Please read them carefully.',
    screens: Array.from({ length: n }, (_, i) => screen(i)),
    voice: {
      nags: ['Rehearsal reminder: {req}.', 'Still missing in rehearsal: {req}.', 'Once more, please: {req}.'],
      changes: ['Rehearsal change: {old} is now {new}.', 'Scratch {old}; I want {new}.', 'New idea: {new} instead of {old}.'],
      additions: ['A new rehearsal feature: {req}.', 'One more thing: {req}.', 'Please add {req}.'],
      reactions: {
        delighted: ['Exactly what I rehearsed.', 'Bravo, simulated team.'],
        fine: ['Close enough for a rehearsal.', 'Some of it, yes.'],
        upset: ['That was not in the script.', 'Let us run that one again.'],
      },
      emails: {
        delighted: 'Simulated email: the demo went very well. A few rehearsal notes below.',
        fine: 'Simulated email: the demo went fine. My rehearsal notes are below.',
        upset: 'Simulated email: the demo did not go well. Please read my rehearsal notes.',
      },
      renewed: 'Simulated letter: the rehearsal client renews the contract. Well played.',
      fired: 'Simulated letter: the rehearsal client is taking their business elsewhere.',
    },
  };
}

interface Item {
  req?: number;
  requirement?: string;
}

export function mockSpecSprint(context: Record<string, unknown>): unknown {
  const screens = Array.isArray(context['screens']) ? (context['screens'] as { screen?: number; items?: Item[] }[]) : [];
  const lines = screens.flatMap((s) =>
    (s.items ?? []).map((item) => ({ screen: Number(s.screen ?? 0), req: Number(item.req ?? 0), line: `Rehearsal note: ${String(item.requirement ?? '')}.`.slice(0, 220) })),
  );
  return { email: 'Simulated email after the demo: here are my rehearsal notes for the next sprint.', lines };
}
