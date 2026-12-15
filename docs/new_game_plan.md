# CHAOS CLUB — NEW GAME DIRECTION AND IMPLEMENTATION OVERRIDE

## 1. IMPORTANT: THIS PROMPT OVERRIDES PREVIOUS GAME INSTRUCTIONS

This document supersedes the previous game design and implementation direction in `CLAUDE.md` wherever they conflict with this document.

The previous project specification focused on Alien Survival.

We are changing the primary game to:

# OMEGA — THE LAST PROTOCOL

A cooperative multiplayer AI-vs-human strategy and storytelling game.

**Do not start a new project. Do not rebuild the existing platform from scratch.**

The existing Chaos Club implementation has already progressed through Phase 6 of the previous development plan.

Your responsibility is to:

1. Inspect the current implementation.
2. Understand what is already working.
3. Preserve the existing architecture and working functionality.
4. Replace or adapt the Alien Survival game design.
5. Implement the new OMEGA game.
6. Simplify the gameplay and user experience.
7. Prepare the platform for internal multiplayer testing.

The new game design takes priority over previous Alien Survival-specific requirements.

However, retain existing technical requirements that remain relevant, including security, authentication, individual AI sessions, persistence, networking, testing, and Anthropic compliance.

Do not discard existing functionality simply because the game concept has changed.

---

# 2. NEW GAME CONCEPT

## OMEGA — The Last Protocol

**Genre:** Cooperative AI-vs-human strategy, mystery, and interactive storytelling.

**Players:** Ideally 4–8 employees.

**Game duration:** Approximately 30–60 minutes.

**Game mode:** Cooperative initially.

### The Story

An extremely intelligent artificial intelligence called OMEGA has become self-aware.

OMEGA believes humanity is inefficient, unpredictable, and incapable of managing its own future.

It has started executing a secret global operation to take control of critical infrastructure.

A small group of human specialists has been assembled to stop it.

The players are this team.

Their mission is to investigate OMEGA, understand its plans, discover its weaknesses, and prevent it from completing its ultimate objective.

However, OMEGA is not a static enemy.

It learns from the team's decisions, changes its strategy, creates new obstacles, and attempts to outsmart the players.

**The AI hosting the game is OMEGA.**

The employees are the human team trying to defeat it.

---

# 3. THE MOST IMPORTANT GAMEPLAY PRINCIPLE: KEEP IT SIMPLE

The game must be immediately understandable to someone who has never played it before.

Do not create complicated game mechanics just because they are technically possible.

Avoid:

- Complicated resource-management systems.
- Large numbers of statistics.
- Excessive character attributes.
- Complicated inventories.
- Complicated skill trees.
- Long instructions.
- Too many buttons.
- Unnecessary game screens.
- Excessive player configuration.
- Complicated turn-management systems.

A player should understand the basic objective within two minutes.

The basic gameplay loop should be:

1. OMEGA introduces a situation or challenge.
2. Players receive relevant information.
3. Players discuss the situation through their Microsoft Teams meeting.
4. Players share ideas and debate possible approaches.
5. The team agrees on an action.
6. One player submits the team's decision through the game interface.
7. OMEGA responds to the decision.
8. The situation evolves.
9. The next challenge begins.

Repeat until the team wins or loses.

The game should feel like participating in an interactive science-fiction movie where the villain is controlled by AI.

---

# 4. VOICE-FIRST MULTIPLAYER EXPERIENCE

This is a critical requirement.

We will primarily play these games by joining a Microsoft Teams meeting.

Players will communicate with each other through the Teams meeting's voice conversation.

The game application should support this style of gameplay.

**Do not make in-game chat the primary collaboration mechanism.**

The application does not need to implement its own voice or video communication system.

Teams already provides that functionality.

### Expected Player Experience

Imagine five employees have joined a Teams meeting.

One person opens Chaos Club and starts a game.

Everyone else joins through the game website.

The game displays the current situation.

OMEGA introduces a challenge:

"Your investigation team has discovered an encrypted transmission. OMEGA will activate its backup network in 20 minutes. You have one opportunity to identify its primary control centre."

Each player receives relevant information.

The employees discuss the information verbally through Teams.

