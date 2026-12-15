# Chaos Club — Project Instructions

## 1. Project Overview

You are acting as the **Principal Software Architect and Lead Engineer** responsible for designing and building a locally hosted, multiplayer, AI-powered collaborative gaming platform called **Chaos Club**.

Chaos Club is an internal company gaming platform where employees can participate in cooperative multiplayer games.

The platform must combine:

- Real-time multiplayer gameplay.
- AI-powered dynamic storytelling and game events.
- Individual AI agent sessions running on each player's laptop.
- Collaborative problem-solving and team-based decisions.
- Persistent game state and event history.
- Local hosting without requiring cloud infrastructure.

This is an experimental internal entertainment project, not a business productivity application.

**The primary objective is to build something genuinely fun, surprising, collaborative, and engaging.**

Do not turn this into another productivity tool, AI assistant dashboard, code review system, or task management application.

---

## 2. Core Product Concept

### Working Name

**Chaos Club**

### First Game

**Alien Survival**

### Gameplay Concept

A group of employees become survivors of an alien planet after a spaceship crash.

Players must work together to survive, investigate the environment, manage limited resources, overcome unexpected challenges, and eventually escape.

Each player has:

- A unique role.
- Different responsibilities.
- Access to private information.
- Their own AI agent running through their individually authenticated Claude environment.

Players must communicate and combine information to solve problems.

The game should evolve dynamically based on player decisions and AI-generated events.

### Core Gameplay Principles

1. The game is cooperative, not competitive.
2. Players share common objectives.
3. Players have different roles and incomplete information.
4. Major challenges should require contributions from multiple players.
5. Resources are shared and limited.
6. Decisions should have consequences.
7. AI should introduce surprises and evolving scenarios.
8. The entire team wins or loses together.
9. Gameplay should encourage discussion and collaboration.
10. The experience should feel like an adventure game, not an enterprise application.

---

## 3. Critical Architectural Requirement: Individual AI Sessions

This is one of the most important requirements.

Every employee must use their **own individually authenticated Claude environment**.

For example:

- Employee A runs their own Claude agent session.
- Employee B runs their own Claude agent session.
- Employee C runs their own Claude agent session.
- Employee D runs their own Claude agent session.

The game host must not use its owner's Claude credentials for everyone.

The host coordinates the game, but each player's AI work must be performed through that player's own locally authenticated environment.

### Required Behaviour

1. Each employee installs or runs a lightweight local agent bridge.
2. The bridge connects to the central game host.
3. The bridge uses the player's own approved Claude runtime.
4. The game server assigns tasks to individual players.
5. The local bridge executes the assigned task.
6. The bridge returns a structured response to the game server.
7. The game engine validates and processes the response.

### Critical Anthropic Compliance Requirement

Before implementing Claude integration, investigate the latest official Anthropic documentation, terms, and supported integration methods.

Determine whether the intended third-party application workflow is permitted when each user authenticates and pays independently through their own Claude environment.

Do not assume that the existence of Claude Code CLI authentication automatically permits arbitrary third-party application integration.

Do not:

- Extract OAuth tokens.
- Read or copy Claude credential files.
- Reuse authentication cookies.
- Share subscription credentials.
- Implement a custom Claude login flow.
- Circumvent usage restrictions.
- Misrepresent an unsupported integration as officially supported.

Use only officially supported integration methods.

If the proposed subscription-based integration is not permitted or cannot be verified:

1. Stop implementation of that integration.
2. Explain the exact restriction.
3. Present compliant alternatives.
4. Wait for approval before changing the authentication or billing approach.

Do not silently switch to API-key billing.

Keep the AI provider integration modular so an approved alternative can be introduced later.

**Compliance is a blocking requirement, not something to resolve after development.**

---

## 4. Hosting and Network Architecture

The platform should initially run entirely within the company network.

One employee hosts the game server from their laptop.

Other employees connect through the company LAN or VPN.

### Network Architecture

