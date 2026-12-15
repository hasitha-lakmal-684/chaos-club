import { OMEGA_THEMES, OmegaScenario } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { createOmegaWorld, installScenario } from '../src/games/omega/engine.js';
import { loadOmegaLibrary } from '../src/games/omega/library.js';
import { omegaView } from '../src/games/omega/views.js';

describe("OMEGA's theme (visual only)", () => {
  const library = loadOmegaLibrary();

  it('every built-in scenario has a theme, and OMEGA must pick one of the fixed list', () => {
    for (const { scenario } of library) expect(OMEGA_THEMES).toContain(scenario.theme);
    const { theme: _drop, ...noTheme } = library[0]!.scenario;
    expect(OmegaScenario.safeParse(noTheme).success).toBe(false);
    expect(OmegaScenario.safeParse({ ...library[0]!.scenario, theme: 'lava' }).success).toBe(false);
  });

  it('the view shows the theme, with a default for games written before themes existed', () => {
    const names = new Map([['a', 'Ann']]);
    const s = installScenario(createOmegaWorld(['a', 'b', 'c', 'd'], 1).state, library[0]!.scenario, 'library', library[0]!.id).state;
    expect(omegaView('g', s, names).omega).toMatchObject({ theme: library[0]!.scenario.theme });
    const old = structuredClone(s);
    delete (old.scenario as Partial<OmegaScenario>).theme;
    expect(omegaView('g', old, names).omega?.theme).toBe('neon');
  });
});
