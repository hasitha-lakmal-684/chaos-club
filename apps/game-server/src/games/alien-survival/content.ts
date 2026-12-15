import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ResourceKey, RESOURCE_KEYS, type Resources } from '@chaos-club/shared-contracts';
import { z } from 'zod';

/**
 * Game content (roles, challenges, rules) is data under games/<id>/, validated here at startup.
 * The engine never trusts content blindly: cross-references are checked too, so a typo in a
 * challenge file fails the host's boot instead of a game in progress.
 */

const Id = z.string().regex(/^[a-z0-9-]+$/);
const Effects = z.partialRecord(ResourceKey, z.number().int().min(-100).max(100));

export const RoleDef = z
  .object({ id: Id, name: z.string().min(1), tagline: z.string(), description: z.string() })
  .strict();
export type RoleDef = z.infer<typeof RoleDef>;

/** Flags record lasting consequences of decisions (e.g. "rover-scrapped") for later days. */
const Flags = z.array(Id);

const OptionDef = z
  .object({ id: Id, label: z.string(), description: z.string(), effects: Effects, setFlags: Flags.optional() })
  .strict();
const SlotDef = z.object({ id: Id, label: z.string(), options: z.array(OptionDef).min(2) }).strict();
const RuleDef = z
  .object({
    when: z.record(Id, z.array(Id).min(1)),
    /** All of these flags must be set. */
    whenFlags: Flags.optional(),
    /** None of these flags may be set. */
    whenNotFlags: Flags.optional(),
    verdict: z.enum(['good', 'risky', 'bad']),
    effects: Effects,
    setFlags: Flags.optional(),
    narrative: z.string(),
  })
  .strict();

/** World Director event: chosen deterministically from those whose conditions match. */
export const EventDef = z
  .object({
    id: Id,
    title: z.string().min(1),
    text: z.string().min(1),
    when: z
      .object({
        minDay: z.number().int().min(1).optional(),
        maxDay: z.number().int().min(1).optional(),
        lastTier: z.array(z.enum(['success', 'partial', 'failure'])).optional(),
        resourceAbove: z.partialRecord(ResourceKey, z.number().int()).optional(),
        resourceBelow: z.partialRecord(ResourceKey, z.number().int()).optional(),
        flags: Flags.optional(),
      })
      .strict(),
    effects: z.partialRecord(ResourceKey, z.number().int().min(-20).max(20)),
    weight: z.number().int().min(1).max(10),
  })
  .strict();
export type EventDef = z.infer<typeof EventDef>;
const ClueDef = z.object({ id: Id, text: z.string().min(1) }).strict();

export const ChallengeDef = z
  .object({
    id: Id,
    title: z.string(),
    briefing: z.string(),
    minContributors: z.number().int().min(1),
    requiredRoles: z.array(Id),
    clues: z.record(Id, z.array(ClueDef)),
    slots: z.array(SlotDef).min(1),
    rules: z.array(RuleDef).min(1),
  })
  .strict();
export type ChallengeDef = z.infer<typeof ChallengeDef>;
export type RuleDef = z.infer<typeof RuleDef>;

const Manifest = z
  .object({
    id: Id,
    title: z.string(),
    minPlayers: z.number().int().min(1),
    maxPlayers: z.number().int().max(8),
    startingResources: z.record(ResourceKey, z.number().int().min(1).max(100)),
    upkeep: z
      .object({
        flat: z.partialRecord(ResourceKey, z.number().int().min(0).max(20)),
        perPlayer: z.partialRecord(ResourceKey, z.number().int().min(0).max(5)),
      })
      .strict(),
    coreRoles: z.array(Id).min(1),
    extraRoles: z.array(Id),
    challenges: z.array(Id).min(1),
  })
  .strict();