```text
                         Company LAN / VPN

    +----------------+   +----------------+
    |  Employee A    |   |  Employee B    |
    |                |   |                |
    | Angular Client |   | Angular Client |
    | Agent Bridge   |   | Agent Bridge   |
    | Claude Session |   | Claude Session |
    +-------+--------+   +-------+--------+
            |                    |
            |                    |
            +---------+----------+
                      |
                      |
             +--------v---------+
             |                  |
             |   GAME HOST      |
             |                  |
             |  Angular Web     |
             |  Node.js Server  |
             |  Game Engine     |
             |  World Director  |
             |  SQLite Database |
             |                  |
             +------------------+
```

### Network Requirements

- The host should expose the application only through an appropriate private network interface.
- Other employees should access the host through its LAN or VPN address.
- Use HTTPS and secure WebSocket connections where practical.
- Player agent bridges should initiate outbound connections to the host.
- The host should not need to connect directly to employee laptops.
- The game must tolerate temporary player disconnections.
- Reconnecting players should recover their previous game state.

No public cloud hosting is required for the initial release.

---

## 5. Technology Stack

Use the following technology stack unless a strong technical reason justifies a change.

| Component | Technology |
|---|---|
| Frontend | Angular |
| Backend | Node.js |
| Backend Language | TypeScript |
| HTTP Server | Fastify |
| Real-time Communication | Socket.IO |
| Database | SQLite |
| ORM | Drizzle ORM |
| Validation | Zod |
| Authentication | OIDC / Company SSO |
| Local Agent Bridge | Node.js + TypeScript |
| Testing | Vitest |
| E2E Testing | Playwright |
| Package Management | npm or pnpm workspaces |

### Architectural Constraints

Do not introduce unnecessary infrastructure.

Avoid introducing the following in the MVP:

- Kubernetes.
- Redis.
- Kafka.
- Cloud databases.
- Microservices.
- External hosting platforms.
- Complicated distributed infrastructure.

Prefer a modular monolith with clearly separated components.

The system should be easy to run from a developer laptop.

---

## 6. Proposed Repository Structure

Create a monorepo with the following structure:

```text
chaos-club/
│
├── apps/
│   ├── web/
│   │   └── Angular application
│   │
│   ├── game-server/
│   │   ├── auth/
│   │   ├── lobby/
│   │   ├── multiplayer/
│   │   ├── game-engine/
│   │   ├── world-director/
│   │   └── persistence/
│   │
│   └── agent-bridge/
│       ├── connection/
│       ├── providers/
│       │   └── claude/
│       ├── task-executor/
│       ├── validation/
│       └── security/
│
├── packages/
│   ├── shared-contracts/
│   ├── game-sdk/
│   ├── event-protocol/
│   └── validation/
│
├── games/
│   └── alien-survival/
│       ├── manifest.json
│       ├── roles/
│       ├── challenges/
│       ├── events/
│       ├── rules/
│       └── world-generation/
│
├── infrastructure/
│   ├── docker/
│   └── scripts/
│
├── docs/
│   ├── architecture.md
│   ├── game-protocol.md
│   ├── security.md
│   ├── game-design.md
│   └── setup-guide.md
│
├── CLAUDE.md
├── package.json
└── README.md
```

You may refine the structure as implementation progresses, but maintain clear separation between:

- Frontend.
- Game server.
- Game engine.
- AI provider integrations.
- Local agent bridge.
- Shared contracts.
- Individual games.

---

## 7. Main System Components

### 7.1 Angular Frontend

The frontend should provide:

- Game discovery.
- Game lobby.
- Player presence.
- Role selection or assignment.
- Individual player views.
- Shared team dashboard.
- Private player information.
- Real-time game events.
- Collaborative discussions and decisions.
- Shared resource monitoring.
- Game history.
- Results and statistics.

The UI must feel like a modern cooperative adventure game.

Avoid the appearance of an enterprise administration dashboard.

Prioritize usability, clarity, and atmosphere over unnecessary animations and decoration.

### 7.2 Game Server

The game server is the authoritative coordinator.

Responsibilities:

- Authenticate users.
- Manage game sessions.
- Manage player connections.
- Coordinate agent tasks.
- Maintain game state.
- Process player actions.
- Validate AI contributions.
- Broadcast game events.
- Persist game history.
- Recover sessions after restarts.

The server must be the single authority for game state.

Clients and AI agents must never directly modify authoritative game state.

### 7.3 Game Engine

