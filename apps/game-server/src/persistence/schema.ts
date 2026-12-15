import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// Timestamps are stored as epoch milliseconds.

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  /** Stable identity from the auth provider (OIDC `sub`, or `dev:<name>` for dev login). */
  subject: text('subject').notNull().unique(),
  displayName: text('display_name').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const sessions = sqliteTable(
  'sessions',
  {
    /** SHA-256 of the session id; the raw id only exists in the browser cookie. */
    idHash: text('id_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const games = sqliteTable('games', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  gameType: text('game_type').notNull(),
  status: text('status', { enum: ['lobby', 'active', 'finished', 'closed'] }).notNull(),
  hostUserId: text('host_user_id')
    .notNull()
    .references(() => users.id),
  maxPlayers: integer('max_players').notNull(),
  /** Highest event sequence number appended for this game. */
  lastSeq: integer('last_seq').notNull().default(0),
  /** One crew's game in an event (docs/events-plan.md); null for ordinary games. */
  eventId: text('event_id'),
  crew: integer('crew'),
  /** Removed by the admin: off every list and page; its history stays (for the pilot report). */
  removedAt: integer('removed_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** A bigger group split into crews that all play the same game (docs/events-plan.md). */
export const events = sqliteTable('events', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  gameType: text('game_type').notNull(),
  status: text('status', { enum: ['lobby', 'running', 'finished', 'closed'] }).notNull(),
  hostUserId: text('host_user_id')
    .notNull()
    .references(() => users.id),
  crewSize: integer('crew_size').notNull(),
  hostPlays: integer('host_plays', { mode: 'boolean' }).notNull(),
  /** Every crew's game starts from this seed, so built-in content is the same for all. */
  seed: integer('seed').notNull(),
  /** Removed by the admin, with its crews' games. */
  removedAt: integer('removed_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const eventMembers = sqliteTable(
  'event_members',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    joinedAt: integer('joined_at').notNull(),
    /** Crew index once split; null before, or for a host who doesn't play. */
    crew: integer('crew'),
    /** Null while a member. */
    leftAt: integer('left_at'),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

export const gamePlayers = sqliteTable(
  'game_players',
  {
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    joinedAt: integer('joined_at').notNull(),
    /** Sequence number of the latest `player.joined` event: a strict, per-game join order. */
    joinSeq: integer('join_seq').notNull(),
    /** Null while the player is a member. */
    leftAt: integer('left_at'),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.userId] })],
);

/** Append-only event log. Never updated or deleted by application code. */
export const gameEvents = sqliteTable(
  'game_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    actorUserId: text('actor_user_id'),
    payload: text('payload', { mode: 'json' }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('game_events_game_seq_uq').on(t.gameId, t.seq)],
);

export const pairingCodes = sqliteTable('pairing_codes', {
  codeHash: text('code_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  usedAt: integer('used_at'),
});

export const bridges = sqliteTable(
  'bridges',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** SHA-256 of the bearer token; the raw token only exists on the player's laptop. */
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: integer('created_at').notNull(),
    lastSeenAt: integer('last_seen_at'),
    revokedAt: integer('revoked_at'),
  },
  (t) => [index('bridges_user_idx').on(t.userId)],
);

/** Current world snapshot per game (the engine's WorldState as JSON). History is in game_events. */
export const worldStates = sqliteTable('world_states', {
  gameId: text('game_id')
    .primaryKey()
    .references(() => games.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  state: text('state', { mode: 'json' }).notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** Every applied player action, keyed by its client-generated id: makes retries idempotent. */
export const gameActions = sqliteTable(
  'game_actions',
  {
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    actionId: text('action_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.actionId] })],
);

/** End-of-game feedback for the internal pilot (one row per player per game). */
export const gameFeedback = sqliteTable(
  'game_feedback',
  {
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    fun: integer('fun').notNull(),
    difficulty: integer('difficulty').notNull(),
    collaboration: integer('collaboration').notNull(),
    comment: text('comment'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.userId] })],
);

/** Pilot metrics: socket connects/disconnects (connection stability). */
export const connectionEvents = sqliteTable(
  'connection_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', { enum: ['play', 'bridge'] }).notNull(),
    userId: text('user_id').notNull(),
    event: text('event', { enum: ['connect', 'disconnect'] }).notNull(),
    reason: text('reason'),
    at: integer('at').notNull(),
  },
  (t) => [index('connection_events_at_idx').on(t.at)],
);

/** Pilot metrics: periodic host resource samples. */
export const hostSamples = sqliteTable('host_samples', {
  at: integer('at').primaryKey(),
  rssMb: integer('rss_mb').notNull(),
  heapMb: integer('heap_mb').notNull(),
  /** CPU used by the host process since the previous sample, as % of one core. */
  cpuPct: integer('cpu_pct').notNull(),
  sockets: integer('sockets').notNull(),
});

export const TASK_STATUSES = ['pending', 'assigned', 'completed', 'failed', 'timed_out', 'cancelled'] as const;

export const agentTasks = sqliteTable(
  'agent_tasks',
  {
    id: text('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    /** Groups the tasks created by one dispatch (e.g. one crash-site survey). */
    batchId: text('batch_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    taskType: text('task_type').notNull(),
    title: text('title').notNull(),
    instructions: text('instructions').notNull(),
    context: text('context', { mode: 'json' }).notNull(),
    status: text('status', { enum: TASK_STATUSES }).notNull(),
    /** How many times the task was sent to a bridge. */
    deliveries: integer('deliveries').notNull().default(0),
    /** Set when first delivered to a bridge. */
    deadline: integer('deadline'),
    result: text('result', { mode: 'json' }),
    source: text('source', { enum: ['agent', 'manual'] }),
    error: text('error'),
    sharedAt: integer('shared_at'),
    /** AI usage the bridge's runtime reported for this task (all attempts). Null = none reported. */
    usageModel: text('usage_model'),
    usageInputTokens: integer('usage_input_tokens'),
    usageOutputTokens: integer('usage_output_tokens'),
    usageCacheReadTokens: integer('usage_cache_read_tokens'),
    usageCacheWriteTokens: integer('usage_cache_write_tokens'),
    usageCostUsd: real('usage_cost_usd'),
    usageCostBasis: text('usage_cost_basis', { enum: ['list', 'managed', 'unknown'] }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('agent_tasks_game_idx').on(t.gameId),
    index('agent_tasks_user_status_idx').on(t.userId, t.status),
  ],
);

/**
 * The admin account (one row, id 1): the only account with a password. Players sign in by name;
 * only the admin creates games and events when the host turns that on. The password is stored as
 * an scrypt hash with its own salt.
 */
export const adminAccount = sqliteTable('admin_account', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  salt: text('salt').notNull(),
  /** Still the default password: the host's console and the admin's home page warn. */
  isDefault: integer('is_default', { mode: 'boolean' }).notNull(),
  updatedAt: integer('updated_at').notNull(),
});
