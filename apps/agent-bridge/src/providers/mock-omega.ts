import type { OmegaChallenge, OmegaScenario, OmegaTurnResult } from '@chaos-club/shared-contracts';

/**
 * The simulated OMEGA used by `--provider mock`: one small scenario and a keyword judge. It
 * rehearses the whole OMEGA flow (bridges, failover, free-text decisions) without any AI.
 */

const challenge = (n: number, title: string, keywords: [string, string, string]): OmegaChallenge => ({
  title,
  situation: `Simulation drill ${n}. OMEGA-SIM has locked a training system and is counting down. Your scanners show three ways in.`,
  objective: 'Agree on one plan that gets the team inside before the countdown ends.',
  intel: {
    strategist: `Drill ${n}: the countdown pauses whenever someone mentions the ${keywords[0]}.`,
    hacker: `Drill ${n}: the login screen accepts the word ${keywords[1]} as a password.`,
    scientist: `Drill ${n}: the cooling fans stop when the ${keywords[2]} is unplugged.`,
    'field-agent': `Drill ${n}: the side door to the training room is propped open with a mop.`,
  },
  criteria: [`Mentions the ${keywords[0]}`, `Logs in with ${keywords[1]}`, `Unplugs the ${keywords[2]}`],
  solution: `Mention the ${keywords[0]}, log in with ${keywords[1]} and unplug the ${keywords[2]}.`,
  options: [
    { text: `Log in with ${keywords[1]} and unplug the ${keywords[2]}`, tier: 'success' },
    { text: 'Kick the main door until it opens', tier: 'failure' },
    { text: 'Wait for the countdown to end on its own', tier: 'partial' },
  ],
});

export const MOCK_OMEGA_SCENARIO: OmegaScenario = {
  codename: 'OMEGA-SIM',
  personality: { archetype: 'Polite training simulator', voice: 'Calm, formal, slightly too pleased with its own drills.' },
  objective: 'Keep the training team busy forever.',
  strategy: 'Run drill after drill and hope nobody notices the off switch.',
  mission: {
    name: 'Operation Rehearsal',
    briefing: 'This is a simulated OMEGA for testing the game without any AI. Find three weaknesses, then name the real off switch.',
  },
  theme: 'neon',
  openingMessage: 'Welcome to the simulation. I am OMEGA-SIM. Nothing here is real, including your chances.',
  core: { name: 'The Wall Plug', description: 'The plain power plug behind the server rack.' },
  decoys: [
    { name: 'The Red Button', description: 'A big red button labelled STOP.' },
    { name: 'The Admin Panel', description: 'A glowing panel that says OMEGA CONTROL.' },
  ],
  weaknesses: [
    { name: 'Talkative Countdown', reveal: 'The countdown is decorative. The Red Button is wired to nothing.', eliminates: 0 },
    { name: 'Weak Password', reveal: 'The password unlocks logs: The Admin Panel is a screensaver.', eliminates: 1 },
    { name: 'Hot Fans', reveal: 'Everything here runs from one power cable behind the rack.', eliminates: null },
  ],
  challenges: [
    [challenge(1, 'The Chatty Countdown', ['weather', 'banana', 'kettle'])],
    [challenge(2, 'The Locked Terminal', ['coffee', 'pickle', 'toaster'])],
    [challenge(3, 'The Overheating Room', ['lunch', 'walrus', 'printer'])],
  ],
  finale: {
    confrontation: 'You found all three flaws. One of these is my real off switch. Choose carefully.',
    victory: 'Simulation ended. Well played, team.',
    defeat: 'Simulation complete. I will be here for the next drill.',
  },
  reactions: {
    success: ['Correct. Logging that.'],
    partial: ['Partially correct. Logging that too.'],
    failure: ['Incorrect. My meter thanks you.'],
  },
};

/** Marks a criterion met when the decision mentions its key word (the criterion's last word). */
export function mockOmegaTurn(context: Record<string, unknown>): OmegaTurnResult {
  const current = (context['currentChallenge'] ?? {}) as { criteria?: { index: number; text: string }[] };
  const decision = String((context['teamDecision'] as { text?: unknown } | undefined)?.text ?? '').toLowerCase();
  const criteriaMet = (current.criteria ?? [])
    .filter((c) => {
      const key = c.text
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(Boolean)
        .at(-1);
      return !!key && decision.includes(key);
    })
    .map((c) => c.index);
  const total = current.criteria?.length ?? 0;
  return {
    criteriaMet,
    assessment: `The plan covered ${criteriaMet.length} of ${total} things that mattered (simulated judge).`,
    reaction: criteriaMet.length === total ? 'Hm. You were paying attention.' : criteriaMet.length ? 'Partly right. Partly.' : 'That will not work, and now you know.',
    adaptation: `Round judged: ${criteriaMet.length}/${total}.`,
    nextChallenge: null,
  };
}
