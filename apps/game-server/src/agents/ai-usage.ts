import { isHostAiTask, type AiUsageTotals, type GameAiUsage } from '@chaos-club/shared-contracts';
import { and, eq, isNotNull } from 'drizzle-orm';
import type { LobbyService } from '../lobby/lobby-service.js';
import type { Db } from '../persistence/db.js';
import { agentTasks, users } from '../persistence/schema.js';

const empty = (): AiUsageTotals => ({
  tasks: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  costUncertain: false,
});

interface UsageRow {
  userId: string;
  displayName: string;
  taskType: string;
  model: string | null;
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  cost: number | null;
  basis: string | null;
}

function add(t: AiUsageTotals, r: UsageRow): void {
  t.tasks += 1;
  t.inputTokens += r.input ?? 0;
  t.outputTokens += r.output ?? 0;
  t.cacheReadTokens += r.cacheRead ?? 0;
  t.cacheWriteTokens += r.cacheWrite ?? 0;
  t.totalTokens = t.inputTokens + t.outputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  t.costUsd += r.cost ?? 0;
  if (r.basis === 'unknown') t.costUncertain = true;
}

/**
 * AI usage per game, from what each bridge's runtime reported per task. Everyone in the game
 * sees the same figures: OMEGA's (on the host's seat) and each player's own agent. Costs are the
 * runtime's estimates, not bills.
 */
export class AiUsageService {
  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
  ) {}

  forMember(gameId: string, userId: string): GameAiUsage {
    this.lobby.requireMember(gameId, userId);
    return this.forGame(gameId);
  }

  forGame(gameId: string): GameAiUsage {
    const rows: UsageRow[] = this.db
      .select({
        userId: agentTasks.userId,
        displayName: users.displayName,
        taskType: agentTasks.taskType,
        model: agentTasks.usageModel,
        input: agentTasks.usageInputTokens,
        output: agentTasks.usageOutputTokens,
        cacheRead: agentTasks.usageCacheReadTokens,
        cacheWrite: agentTasks.usageCacheWriteTokens,
        cost: agentTasks.usageCostUsd,
        basis: agentTasks.usageCostBasis,
      })
      .from(agentTasks)
      .innerJoin(users, eq(users.id, agentTasks.userId))
      .where(and(eq(agentTasks.gameId, gameId), isNotNull(agentTasks.usageInputTokens)))
      .all();

    const total = empty();
    const omega = new Map<string, AiUsageTotals & { userId: string; displayName: string }>();
    const players = new Map<string, AiUsageTotals & { userId: string; displayName: string }>();
    const models = new Set<string>();
    for (const r of rows) {
      const bucket = isHostAiTask(r.taskType) ? omega : players;
      let seat = bucket.get(r.userId);
      if (!seat) bucket.set(r.userId, (seat = { ...empty(), userId: r.userId, displayName: r.displayName }));
      add(seat, r);
      add(total, r);
      if (r.model) models.add(r.model);
    }
    const byCost = (a: AiUsageTotals, b: AiUsageTotals) => b.costUsd - a.costUsd;
    return { gameId, total, omega: [...omega.values()].sort(byCost), players: [...players.values()].sort(byCost), models: [...models].sort() };
  }
}
