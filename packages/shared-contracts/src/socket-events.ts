import type { AgentResult, AgentStatus, AgentTask, GameAiUsage, PlayerTaskView, ResultAck, SharedFinding, TaskCancel } from './agent.js';
import type { Ack } from './errors.js';
import type { CrewView } from './game.js';
import type { LobbySnapshot, WatchGameRequest } from './lobby.js';
import type { OmegaView } from './omega.js';
import type { EngineMeUpdate, EngineView } from './engine-room.js';
import type { InterrogationMeUpdate, InterrogationView } from './interrogation.js';
import type { CreatureMeUpdate, CreatureView } from './creature-lab.js';
import type { LaunchMeUpdate, LaunchView } from './launch-night.js';
import type { SpecMeUpdate, SpecView } from './spec-telephone.js';
import type { IncidentMeUpdate, IncidentView } from './incident.js';
import type { ShipItMeUpdate, ShipItView } from './ship-it.js';

/** Socket.IO namespace for browsers (cookie-authenticated). */
export const PLAY_NAMESPACE = '/play';
/** Socket.IO namespace for agent bridges (bearer-token-authenticated). */
export const BRIDGE_NAMESPACE = '/bridge';

export interface PlayServerToClient {
  'lobby:state': (snapshot: LobbySnapshot) => void;
  /** The list of games changed; clients should refetch it. */
  'games:changed': () => void;
  /** Private: one of the receiving player's own tasks changed. */
  'task:update': (task: PlayerTaskView) => void;
  /** A player shared a finding with the crew. */
  'finding:shared': (finding: SharedFinding) => void;
  /** The shared (non-private) game state changed. */
  'game:state': (crew: CrewView) => void;
  /** OMEGA games: the shared (non-private) state changed. */
  'omega:state': (view: OmegaView) => void;
  /** Engine Room Panic: the shared state changed. */
  'engine:state': (view: EngineView) => void;
  /** Engine Room Panic, private: the receiving player's own panel and order. */
  'engine:me': (update: EngineMeUpdate) => void;
  /** The Interrogation: the shared state changed. */
  'interrogation:state': (view: InterrogationView) => void;
  /** The Interrogation, private: the receiving player's own cards. */
  'interrogation:me': (update: InterrogationMeUpdate) => void;
  /** Creature Lab: the shared state changed. */
  'creature:state': (view: CreatureView) => void;
  /** Creature Lab, private: the receiving player's own word and drawing. */
  'creature:me': (update: CreatureMeUpdate) => void;
  /** Launch Night: the shared state changed. */
  'launch:state': (view: LaunchView) => void;
  /** Launch Night, private: the receiving player's own panel and order. */
  'launch:me': (update: LaunchMeUpdate) => void;
  /** Spec Telephone: the shared state changed. */
  'spec:state': (view: SpecView) => void;
  /** Spec Telephone, private: the receiving player's own job. */
  'spec:me': (update: SpecMeUpdate) => void;
  /** 3 AM Incident: the shared state changed. */
  'incident:state': (view: IncidentView) => void;
  /** 3 AM Incident, private: the receiving player's own roles and clues. */
  'incident:me': (update: IncidentMeUpdate) => void;
  /** Ship It: the shared state changed. */
  'shipit:state': (view: ShipItView) => void;
  /** Ship It, private: what the receiving player's roles see. */
  'shipit:me': (update: ShipItMeUpdate) => void;
  /** The game's AI usage totals changed (same figures for everyone in the game). */
  'ai:usage': (usage: GameAiUsage) => void;
  /** An event the socket watches changed (members, crews, start, end); refetch it. */
  'event:changed': (msg: { eventId: string }) => void;
}

export interface PlayClientToServer {
  'lobby:watch': (req: WatchGameRequest, ack: (res: Ack<LobbySnapshot>) => void) => void;
  'lobby:unwatch': (req: WatchGameRequest) => void;
  /** Follow an event's changes (anyone signed in may: events are open, like lobbies). */
  'event:watch': (req: { eventId: string }, ack?: (res: { ok: boolean }) => void) => void;
  'event:unwatch': (req: { eventId: string }) => void;
}

export interface BridgeServerToClient {
  'task:assign': (task: AgentTask) => void;
  'task:cancel': (cancel: TaskCancel) => void;
  /** Sent once after the handshake succeeds. */
  'bridge:welcome': (info: { bridgeId: string; displayName: string }) => void;
  /** Sent right before the host closes this connection on purpose (e.g. superseded, revoked). */
  'bridge:closing': (info: { reason: string }) => void;
}

export interface BridgeClientToServer {
  'bridge:status': (status: AgentStatus) => void;
  'task:result': (result: AgentResult, ack: (res: ResultAck) => void) => void;
}

/** Error messages used in Socket.IO connect_error so clients can react. */
export const SOCKET_ERRORS = {
  unauthenticated: 'unauthenticated',
  forbiddenOrigin: 'forbidden_origin',
  superseded: 'superseded',
  revoked: 'revoked',
} as const;
