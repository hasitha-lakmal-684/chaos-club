import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lt, notInArray } from 'drizzle-orm';
import {
  AGENT_LIMITS,
  AgentResult,
  isFieldReport,
  HOST_AI_TASK_TYPES,
  isHostAiTask,
  taskLimits,
  ManualResultRequest,
  TaskType,
  validateTaskResult,
  type AgentTask,
  type AgentUsage,
  type FieldReport,
  type PlayerTaskView,
  type ResultAck,
  type SharedFinding,
  type TaskResult,
  type TaskSource,
  type TaskStatus,
} from '@chaos-club/shared-contracts';
import { AppError, forbidden, notFound } from '../errors.js';
import type { LobbyService } from '../lobby/lobby-service.js';
import type { Db } from '../persistence/db.js';
import { appendEvent, type GameEventType } from '../persistence/events.js';
import { agentTasks, games, users } from '../persistence/schema.js';
import { pickTargets, SURVEY_INSTRUCTIONS } from './site-survey.js';

export type TaskRow = typeof agentTasks.$inferSelect;

/** Side effects the task service needs from the transport layer. */
export interface TaskNotifier {
  /** Sends a task to the player's ready bridge. Returns false if none is connected and ready. */
  sendToBridge(userId: string, task: AgentTask): boolean;
  cancelOnBridge(userId: string, taskId: string, reason: string): void;
  /** Private update for the owning player only. */
  taskChanged(userId: string, view: PlayerTaskView): void;
  findingShared(finding: SharedFinding): void;
  /** A task's AI usage was recorded: the game's usage totals changed. */
  usageChanged(gameId: string): void;
}

/** Game-level reaction to a task reaching a final state (e.g. apply a narration). */
export type TaskSettledHook = (row: TaskRow) => void;

export interface NewTask {
  userId: string;
  taskType: TaskType;
  title: string;
  instructions: string;
  context: Record<string, unknown>;
}

const OPEN: TaskStatus[] = ['pending', 'assigned'];
const FINAL: TaskStatus[] = ['completed', 'cancelled'];
/** Task types whose results are reports a player may share with the crew. */
const SHAREABLE: TaskType[] = ['site-survey', 'role-briefing'];

/**
 * Creates agent tasks, delivers them to bridges, and accepts results.
 * The host is the only writer: results are re-validated here and applied with conditional
 * updates, so duplicates and late arrivals can never produce a second contribution.
 */