The game engine should be deterministic wherever possible.

Suggested modules:

- WorldManager
- ChallengeEngine
- PlayerManager
- ActionResolver
- ResourceManager
- EventManager
- WorldDirector
- GameSessionManager

Responsibilities include:

- Managing game phases.
- Validating player actions.
- Checking game rules.
- Managing shared resources.
- Resolving challenges.
- Applying consequences.
- Determining victory and defeat.
- Generating structured events.

AI can propose challenges, events, narrative developments, and possible outcomes.

However, the game engine must validate and decide what actually happens.

**Never allow an LLM to arbitrarily modify game state.**

### 7.4 World Director

The World Director controls the evolving game narrative.

It should:

- Generate unexpected events.
- Introduce new challenges.
- React to collective player decisions.
- Create narrative consequences.
- Maintain consistency with the current world state.
- Ensure challenges remain fair and achievable.

AI-generated content must follow predefined schemas and game rules.

A deterministic fallback should be available when AI is unavailable.

### 7.5 Local Agent Bridge

Each player runs a lightweight local process.

Responsibilities:

1. Connect to the game host.
2. Authenticate the bridge using a pairing mechanism.
3. Check the approved Claude runtime's availability.
4. Receive assigned tasks.
5. Execute tasks through the approved local runtime.
6. Validate the response structure.
7. Return results to the server.
8. Handle cancellation and reconnection.

The bridge must not expose arbitrary shell or filesystem access to the game server or AI-generated tasks.

Use a provider abstraction similar to:

```typescript
interface AgentProvider {
  checkAvailability(): Promise<AgentStatus>;

  executeTask(
    task: AgentTask,
    context: AgentContext
  ): Promise<AgentResult>;

  cancelTask(taskId: string): Promise<void>;

  dispose(): Promise<void>;
}
```

This interface is illustrative. Refine it based on the officially supported Claude integration.

### Suggested Initial Limits

- Maximum execution time: 45 seconds.
- Maximum agent turns: 3.
- Maximum response size: 8 KB.
- Maximum retries: 1.
- Configurable timeout and retry policies.

All returned responses must be validated before use.

---

## 8. Multiplayer and Collaboration Design

Collaboration must be central to the gameplay.

Do not implement a system where each player simply receives an independent question and submits an answer.

Instead, design challenges that require multiple players to combine information.

### Example: Alien Survival Roles

| Role | Responsibilities | Private Information |
|---|---|---|
| Scientist | Biological analysis | Contamination findings |
| Engineer | Equipment and repairs | Technical blueprints |
| Explorer | Environment exploration | Maps and resource locations |
| Commander | Mission decisions | Mission intelligence |

Support 4–8 players.

Additional roles should be introduced for larger groups.

### Example Challenge

The team needs to produce clean drinking water.

- Scientist discovers that nearby water contains a dangerous mineral.
- Explorer knows where the mineral is naturally concentrated.
- Engineer knows how to construct a filter.
- Commander knows that oxygen supplies are too low for a long expedition.

No individual player has enough information to solve the challenge.

They must communicate, combine findings, and agree on a plan.

The game engine evaluates the final collective action.

### Collaboration Mechanics

Implement:

- Shared objectives.
- Private information.
- Shared resources.
- Team decisions.
- Role dependencies.
- Collective consequences.
- Team-wide victory or defeat.

Major challenges should require meaningful contributions from at least three players.

---

## 9. Alien Survival Game Design

### Basic Campaign

- Players: 4–8.
- Duration: 30–60 minutes.
- Campaign length: Seven in-game days.
- Game type: Fully cooperative.
- Outcome: Team victory or team defeat.

### Shared Resources

- Health.
- Oxygen.
- Food.
- Water.
- Energy.
- Minerals.
- Equipment.

### Example Challenges

1. Find a source of clean water.
2. Repair the damaged spaceship.
3. Survive a toxic storm.
4. Investigate alien communication signals.
5. Discover the cause of the crash.
6. Explore underground caves.
7. Find a way to escape the planet.

### Dynamic Events

Events may include:

- Unexpected alien encounters.
- Equipment failures.
- Resource shortages.
- Environmental hazards.
- Mysterious discoveries.
- Conflicting intelligence.
- New opportunities.
- Consequences of previous decisions.

