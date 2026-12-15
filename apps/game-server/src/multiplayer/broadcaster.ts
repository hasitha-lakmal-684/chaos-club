import type {
  CrewView,
  EngineMeUpdate,
  EngineView,
  InterrogationMeUpdate,
  CreatureMeUpdate,
  CreatureView,
  InterrogationView,
  GameAiUsage,
  LaunchMeUpdate,
  LaunchView,
  SpecMeUpdate,
  SpecView,
  IncidentMeUpdate,
  IncidentView,
  ShipItMeUpdate,
  ShipItView,
  LobbySnapshot,
  OmegaView,
  PlayClientToServer,
  PlayServerToClient,
  PlayerTaskView,
  SharedFinding,
} from '@chaos-club/shared-contracts';
import type { Namespace } from 'socket.io';
import type { BridgeRegistry } from '../agents/bridge-registry.js';
import type { LobbyService } from '../lobby/lobby-service.js';
import type { PresenceTracker } from './presence.js';

export type PlayNamespace = Namespace<PlayClientToServer, PlayServerToClient>;

export const gameRoom = (gameId: string) => `game:${gameId}`;
export const userRoom = (userId: string) => `user:${userId}`;
export const eventRoom = (eventId: string) => `event:${eventId}`;

/** Builds lobby snapshots and pushes them to the right Socket.IO rooms. */
export class LobbyBroadcaster {
  private nsp: PlayNamespace | null = null;
  private presence: PresenceTracker | null = null;
  private omegaProvider: ((gameId: string) => string | null) | null = null;

  constructor(
    private readonly lobby: LobbyService,
    private readonly bridges: BridgeRegistry,
  ) {}

  /** Wired after construction because presence and namespace depend on the broadcaster. */
  attach(nsp: PlayNamespace, presence: PresenceTracker): void {
    this.nsp = nsp;
    this.presence = presence;
  }

  /** Wired by the app once the OMEGA module exists: who would play OMEGA in a game right now. */
  setOmegaProvider(fn: (gameId: string) => string | null): void {
    this.omegaProvider = fn;
  }

  snapshot(gameId: string, viewerId: string): LobbySnapshot {
    const summary = this.lobby.getSummary(gameId, viewerId);
    const game = this.lobby.getGame(gameId);
    const players = this.lobby.members(gameId).map((m) => ({
      userId: m.userId,
      displayName: m.displayName,
      isHost: m.userId === summary.hostUserId,
      presence: this.presence?.isOnline(gameId, m.userId) ? ('online' as const) : ('offline' as const),
      agent: this.bridges.summary(m.userId),
      joinedAt: new Date(m.joinedAt).toISOString(),
    }));
    const snapshot: LobbySnapshot = { game: summary, players, seq: game?.lastSeq ?? 0 };
    if (summary.gameType === 'omega' && this.omegaProvider) {
      const userId = this.omegaProvider(gameId);
      const player = players.find((p) => p.userId === userId);
      snapshot.omegaLink = player
        ? { userId: player.userId, displayName: player.displayName, simulated: player.agent.providerId === 'mock' }
        : null;
    }
    return snapshot;
  }

  /** Sends a fresh snapshot to everyone watching the game. Only members can watch. */
  broadcast(gameId: string): void {
    const game = this.lobby.getGame(gameId);
    if (!this.nsp || !game) return;
    if (game.removedAt !== null) {
      // Removed by the admin: nothing to show, but an event's board still changes.
      if (game.eventId) this.eventChanged(game.eventId);
      return;
    }
    const snapshot = this.snapshot(gameId, '');
    // isMember is viewer-specific; every watcher is a member.
    snapshot.game.isMember = true;
    this.nsp.to(gameRoom(gameId)).emit('lobby:state', snapshot);
    // A crew game in an event: its board follows along (start, finish, end).
    if (game.eventId) this.eventChanged(game.eventId);
  }

  /** Tells an event's watchers to refetch it. */
  eventChanged(eventId: string): void {
    this.nsp?.to(eventRoom(eventId)).emit('event:changed', { eventId });
  }

  /** A player's bridge status changed: refresh every open game they belong to. */
  broadcastForUser(userId: string): void {
    for (const gameId of this.lobby.openGameIdsFor(userId)) this.broadcast(gameId);
  }

  gamesChanged(): void {
    this.nsp?.emit('games:changed');
  }

  removeFromGame(gameId: string, userId: string): void {
    this.nsp?.in(userRoom(userId)).socketsLeave(gameRoom(gameId));
    this.presence?.forget(gameId, userId);
  }

  taskChanged(userId: string, view: PlayerTaskView): void {
    this.nsp?.to(userRoom(userId)).emit('task:update', view);
  }

  findingShared(finding: SharedFinding): void {
    this.nsp?.to(gameRoom(finding.gameId)).emit('finding:shared', finding);
  }

  gameState(crew: CrewView): void {
    this.nsp?.to(gameRoom(crew.gameId)).emit('game:state', crew);
  }

  aiUsage(usage: GameAiUsage): void {
    this.nsp?.to(gameRoom(usage.gameId)).emit('ai:usage', usage);
  }

  omegaState(view: OmegaView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('omega:state', view);
  }

  engineState(view: EngineView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('engine:state', view);
  }

  /** Private: only that player's sockets. */
  engineMe(userId: string, update: EngineMeUpdate): void {
    this.nsp?.to(userRoom(userId)).emit('engine:me', update);
  }

  interrogationState(view: InterrogationView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('interrogation:state', view);
  }

  /** Private: only that player's sockets. */
  interrogationMe(userId: string, update: InterrogationMeUpdate): void {
    this.nsp?.to(userRoom(userId)).emit('interrogation:me', update);
  }

  creatureState(view: CreatureView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('creature:state', view);
  }

  /** Private: only that player's sockets. */
  creatureMe(userId: string, update: CreatureMeUpdate): void {
    this.nsp?.to(userRoom(userId)).emit('creature:me', update);
  }

  launchState(view: LaunchView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('launch:state', view);
  }

  /** Private: only that player's sockets. */
  launchMe(userId: string, update: LaunchMeUpdate): void {
    this.nsp?.to(userRoom(userId)).emit('launch:me', update);
  }

  specState(view: SpecView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('spec:state', view);
  }

  /** Private: only that player's sockets. */
  specMe(userId: string, update: SpecMeUpdate): void {
    this.nsp?.to(userRoom(userId)).emit('spec:me', update);
  }

  incidentState(view: IncidentView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('incident:state', view);
  }

  /** Private: only that player's sockets. */
  incidentMe(userId: string, update: IncidentMeUpdate): void {
    this.nsp?.to(userRoom(userId)).emit('incident:me', update);
  }

  shipItState(view: ShipItView): void {
    this.nsp?.to(gameRoom(view.gameId)).emit('shipit:state', view);
  }

  /** Private: only that player's sockets. */
  shipItMe(userId: string, update: ShipItMeUpdate): void {
    this.nsp?.to(userRoom(userId)).emit('shipit:me', update);
  }
}