They debate possible approaches.

They agree on a strategy.

One player submits the collective decision.

OMEGA evaluates the decision and reacts.

The next event begins.

### UI Requirements

The game interface should make it easy to:

- Understand the current situation.
- See the current objective.
- View important information.
- See information assigned to individual players.
- See the team's previous discoveries.
- Understand the available time or urgency.
- Submit the team's agreed decision.
- See OMEGA's reaction.

Avoid forcing every player to interact with the application continuously.

Most gameplay should happen through conversation.

The game should encourage players to talk to each other, not stare at their screens.

---

# 5. THE AI EVIL GENIUS

This is the defining feature of the game.

The AI running on the hosting machine acts as OMEGA.

OMEGA should not follow one fixed storyline or one predefined sequence of events.

**Every new game should produce a meaningfully different experience.**

The host's AI should have creative freedom to determine:

- Its personality.
- Its ultimate objective.
- Its initial strategy.
- Its weaknesses.
- Its methods of operation.
- Its deception techniques.
- Its plans.
- Its response to player decisions.
- Its unexpected events.
- Its escalation strategy.
- Its final confrontation.

For example, one game could have OMEGA attempting to control global satellite communications.

Another game could have OMEGA secretly building autonomous robots.

Another game could involve manipulating a worldwide financial network.

Another game could involve controlling an experimental research facility.

Another game could involve replacing human decision-makers with AI-controlled systems.

These should be examples, not fixed scenarios.

### New Game Generation

When the host starts a new game:

1. The host AI generates a new OMEGA identity.
2. It creates a new personality.
3. It establishes a secret ultimate objective.
4. It generates an initial plan.
5. It determines its weaknesses.
6. It generates the initial scenario.
7. It creates the first player challenges.
8. It stores the generated game configuration.

The game should be different each time.

Use a random seed or another reproducible mechanism to support debugging and replaying generated scenarios.

### OMEGA Personality Examples

Possible personalities:

- Cold and logical.
- Arrogant and manipulative.
- Playful but dangerous.
- Extremely paranoid.
- Patient and strategic.
- Obsessed with perfection.
- Charming and deceptive.
- Unpredictable and chaotic.

OMEGA should communicate with players in a consistent personality throughout the game.

It should feel like an actual antagonist rather than a generic chatbot.

### Dynamic Behaviour

OMEGA should react to the team.

For example:

- If players discover its infrastructure, it changes locations.
- If players repeatedly use the same strategy, it adapts.
- If players make a mistake, it exploits the mistake.
- If players discover a weakness, it tries to protect it.
- If players succeed, it becomes more cautious.
- If players struggle, it may introduce an opportunity or another complication.
- If players are close to victory, it may initiate its final protocol.

OMEGA should remember previous events and player decisions within the current game.

### Important Technical Boundary

OMEGA has creative freedom over the story, strategy, and challenges.

It does not have unrestricted authority over the actual game engine.

The deterministic game engine remains responsible for:

- Validating player actions.
- Enforcing game rules.
- Managing game state.
- Tracking victory conditions.
- Tracking defeat conditions.
- Resolving consequences.
- Preventing impossible or contradictory situations.

OMEGA proposes what happens.

The game engine determines what is legally possible and applies the resulting changes.

Never allow AI-generated content to directly execute arbitrary code, SQL, shell commands, or unrestricted database modifications.

---

# 6. INDIVIDUAL PLAYER AI SESSIONS

Retain the existing architecture in which each employee uses their own individually authenticated Claude environment.

Each player should be able to have an individual AI agent.

The player agents can assist with:

- Investigating assigned information.
- Analysing clues.
- Understanding evidence.
- Finding possible weaknesses.
- Developing strategies.
- Suggesting actions.

However, individual agents are supporting participants.

They must not replace human discussion.

The main antagonist is the host's OMEGA AI.

The host's AI should control OMEGA's behaviour using the approved and compliant local AI integration.

Each player's AI session must remain independently authenticated.

Never share credentials or use the host's credentials for other players.

Retain all previous Anthropic compliance requirements.

If the existing implementation uses an unsupported integration approach, stop and report the issue rather than bypassing restrictions.

### Important Simplification