Events should emerge from the game state and player decisions.

Avoid random events that make the game unfair or impossible.

### AI Personalities

Consider optional AI personalities for entertainment:

- Cautious Scientist.
- Overconfident Engineer.
- Paranoid Explorer.
- Dramatic Commander.

Personalities should affect narrative style and suggestions, not the underlying game rules.

---

## 10. Game Flow

A typical challenge should follow this process:

```text
Generate Challenge
       |
       v
Distribute Private Information
       |
       v
Assign Tasks to Individual Agents
       |
       v
Execute Tasks in Parallel
       |
       v
Collect AI Contributions
       |
       v
Players Discuss Findings
       |
       v
Team Makes a Collective Decision
       |
       v
Game Engine Validates Action
       |
       v
Update Resources and World State
       |
       v
Generate Consequences and New Events
       |
       v
Continue to Next Challenge
```

AI agents should assist players with investigation, analysis, and creative suggestions.

They should not replace the human collaboration that makes the game interesting.

---

## 11. Persistence and Recovery

Use SQLite with WAL mode.

Use Drizzle ORM for database access.

Persist:

- Users.
- Games.
- Game players.
- World states.
- Rounds.
- Challenges.
- Agent tasks.
- Player contributions.
- Game events.
- Game resources.

### Important Requirements

1. Maintain an append-only event history.
2. Store current game snapshots.
3. Use transactions when updating game state.
4. Use sequence numbers for event ordering.
5. Make event processing idempotent.
6. Support player reconnection.
7. Support host restart recovery.
8. Preserve enough history to reconstruct a session.

A temporary host or player disconnection must not destroy the game.

Do not store Claude credentials or complete private Claude conversation transcripts on the host.

Store only the game-related outputs required for gameplay.

---

## 12. Authentication and Security

### Company Authentication

Use OIDC Authorization Code Flow with PKCE where supported.

Company identity authentication and Claude authentication are separate concerns.

Company SSO establishes who the employee is. It does not grant permission to share or reuse Claude credentials.

### Agent Pairing

Use a short-lived, single-use pairing code to associate a local agent bridge with an authenticated player.

Suggested behaviour:

- Pairing code expires after approximately two minutes.
- Pairing code can only be used once.
- Bridge receives its own revocable token.
- Bridge identity is bound to the authenticated employee.
- Browser session and bridge credentials remain separate.

### Security Requirements

- Secure HttpOnly cookies.
- SameSite cookie settings.
- CSRF protection where applicable.
- Session expiration.
- Authorization checks for every game action.
- Private player information must remain private.
- Validate all client and agent inputs.
- Do not log credentials or authentication tokens.
- Do not expose arbitrary server commands.
- Do not allow AI-generated SQL or direct database access.
- Treat AI-generated content as untrusted input.
- Protect against prompt injection.
- Prevent one player from accessing another player's private information.

### Data Restrictions

Do not collect or process:

- Customer or personal data.
- Company source code.
- Internal company documents.
- Production data.
- Confidential business information.

The application is for entertainment only.

---

## 13. AI Task and Response Validation

Use strict schemas for all AI-generated outputs.

Example:

```typescript
interface AgentTask {
  taskId: string;
  gameId: string;
  playerId: string;
  taskType: string;
  instructions: string;
  context: Record<string, unknown>;
  deadline: string;
}

interface AgentResult {
  taskId: string;
  status: "completed" | "failed" | "cancelled";
  result?: Record<string, unknown>;
  error?: string;
}
```

Use Zod or equivalent runtime validation.

Requirements:

- Reject malformed responses.
- Reject unexpected fields where strict validation is appropriate.
- Enforce response size limits.
- Enforce task timeouts.
- Prevent duplicate task execution from creating duplicate contributions.
- Handle unavailable AI providers.
- Support manual player input as a fallback.

AI output must never bypass game rules.

---

## 14. Frontend Experience

The UI should include the following screens:

### Home

- Available games.
- Active games.
- Recent game history.
- Create game action.

### Lobby

- Joined players.
- Player presence.
- Agent connection status.
- Game configuration.
- Start game action.

### Game Dashboard

