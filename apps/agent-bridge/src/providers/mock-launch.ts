/**
 * Simulated Launch Night content (no AI): a rehearsal product and a post-mortem built from the
 * task's own context. Used by tests and for rehearsing without an approved AI provider.
 */

const NATO = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliet', 'Kilo', 'Lima'];

const pool = (kind: string, count: number) =>
  NATO.slice(0, count).map((w) => ({ name: `${w} ${kind}`, buzz: `the simulated ${w.toLowerCase()} ${kind.toLowerCase()} layer` }));

const option = (title: string, after: string) => ({ title, after });

export function mockLaunchProduct(context: Record<string, unknown>): unknown {
  const planted = context['plantedFlag'] as { name?: string; whatItDidInTheBuiltInVersion?: string } | undefined;
  const symptom = String(planted?.whatItDidInTheBuiltInVersion ?? '');
  return {
    product: {
      name: 'SimuLaunch',
      company: 'Rehearsal Inc',
      pitch: 'A simulated product for rehearsing Launch Night without any AI. Everything in it is made up by the game itself.',
    },
    cto: { name: 'Sim the CTO', style: 'calm, scripted, obviously a test' },
    actTitles: ['Rehearsal Go-Live', 'Rehearsal Incident', 'Rehearsal Finale'],
    controls: {
      button: pool('Button', 12),
      switch: pool('Flag', 12),
      dial: pool('Replicas', 12),
      lever: pool('Slider', 10),
      selector: pool('Selector', 10).map((c) => ({ ...c, stops: ['LOW', 'MEDIUM', 'HIGH'] })),
    },
    standups: [1, 2, 3].map((n) => ({
      situation: `Rehearsal stand-up ${n}: nothing real is happening, but let's pretend it is.`,
      options: {
        hotfix: option('Ship a pretend hotfix', 'The pretend hotfix worked. Uptime is up.'),
        pushback: option('Pretend to ask for more time', 'We pretended to get more time. Orders are a little slower.'),
        intern: option('Call the pretend intern', 'The pretend intern is standing by.'),
      },
    })),
    lines: {
      actStart: ['Rehearsal act starting. Shout your orders.', 'Here we go again. It is only a test.'],
      lowUptime: ['Rehearsal uptime is low. Talk to each other!'],
      cleared: ['Rehearsal act done.'],
      won: 'Rehearsal complete: the simulated launch survived.',
      lost: 'Rehearsal outage. Good thing it was only a test.',
    },
    incident: {
      title: 'Simulated incident',
      symptom: symptom.length >= 10 ? symptom.slice(0, 200) : 'Something changed during the code freeze is breaking the rehearsal.',
    },
  };
}

export function mockLaunchPostmortem(context: Record<string, unknown>): unknown {
  const result = String(context['result'] ?? 'the night is over');
  const incident = context['incident'] as { flag?: string } | undefined;
  return {
    title: 'Rehearsal post-mortem',
    summary: `Rehearsal over: ${result}. (Simulated agent: no AI.)`.slice(0, 600),
    wentWell: ['The rehearsal ran from start to finish.'],
    wentWrong: ['Nobody wrote a real post-mortem: this one is simulated.'],
    rootCause: `The ${String(incident?.flag ?? 'planted')} flag, flipped during the code freeze.`.slice(0, 240),
    quote: 'Same time next week?',
  };
}