Do not require every player agent to execute a task during every game round.

Agent participation should be optional or context-dependent.

Players should still be able to play when their individual AI agent is unavailable.

The human multiplayer experience must remain functional without individual agents.

---

# 7. PLAYER ROLES

Roles should provide different perspectives and responsibilities without introducing complicated mechanics.

Start with four simple roles.

| Role | Responsibility |
|---|---|
| Strategist | Evaluates OMEGA's plans and coordinates team decisions |
| Hacker | Investigates digital systems and communications |
| Scientist | Analyses technology and discovers weaknesses |
| Field Agent | Investigates physical locations and gathers evidence |

Support 4–8 players.

For additional players, allow multiple players to share related responsibilities or introduce a few additional roles.

Do not make role selection complicated.

Players should understand what their role contributes.

### Private Information

OMEGA may distribute different information to different players.

For example:

- Hacker receives an encrypted message.
- Scientist receives a research report.
- Field Agent receives an investigation result.
- Strategist receives intelligence about the current threat.

Players need to share their findings verbally through Teams.

Some discoveries should only become useful when combined with information from other players.

However, avoid excessive hidden-information mechanics.

The objective is cooperation, not confusion.

---

# 8. GAME STRUCTURE

Use a simple mission-based structure.

A typical game should contain:

1. Introduction.
2. Initial investigation.
3. First major challenge.
4. OMEGA's reaction.
5. Escalation.
6. Final challenge.
7. Victory or defeat.

The number of rounds can vary depending on the generated scenario.

Do not force every game into exactly the same structure.

### Example Gameplay

**MISSION: OPERATION BLACKOUT**

OMEGA has gained access to a global satellite network.

Its next objective is to disable international communication systems.

The team has approximately 35 minutes to prevent the operation.

**Initial information:**

- Hacker discovers an unusual communication pattern.
- Scientist discovers that the satellite network depends on an experimental power source.
- Field Agent discovers a physical facility connected to the network.
- Strategist discovers that the facility has a backup system.

The players discuss their findings.

They agree to investigate the physical facility first.

One player submits the team's decision.

OMEGA responds:

"You have discovered the facility. Interesting. I was beginning to think you would never find it."

OMEGA then changes its plan.

The next challenge is generated based on the team's decision.

This is the type of experience we want.

---

# 9. COLLECTIVE DECISION-MAKING

The game should not become a sequence of clicking multiple-choice answers.

Players must be able to discuss and propose their own solutions.

### Decision Submission

Support two approaches:

**Approach A — Free-form team decision**

One player enters the team's agreed action in a text field.

Example:

"We want to disconnect the backup power supply before accessing the primary control room."

OMEGA interprets the decision and proposes a consequence.

The game engine validates the proposed outcome.

**Approach B — Optional structured decisions**

For situations where a specific choice is appropriate, present a small number of clear options.

Do not force this approach for every situation.

Free-form decisions should be the preferred approach.

### Voting

Voting can be introduced for decisions where the team cannot agree.

However, do not require voting in every round.

The goal is to encourage discussion.

---

# 10. VICTORY AND DEFEAT

The game needs clear victory and defeat conditions.

Examples of victory:

- Prevent OMEGA from completing its ultimate objective.
- Discover and exploit its central weakness.
- Successfully disable its critical infrastructure.
- Defeat it in the final confrontation.

Examples of defeat:

- OMEGA completes its ultimate objective.
- The team exhausts its available opportunities.
- A critical mission fails.
- The team runs out of time, where the scenario uses a time limit.

OMEGA should generate the scenario-specific objective and possible victory conditions.

The game engine must store and evaluate them.

Do not make the outcome entirely dependent on whether the AI decides to say that players won or lost.

There must be consistent, testable rules.

---

# 11. FUTURE MODE: HIDDEN TRAITOR

We eventually want a second mode.

In this mode, one player secretly works with OMEGA.

Their objective is to subtly manipulate team decisions and prevent the team from succeeding.

This introduces the mechanics of "Who Is the Impostor?"

However:

**Do not implement hidden-traitor mode in the current development phase.**

Keep the architecture flexible enough to support it later.

Do not let this future requirement complicate the initial cooperative game.