- Current day and phase.
- Shared resources.
- Active challenge.
- Team progress.
- Recent events.

### Private Player View

- Assigned role.
- Private information.
- Personal tasks.
- Agent status.
- Investigation results.

### Collaboration Area

- Shared findings.
- Player discussions.
- Team decisions.
- Action proposals.

### Event View

- Narrative developments.
- Unexpected events.
- Challenge outcomes.
- Consequences.

### Game Summary

- Victory or defeat.
- Major decisions.
- Key events.
- Player contributions.
- Final statistics.

Do not overcomplicate the interface.

The first version should be functional and visually engaging, with room for future refinement.

---

## 15. Development Strategy

Build the platform incrementally.

Do not attempt to implement the entire platform in one massive change.

Each phase must have:

- Clear objectives.
- Working implementation.
- Tests.
- Updated documentation.
- Acceptance criteria.

### Phase 0 — Technical Validation

Before substantial implementation:

1. Inspect the existing development environment.
2. Confirm Node.js, npm/pnpm, Angular, and TypeScript versions.
3. Investigate official Anthropic integration documentation and applicable restrictions.
4. Confirm whether the intended individual Claude runtime integration is supported.
5. Document the architecture.
6. Identify technical risks.
7. Create a phased implementation plan.

Do not proceed with an unsupported Claude integration.

### Phase 1 — Multiplayer Foundation

Estimated effort: 3–4 days.

Implement:

- Angular application.
- Fastify server.
- Socket.IO.
- Basic authentication boundary.
- Development authentication if company SSO is unavailable.
- Lobby.
- Player joining and leaving.
- SQLite persistence.
- Real-time player presence.

Acceptance criteria:

- At least four users can connect to one host.
- All players see each other in the lobby.
- Player presence updates in real time.
- Disconnections and reconnections are handled.

### Phase 2 — Local Agent Bridge

Estimated effort: 4–5 days, subject to successful compliance validation.

Implement:

- Local bridge application.
- Connection to game host.
- Pairing mechanism.
- Approved Claude runtime detection.
- Authentication and availability checks.
- Task assignment.
- Structured response handling.
- Timeouts.
- Cancellation.
- Reconnection.

Acceptance criteria:

- Four employees can independently connect their own approved Claude runtime.
- Each player can receive and complete a different task.
- The host never receives Claude credentials.
- AI failures do not crash the game server.

### Phase 3 — Game Engine

Estimated effort: 4–5 days.

Implement:

- Game state management.
- Player roles.
- Private information.
- Shared resources.
- Challenge definitions.
- Action validation.
- Deterministic outcomes.
- Event history.
- Persistence and recovery.

Acceptance criteria:

- A complete artificial challenge can be played.
- Multiple players must contribute.
- Invalid actions cannot change the game state.
- Game state survives a server restart.

### Phase 4 — Distributed AI

Estimated effort: 4–5 days.

Implement:

- Parallel agent task execution.
- Player-specific context.
- Contribution aggregation.
- World Director.
- AI-generated events.
- Structured output validation.
- Manual fallback.

Acceptance criteria:

- Multiple individual agents contribute to one challenge.
- The World Director can introduce new events.
- All generated events are validated.
- AI failures do not break gameplay.

### Phase 5 — Alien Survival

Estimated effort: 5–7 days.

Implement:

- Role definitions.
- Seven-day campaign.
- Resource management.
- Challenges.
- Dynamic events.
- Team decisions.
- Consequences.
- Victory and defeat.
- Save and resume.

Acceptance criteria:

- A full campaign can be completed.
- Players must cooperate to succeed.
- Decisions have meaningful consequences.
- The team can win or lose together.

### Phase 6 — Internal Pilot

Estimated effort: 2–3 days.

Test with 4–8 colleagues.

Evaluate:

- Connection stability.
- AI reliability.
- Response latency.
- Gameplay duration.
- Participation balance.
- Game difficulty.
- Enjoyment.
- Host laptop resource consumption.

Use feedback to improve the experience before adding more games.

All estimates are indicative and should be revised based on actual implementation complexity.

---

## 16. Testing Requirements

Use Vitest for unit and integration tests.

Use Playwright for browser-level end-to-end tests.