export class TaskService {
  private settledHooks: TaskSettledHook[] = [];

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly notifier: TaskNotifier,
    private readonly now: () => number,
  ) {}

  /** Called after a task completes, fails or times out. */
  onSettled(hook: TaskSettledHook): void {
    this.settledHooks.push(hook);
  }

  /** Creates tasks in one transaction (with an event), then delivers them to ready bridges. */
  createTasks(gameId: string, tasks: NewTask[], actorUserId: string, eventType: GameEventType): TaskRow[] {
    const now = this.now();
    const batchId = randomUUID();
    const ids = this.db.transaction((tx) => {
      const rows = tasks.map((t) => ({
        id: randomUUID(),
        gameId,
        batchId,
        userId: t.userId,
        taskType: t.taskType,
        title: t.title,
        instructions: t.instructions,
        context: t.context,
        status: 'pending' as const,
        createdAt: now,
        updatedAt: now,
      }));
      tx.insert(agentTasks).values(rows).run();
      appendEvent(tx, gameId, eventType, actorUserId, { batchId, taskIds: rows.map((r) => r.id), taskType: tasks[0]?.taskType }, now);
      return rows.map((r) => r.id);
    });
    return ids.map((id) => {
      const row = this.getRow(id);
      this.notifyOwner(row.userId, row);
      this.deliver(row);
      return this.getRow(id);
    });
  }

  /** Host action: every crew member's agent surveys a different spot around the wreck. */
  dispatchSurvey(gameId: string, userId: string): { batchId: string; taskCount: number } {
    const game = this.lobby.requireMember(gameId, userId);
    if (game.hostUserId !== userId) throw forbidden('Only the host can send out the survey');
    if (game.status !== 'active') throw new AppError('invalid_state', 'Launch the expedition first');
    const open = this.db
      .select({ id: agentTasks.id })
      .from(agentTasks)
      .where(and(eq(agentTasks.gameId, gameId), eq(agentTasks.taskType, 'site-survey'), inArray(agentTasks.status, OPEN)))
      .get();
    if (open) throw new AppError('conflict', 'A survey is already under way');
    const crew = this.lobby.members(gameId);
    const targets = pickTargets(crew.length);
    const rows = this.createTasks(
      gameId,
      crew.map((member, i) => {
        const target = targets[i]!;
        return {
          userId: member.userId,
          taskType: 'site-survey' as const,
          title: `Survey: ${target.name}`,
          instructions: SURVEY_INSTRUCTIONS,
          context: { targetId: target.id, targetName: target.name, targetHint: target.hint },
        };
      }),
      userId,
      'survey.dispatched',
    );
    return { batchId: rows[0]?.batchId ?? '', taskCount: rows.length };
  }

  /** Open (pending/assigned) tasks of a type for a player in a game. */
  openTasks(gameId: string, userId: string, taskType: TaskType): TaskRow[] {
    return this.db
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.gameId, gameId), eq(agentTasks.userId, userId), eq(agentTasks.taskType, taskType), inArray(agentTasks.status, OPEN)))
      .all();
  }

  countTasks(gameId: string, userId: string, taskType: TaskType): TaskRow[] {
    return this.db
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.gameId, gameId), eq(agentTasks.userId, userId), eq(agentTasks.taskType, taskType)))
      .all();
  }

  /** (Re)delivers all open tasks of a player, e.g. when their bridge (re)connects. */
  deliverPending(userId: string): void {
    const rows = this.db
      .select({ task: agentTasks })
      .from(agentTasks)
      .innerJoin(games, eq(games.id, agentTasks.gameId))
      .where(and(eq(agentTasks.userId, userId), inArray(agentTasks.status, OPEN), eq(games.status, 'active')))
      .orderBy(asc(agentTasks.createdAt))
      .all();
    for (const { task } of rows) this.deliver(task);
  }

  acceptResult(userId: string, raw: unknown): ResultAck {
    const parsed = AgentResult.safeParse(raw);
    if (!parsed.success) return { outcome: 'rejected', reason: 'malformed result envelope' };
    const msg = parsed.data;
    const row = this.db.select().from(agentTasks).where(eq(agentTasks.id, msg.taskId)).get();
    if (!row || row.userId !== userId) return { outcome: 'rejected', reason: 'unknown task' };
    // Tokens were spent even if the answer is late, a duplicate or invalid: record them once.
    if (msg.usage) this.recordUsage(row, msg.usage);
    if (FINAL.includes(row.status)) return { outcome: 'duplicate' };

    const now = this.now();
    if (msg.status === 'completed') {
      const validation = validateTaskResult(TaskType.parse(row.taskType), msg.result);
      if (!validation.ok) {
        this.fail(row, `Agent returned an invalid result (${validation.reason})`, now);
        return { outcome: 'rejected', reason: validation.reason };
      }
      const applied = this.complete(row, validation.value, 'agent', now);
      return applied ? { outcome: 'accepted' } : { outcome: 'duplicate' };
    }
    this.fail(row, msg.status === 'cancelled' ? 'Agent cancelled the task' : `Agent failed: ${msg.error}`, now);
    return { outcome: 'accepted' };
  }

  /** Stores a task's reported AI usage. Only the first report counts (re-sent results don't add up). */
  private recordUsage(row: TaskRow, usage: AgentUsage): void {
    const res = this.db
      .update(agentTasks)
      .set({
        usageModel: usage.model,
        usageInputTokens: usage.inputTokens,
        usageOutputTokens: usage.outputTokens,
        usageCacheReadTokens: usage.cacheReadTokens,
        usageCacheWriteTokens: usage.cacheWriteTokens,
        usageCostUsd: usage.costUsd,
        usageCostBasis: usage.costBasis,
      })
      .where(and(eq(agentTasks.id, row.id), isNull(agentTasks.usageInputTokens)))
      .run();
    if (res.changes > 0) this.notifier.usageChanged(row.gameId);
  }

  /** Manual fallback: the player answers a survey task themselves. */
  submitManual(gameId: string, taskId: string, userId: string, body: unknown): PlayerTaskView {
    const row = this.requireOwnTask(gameId, taskId, userId);
    if (row.taskType !== 'site-survey') throw new AppError('invalid_state', 'Only survey tasks can be answered by hand');
    const result = ManualResultRequest.parse(body);
    if (FINAL.includes(row.status)) throw new AppError('invalid_state', 'This task is already finished');
    const wasAssigned = row.status === 'assigned';
    if (!this.complete(row, result, 'manual', this.now())) throw new AppError('invalid_state', 'This task is already finished');
    if (wasAssigned) this.notifier.cancelOnBridge(userId, taskId, 'answered manually');
    return toView(this.getRow(taskId));
  }

  /** Private results become visible to the crew only when their owner shares them. */
  share(gameId: string, taskId: string, userId: string): SharedFinding {
    const row = this.requireOwnTask(gameId, taskId, userId);
    if (!SHAREABLE.includes(TaskType.parse(row.taskType))) throw new AppError('invalid_state', 'This result cannot be shared');
    if (row.status !== 'completed') throw new AppError('invalid_state', 'Only completed results can be shared');
    if (row.sharedAt !== null) return this.toFinding(row);
    const now = this.now();
    this.db.transaction((tx) => {
      const res = tx
        .update(agentTasks)
        .set({ sharedAt: now, updatedAt: now })
        .where(and(eq(agentTasks.id, taskId), eq(agentTasks.status, 'completed')))
        .run();
      if (res.changes === 0) throw new AppError('invalid_state', 'Only completed results can be shared');
      appendEvent(tx, gameId, 'finding.shared', userId, { taskId }, now);
    });
    const updated = this.getRow(taskId);
    const finding = this.toFinding(updated);
    this.notifyOwner(userId, updated);
    this.notifier.findingShared(finding);
    return finding;
  }

  listMine(gameId: string, userId: string): PlayerTaskView[] {
    this.lobby.requireMember(gameId, userId);
    return this.db
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.gameId, gameId), eq(agentTasks.userId, userId), notInArray(agentTasks.taskType, [...HOST_AI_TASK_TYPES])))
      .orderBy(asc(agentTasks.createdAt))
      .all()
      .map(toView);
  }

  listShared(gameId: string, userId: string): SharedFinding[] {
    this.lobby.requireMember(gameId, userId);
    return this.db
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.gameId, gameId), isNotNull(agentTasks.sharedAt)))
      .orderBy(asc(agentTasks.sharedAt))
      .all()
      .map((r) => this.toFinding(r));
  }

  /** All tasks of a game, for summaries and pilot reports. */
  listForGame(gameId: string): TaskRow[] {
    return this.db.select().from(agentTasks).where(eq(agentTasks.gameId, gameId)).all();
  }

  /** Marks delivered tasks whose deadline (plus grace) has passed as timed out. */
  sweep(): number {
    const now = this.now();
    const overdue = this.db
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.status, 'assigned'), lt(agentTasks.deadline, now - AGENT_LIMITS.deadlineGraceMs)))
      .all();
    for (const row of overdue) {
      const res = this.db
        .update(agentTasks)
        .set({ status: 'timed_out', error: 'The agent did not answer in time', updatedAt: now })
        .where(and(eq(agentTasks.id, row.id), eq(agentTasks.status, 'assigned')))
        .run();
      if (res.changes === 0) continue;
      this.notifier.cancelOnBridge(row.userId, row.id, 'deadline passed');
      const updated = this.getRow(row.id);
      this.notifyOwner(row.userId, updated);
      this.settled(updated);
    }
    return overdue.length;
  }

  /** Gives up on a task (e.g. no agent available for it). */
  cancel(taskId: string, reason: string): void {
    const row = this.getRow(taskId);
    const res = this.db
      .update(agentTasks)
      .set({ status: 'cancelled', error: reason, updatedAt: this.now() })
      .where(and(eq(agentTasks.id, taskId), inArray(agentTasks.status, OPEN)))
      .run();
    if (res.changes === 0) return;
    if (row.status === 'assigned') this.notifier.cancelOnBridge(row.userId, taskId, reason);
    const updated = this.getRow(taskId);
    this.notifyOwner(row.userId, updated);
    this.settled(updated);
  }

  // -------------------------------------------------------------------------

  private deliver(row: TaskRow): void {
    if (!OPEN.includes(row.status)) return;
    const now = this.now();
    // Re-deliveries keep the original deadline; a first delivery starts the clock.
    const deadline = row.status === 'assigned' && row.deadline !== null ? row.deadline : now + taskLimits(row.taskType).maxExecutionMs;
    if (deadline <= now) return; // the sweeper will time it out
    const task: AgentTask = {
      taskId: row.id,
      gameId: row.gameId,
      playerId: row.userId,
      taskType: TaskType.parse(row.taskType),
      title: row.title,
      instructions: row.instructions,
      context: row.context as Record<string, unknown>,
      deadline: new Date(deadline).toISOString(),
    };
    if (!this.notifier.sendToBridge(row.userId, task)) return;
    const res = this.db
      .update(agentTasks)
      .set({ status: 'assigned', deadline, deliveries: row.deliveries + 1, updatedAt: now })
      .where(and(eq(agentTasks.id, row.id), inArray(agentTasks.status, OPEN)))
      .run();
    if (res.changes > 0 && row.status === 'pending') {
      this.notifyOwner(row.userId, this.getRow(row.id));
    }
  }

  /** Applies a validated result once. Returns false if the task was already final. */
  private complete(row: TaskRow, result: TaskResult, source: TaskSource, now: number): boolean {
    const applied = this.db.transaction((tx) => {
      const res = tx
        .update(agentTasks)
        .set({ status: 'completed', result, source, error: null, updatedAt: now })
        .where(and(eq(agentTasks.id, row.id), notInArray(agentTasks.status, FINAL)))
        .run();
      if (res.changes === 0) return false;
      appendEvent(tx, row.gameId, 'task.completed', row.userId, { taskId: row.id, taskType: row.taskType, source }, now);
      return true;
    });
    if (applied) {
      const updated = this.getRow(row.id);
      this.notifyOwner(row.userId, updated);
      this.settled(updated);
    }
    return applied;
  }

  private fail(row: TaskRow, error: string, now: number): void {
    const applied = this.db.transaction((tx) => {
      const res = tx
        .update(agentTasks)
        .set({ status: 'failed', error: error.slice(0, 500), updatedAt: now })
        .where(and(eq(agentTasks.id, row.id), notInArray(agentTasks.status, FINAL)))
        .run();
      if (res.changes === 0) return false;
      appendEvent(tx, row.gameId, 'task.failed', row.userId, { taskId: row.id, taskType: row.taskType }, now);
      return true;
    });
    if (applied) {
      const updated = this.getRow(row.id);
      this.notifyOwner(row.userId, updated);
      this.settled(updated);
    }
  }

  /**
   * Private update for the owning player. OMEGA's tasks run on a player's bridge but belong to
   * the antagonist: their context and results are secrets, so the owner is never shown them.
   */
  private notifyOwner(userId: string, row: TaskRow): void {
    if (isHostAiTask(row.taskType)) return;
    this.notifier.taskChanged(userId, toView(row));
  }

  private settled(row: TaskRow): void {
    for (const hook of this.settledHooks) hook(row);
  }

  private requireOwnTask(gameId: string, taskId: string, userId: string): TaskRow {
    this.lobby.requireMember(gameId, userId);
    const row = this.db.select().from(agentTasks).where(eq(agentTasks.id, taskId)).get();
    // Same error whether it doesn't exist or belongs to someone else: no probing.
    if (!row || row.gameId !== gameId || row.userId !== userId || isHostAiTask(row.taskType)) throw notFound('Task');
    return row;
  }

  findRow(taskId: string): TaskRow | null {
    return this.db.select().from(agentTasks).where(eq(agentTasks.id, taskId)).get() ?? null;
  }

  /** Cancels every open task of a game (the game was ended). */
  cancelOpenForGame(gameId: string, reason: string): number {
    const open = this.db
      .select({ id: agentTasks.id })
      .from(agentTasks)
      .where(and(eq(agentTasks.gameId, gameId), inArray(agentTasks.status, OPEN)))
      .all();
    for (const { id } of open) this.cancel(id, reason);
    return open.length;
  }

  /** Open OMEGA requests of a game (to clean up after a host restart). */
  openOmegaTasks(gameId: string): TaskRow[] {
    return this.openTasksOfType(gameId, ['omega-genesis', 'omega-turn']);
  }

  /** Open tasks of these types in a game. */
  openTasksOfType(gameId: string, types: readonly string[]): TaskRow[] {
    return this.db
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.gameId, gameId), inArray(agentTasks.taskType, [...types]), inArray(agentTasks.status, OPEN)))
      .all();
  }

  getRow(taskId: string): TaskRow {
    const row = this.db.select().from(agentTasks).where(eq(agentTasks.id, taskId)).get();
    if (!row) throw notFound('Task');
    return row;
  }

  private toFinding(row: TaskRow): SharedFinding {
    const owner = this.db.select({ displayName: users.displayName }).from(users).where(eq(users.id, row.userId)).get();
    const result = row.result as TaskResult;
    return {
      taskId: row.id,
      gameId: row.gameId,
      userId: row.userId,
      displayName: owner?.displayName ?? 'Unknown',
      title: row.title,
      source: row.source ?? 'agent',
      taskType: TaskType.parse(row.taskType),
      result: isFieldReport(result) ? result : ({ summary: '', findings: ['(no report)'], confidence: 'low' } satisfies FieldReport),
      sharedAt: new Date(row.sharedAt ?? row.updatedAt).toISOString(),
    };
  }
}

export function toView(row: TaskRow): PlayerTaskView {
  return {
    taskId: row.id,
    gameId: row.gameId,
    taskType: TaskType.parse(row.taskType),
    title: row.title,
    instructions: row.instructions,
    status: row.status,
    source: row.source,
    result: (row.result as TaskResult | null) ?? null,
    error: row.error,
    deadline: row.deadline === null ? null : new Date(row.deadline).toISOString(),
    sharedAt: row.sharedAt === null ? null : new Date(row.sharedAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}