export interface GameContent {
  id: string;
  title: string;
  startingResources: Resources;
  roles: Map<string, RoleDef>;
  /** Assignment order: core roles first, then extras for larger crews. */
  roleOrder: string[];
  challenges: Map<string, ChallengeDef>;
  /** One challenge per day, in order. */
  challengeOrder: string[];
  firstChallenge: string;
  upkeep: { flat: Partial<Resources>; perPlayer: Partial<Resources> };
  events: EventDef[];
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

export function loadGameContent(gameId: string, gamesDir = DEFAULT_GAMES_DIR): GameContent {
  const dir = resolve(gamesDir, gameId);
  const manifest = Manifest.parse(readJson(join(dir, 'manifest.json')));
  const roles = new Map(z.array(RoleDef).parse(readJson(join(dir, 'roles.json'))).map((r) => [r.id, r]));
  const challenges = new Map<string, ChallengeDef>();
  for (const id of manifest.challenges) {
    challenges.set(id, ChallengeDef.parse(readJson(join(dir, 'challenges', `${id}.json`))));
  }
  const content: GameContent = {
    id: manifest.id,
    title: manifest.title,
    startingResources: manifest.startingResources as Resources,
    roles,
    roleOrder: [...manifest.coreRoles, ...manifest.extraRoles],
    challenges,
    challengeOrder: manifest.challenges,
    firstChallenge: manifest.challenges[0]!,
    upkeep: manifest.upkeep,
    events: z.array(EventDef).parse(readJson(join(dir, 'events.json'))),
  };
  validateContent(content, manifest.maxPlayers);
  return content;
}

/** Checks every cross-reference; throws with a precise message on the first problem. */
export function validateContent(content: GameContent, maxPlayers: number): void {
  const fail = (msg: string): never => {
    throw new Error(`Invalid content for ${content.id}: ${msg}`);
  };
  for (const key of RESOURCE_KEYS) if (content.startingResources[key] === undefined) fail(`startingResources.${key} missing`);
  for (const r of content.roleOrder) if (!content.roles.has(r)) fail(`unknown role "${r}" in manifest`);
  if (new Set(content.roleOrder).size !== content.roleOrder.length) fail('duplicate role in manifest');
  if (content.roleOrder.length < maxPlayers) fail(`only ${content.roleOrder.length} roles for up to ${maxPlayers} players`);

  // Every flag that anything checks must be settable by some option or rule.
  const settable = new Set<string>();
  const checked: { flag: string; where: string }[] = [];
  for (const ch of content.challenges.values()) {
    for (const s of ch.slots) for (const o of s.options) for (const f of o.setFlags ?? []) settable.add(f);
    for (const r of ch.rules) {
      for (const f of r.setFlags ?? []) settable.add(f);
      for (const f of [...(r.whenFlags ?? []), ...(r.whenNotFlags ?? [])]) checked.push({ flag: f, where: `challenge ${ch.id}` });
    }
  }
  const eventIds = new Set<string>();
  for (const e of content.events) {
    if (eventIds.has(e.id)) fail(`duplicate event id "${e.id}"`);
    eventIds.add(e.id);
    for (const f of e.when.flags ?? []) checked.push({ flag: f, where: `event ${e.id}` });
  }
  for (const c of checked) if (!settable.has(c.flag)) fail(`${c.where} checks flag "${c.flag}" that nothing sets`);

  for (const ch of content.challenges.values()) {
    const where = `challenge ${ch.id}`;
    for (const r of ch.requiredRoles) if (!content.roles.has(r)) fail(`${where}: unknown required role "${r}"`);
    const clueIds = new Set<string>();
    for (const [role, clues] of Object.entries(ch.clues)) {
      if (!content.roles.has(role)) fail(`${where}: clues for unknown role "${role}"`);
      for (const c of clues) {
        if (clueIds.has(c.id)) fail(`${where}: duplicate clue id "${c.id}"`);
        clueIds.add(c.id);
      }
    }
    for (const role of content.roleOrder) {
      if (!ch.clues[role]?.length) fail(`${where}: role "${role}" has no clues`);
    }
    const slots = new Map(ch.slots.map((s) => [s.id, new Set(s.options.map((o) => o.id))]));
    if (slots.size !== ch.slots.length) fail(`${where}: duplicate slot id`);
    for (const s of ch.slots) if (slots.get(s.id)!.size !== s.options.length) fail(`${where}: duplicate option in slot "${s.id}"`);
    ch.rules.forEach((rule, i) => {
      for (const [slotId, optionIds] of Object.entries(rule.when)) {
        const options = slots.get(slotId);
        if (!options) fail(`${where}: rule ${i} refers to unknown slot "${slotId}"`);
        for (const o of optionIds) if (!options!.has(o)) fail(`${where}: rule ${i} refers to unknown option "${slotId}.${o}"`);
      }
    });
  }
}