Create a mock AI provider for automated testing.

Do not require real Claude sessions for ordinary test execution.

Test at least:

- Game state transitions.
- Resource calculations.
- Challenge validation.
- Invalid player actions.
- Player permissions.
- Private information isolation.
- Duplicate events.
- Duplicate task submissions.
- AI response schema validation.
- AI timeouts.
- AI provider failures.
- Player disconnections.
- Player reconnections.
- Server restart recovery.
- Concurrent player actions.

Run tests after each meaningful implementation step.

Do not claim a feature is complete if it has not been tested.

---

## 17. Development Rules for Claude Code

Follow these rules throughout the project.

### Architecture

- Think about the architecture before implementing large features.
- Keep modules small and responsibilities clear.
- Prefer simple, maintainable solutions.
- Avoid unnecessary abstractions.
- Do not introduce infrastructure without a clear requirement.
- Keep game logic independent of the AI provider.
- Keep AI provider integrations replaceable.

### Implementation

- Implement one vertical slice at a time.
- Do not generate thousands of lines of code in a single step.
- Do not leave core functionality as TODO comments.
- Do not create placeholder functionality and describe it as complete.
- Reuse existing project conventions.
- Avoid unnecessary dependencies.
- Keep TypeScript strict.
- Validate inputs at system boundaries.

### Communication

Before starting each phase:

1. Explain the implementation plan.
2. Identify the files and modules affected.
3. Highlight technical risks.
4. Explain important architectural decisions.

After completing each phase:

1. Summarize what was implemented.
2. List important files created or modified.
3. Report tests executed and their results.
4. Explain remaining limitations.
5. Identify the next logical step.

If a major architectural decision needs to change, explain why before making the change.

### Documentation

Keep the following documentation updated:

- `README.md`
- `docs/architecture.md`
- `docs/game-protocol.md`
- `docs/security.md`
- `docs/game-design.md`
- `docs/setup-guide.md`

Document important assumptions and technical decisions.

---

## 18. MVP Definition of Done

The MVP is not complete until all of the following are satisfied:

- [ ] Four or more employees can join a game.
- [ ] Employees authenticate independently.
- [ ] Each player connects their own approved Claude runtime.
- [ ] The host never receives player Claude credentials.
- [ ] Players receive different roles.
- [ ] Players receive different private information.
- [ ] At least three players must contribute to a major challenge.
- [ ] Players can share findings.
- [ ] Players can make collective decisions.
- [ ] Game events evolve based on validated decisions.
- [ ] Invalid AI responses cannot mutate game state.
- [ ] Player disconnection does not destroy the game.
- [ ] Players can reconnect.
- [ ] Host restart recovery works.
- [ ] Game event history is preserved.
- [ ] The game supports team-wide victory and defeat.
- [ ] Manual fallback works when AI is unavailable.

---

## 19. Most Important First Milestone

Do not start by building the entire Alien Survival game.

First prove that the fundamental architecture works.

Build a minimal demonstration where:

1. One employee hosts the platform.
2. Four employees connect through the company network.
3. Each employee runs their own local agent bridge.
4. Each bridge connects to its own approved Claude runtime.
5. The server assigns each employee a different task.
6. The agents return their responses.
7. The game server collects the results.
8. The four players collaborate to solve one artificial challenge.

This is the most important technical milestone.

If this works reliably, the rest of the platform can be developed incrementally.

If it does not work, resolve the architectural or integration issue before building additional features.

---

## 20. First Task — Start Here

Begin by inspecting the existing workspace and environment.

Do not immediately generate the entire application.

Your first response should contain:

1. Your understanding of Chaos Club.
2. Proposed final architecture.
3. Technical risks and assumptions.
4. Anthropic integration compliance findings, with links to official documentation.
5. Recommended repository structure.
6. Detailed Phase 0 and Phase 1 implementation plan.
7. Dependencies and prerequisites.
8. Acceptance criteria for the first milestone.

Then begin Phase 0.

Once Phase 0 is complete, proceed to Phase 1 incrementally.

**Remember: Build a fun multiplayer game platform, not an enterprise AI framework. Keep the architecture reliable, the game experience engaging, and the implementation maintainable.**