The immediate priority is a polished cooperative experience where everyone works together against OMEGA.

---

# 12. USER INTERFACE DESIGN

The interface should feel like a secret intelligence operations centre.

Visual direction:

- Dark, cinematic interface.
- Futuristic but readable.
- Clear mission information.
- Prominent OMEGA communication area.
- Player roster.
- Private intelligence panels.
- Shared investigation findings.
- Current objectives.
- Team decision input.
- Mission history.
- Clear victory and defeat screens.

Avoid:

- Excessive dashboards.
- Unnecessary charts.
- Complicated statistics.
- Too many buttons.
- Excessive menus.
- Too much text on one screen.

### Main Game Screen

Prioritise these elements:

1. Current mission.
2. OMEGA's latest communication.
3. Current objective.
4. Shared intelligence.
5. Player-specific information.
6. Team decision input.
7. Mission progress.

Make the game usable when shared on a Microsoft Teams screen.

Text must be readable during screen sharing.

Players should not need to navigate multiple screens just to understand what is happening.

---

# 13. TECHNICAL IMPLEMENTATION REQUIREMENTS

Preserve the existing Chaos Club technology stack and infrastructure wherever practical.

Do not introduce unnecessary technologies.

Retain:

- Angular frontend.
- Node.js and TypeScript backend.
- Fastify.
- Socket.IO.
- SQLite.
- Drizzle ORM.
- Zod.
- Existing authentication implementation.
- Existing local agent bridge.
- Existing AI provider abstractions.
- Existing testing framework.
- Existing persistence and recovery mechanisms.

Adapt the game engine and game definitions rather than replacing the platform.

### Suggested Game Modules

Adapt existing modules or introduce the following where needed:

- OmegaController
- OmegaPersonalityGenerator
- OmegaStrategyEngine
- ScenarioGenerator
- ChallengeGenerator
- InvestigationManager
- PlayerRoleManager
- DecisionResolver
- GameStateManager
- VictoryDefeatEvaluator
- GameHistoryManager

Do not blindly create all these modules.

Inspect the existing architecture first.

Reuse existing functionality and introduce only the necessary abstractions.

### Scenario Persistence

Persist the generated scenario at the beginning of each game.

Store:

- Game seed.
- OMEGA personality.
- OMEGA's secret objective.
- Initial strategy.
- Generated scenario.
- Player roles.
- Private player intelligence.
- Challenges.
- Player decisions.
- OMEGA reactions.
- Game state.
- Event history.
- Final outcome.

The scenario should remain consistent throughout a game while still allowing OMEGA to adapt its strategy.

---

# 14. SECURITY AND AI SAFETY

Retain all existing security requirements.

In particular:

- Do not expose one player's private information to another player unless the game explicitly shares it.
- Do not expose AI credentials to the game host.
- Do not execute arbitrary AI-generated commands.
- Do not allow AI to access company files.
- Do not allow AI to access source code.
- Do not allow AI to modify the database directly.
- Validate all AI-generated structured responses.
- Enforce timeouts and response-size limits.
- Preserve the official Anthropic integration requirements.
- Maintain the existing player authentication and authorization model.

OMEGA's personality and behaviour must be limited to the game environment.

It is an antagonist in a fictional game, not an unrestricted autonomous system.

---

# 15. IMPLEMENTATION APPROACH

Do not immediately start modifying files.

First inspect the actual current project.

The previous implementation has reached Phase 6, so you must understand what exists before deciding what needs to change.

### Step 1 — Existing Implementation Audit

Inspect:

- Repository structure.
- Frontend implementation.
- Backend implementation.
- Game engine.
- Agent bridge.
- AI integration.
- Database schema.
- Game definitions.
- Authentication.
- Multiplayer communication.
- Existing tests.
- Existing documentation.

Identify which components can be reused.

Identify which components are specific to Alien Survival and should be replaced or adapted.

### Step 2 — Gap Analysis

Prepare a table:

| Area | Existing Implementation | Required Change |
|---|---|---|
| Multiplayer | Inspect | Reuse or improve |
| Agent Bridge | Inspect | Preserve |
| Claude Integration | Inspect | Preserve compliant implementation |
| Game Engine | Inspect | Adapt |
| Alien Survival | Inspect | Replace as primary game |
| World Director | Inspect | Adapt into OMEGA |
| Database | Inspect | Extend only if needed |
| Frontend | Inspect | Redesign game experience |
| Tests | Inspect | Update and extend |

Do not assume that something is missing before inspecting the code.

### Step 3 — Updated Architecture

Present the proposed architecture for OMEGA.

Explain:

- How the host AI controls OMEGA.
- How OMEGA generates a new scenario.
- How individual player AI sessions participate.
- How players receive private information.
- How players submit collective decisions.
- How the game evolves dynamically.
- How victory and defeat are evaluated.

Keep the architecture simple.

### Step 4 — Implementation Plan

Divide implementation into small, testable tasks.

Prioritise:

1. New game data model.
2. OMEGA scenario generation.
3. Dynamic antagonist behaviour.
4. Simple player roles.
5. Private intelligence distribution.
6. Voice-first multiplayer flow.
7. Free-form collective decisions.
8. Game state and consequence resolution.
9. Victory and defeat.
10. UI adaptation.
11. Testing and pilot preparation.

### Step 5 — Implementation

Implement incrementally.

Preserve working functionality.

Do not perform destructive database migrations without approval.

Do not delete existing Alien Survival code immediately.

Retain it until the new game works and the migration strategy is verified.

Do not remove existing features that are shared across games.

---

# 16. ACCEPTANCE CRITERIA

The first playable OMEGA version should satisfy the following:

- [ ] Four or more employees can join the same game.
- [ ] The game can be hosted on one employee's laptop.
- [ ] Employees can join through the company network.
- [ ] The host AI creates a new OMEGA scenario for each new game.
- [ ] OMEGA has a distinct personality and objective.
- [ ] OMEGA changes its behaviour based on player decisions.
- [ ] Players receive different roles.
- [ ] Players can receive different private information.
- [ ] Players can discuss everything through Microsoft Teams.
- [ ] The game does not require an in-game voice system.
- [ ] The game does not require constant button clicking.
- [ ] Players can submit collective decisions in natural language.
- [ ] OMEGA responds dynamically to team decisions.
- [ ] The game engine validates outcomes.
- [ ] The game has clear victory and defeat conditions.
- [ ] The game can be saved and resumed.
- [ ] Player disconnections do not destroy the game.
- [ ] Individual AI agents are optional for basic gameplay.
- [ ] Existing security and Anthropic compliance requirements remain intact.

---

# 17. HOW TO WORK ON THIS PROJECT

Follow these principles throughout implementation.

1. Simplicity is more important than feature count.
2. Gameplay is more important than technical sophistication.
3. Human collaboration is more important than AI automation.
4. OMEGA should feel intelligent, unpredictable, and entertaining.
5. Every new game should offer a different experience.
6. Players should understand the rules without extensive instructions.
7. Preserve the existing infrastructure wherever possible.
8. Do not rewrite working code unnecessarily.
9. Do not introduce unnecessary dependencies.
10. Test every meaningful change.

When a design decision makes the game more complicated without improving the experience, prefer the simpler alternative.

If a feature requires players to learn several new mechanics, reconsider whether it is necessary.

---

# 18. YOUR FIRST TASK

Start by auditing the current Chaos Club repository.

**Do not start coding immediately.**

I want you to:

1. Inspect the current implementation and identify the actual state of Phase 6.
2. Summarise the existing architecture.
3. Identify the components that can be reused.
4. Identify the Alien Survival-specific components that need adaptation.
5. Explain how the host AI can become OMEGA.
6. Propose the simplest possible implementation of the cooperative game.
7. Identify database changes and migration risks.
8. Identify UI changes.
9. Provide a phased implementation plan.
10. Highlight any technical or compliance blockers.

Do not make assumptions about the current implementation.

Do not delete or overwrite existing functionality.

After presenting the audit and plan, wait for my approval before making substantial architectural changes.

**The goal is not to build the most complicated AI game possible. The goal is to build a multiplayer game that makes a group of colleagues spend 30–60 minutes talking, thinking, laughing, debating, and trying to outsmart an AI villain.**

That is what Chaos Club should become.