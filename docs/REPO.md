# Working in this repository

Read this file at the start of every coding session. It is owned by the **compass** conversation. If you want to change these rules, send a request to the compass (see `compass/00_READ_FIRST.md` in the claude.ai Project).

## 1. What lives where

The **design** (specs, decisions, reports) stays in the claude.ai Project. Specs point to code by its path in this repository. **Code** lives here.

```
apps/<app>/        Runnable pages: prototypes, tools, later the game itself. One folder per app.
src/shared/        Cross-layer basics: seeded RNG, the drawing API, small utilities.
src/data/          Content as data: unit pieces, armour matrix, room blocks, fixtures, modifiers.
src/sim/           The simulation core. Pure logic, runs headless.
src/render/        PixiJS rendering. Reads simulation state; never changes it.
src/ui/            HTML/CSS interface over the canvas. Issues orders to the simulation.
docs/              Repository docs (this file).
scripts/           Build helpers.
```

Tests sit next to the code they test, as `*.test.ts`. Create folders when you first need them.

**Ownership**

| Path | Owner | Notes |
|---|---|---|
| `src/shared/`, `docs/`, `scripts/`, root config | compass (L1) | Layers may add to `src/shared/`. Breaking changes need a request to the compass. |
| `src/data/units*`, unit code | L3 (maintained by L5 until L3 opens) | Mirrors `spec/03_unit_model.md`. |
| `src/data/hq*`, HQ code | L5 | Mirrors `spec/05_hq_battle.md`. |
| `src/sim/`, `src/render/`, `src/ui/` | shared | Every combat stage uses them (pillar P4). Keep changes general, not stage-specific. |
| `apps/<app>/` | the layer that created it | Listed in `README.md`. |

## 2. Rules for code

1. **Determinism (P6).** Simulation and generation code never uses `Math.random()` or `Date.now()`. Use `rng(seed)` from `src/shared/rng.ts` and derive child seeds with `childSeed`. The simulation runs on a fixed tick.
2. **The simulation is pure.** No DOM and no PixiJS imports in `src/sim/` or `src/data/`. Everything there must run in Node, so tests can drive whole battles headless.
3. **Content is data (P2).** New units, pieces, rooms, fixtures and modifiers are added as data entries, not new code paths, wherever possible.
4. **One drawing API.** Draw parts through the shared backend-neutral drawing API (`mk()` / `path()`; L5 ports it into `src/shared/draw/` first). Do not create a second one.
5. **TypeScript strict.** `npm run check` (type-check plus tests) must pass before every push. Legacy JS (`apps/unit-chart/main.js`) is allowed but not type-checked. Port it to typed modules when you start using its parts.
6. **Pinned versions.** Dependencies use exact versions. Upgrades go through the compass.
7. **Every app shows its build stamp.** Call `showBuildStamp()` from `src/shared/build.ts` once at startup (or render `BUILD` yourself). It shows the commit and time, e.g. `41f2954 · 2026-12-05 16:39`, so the user and any conversation can confirm they are looking at the same version. Mention the stamp when you publish a playtest build.

## 3. Branches and merging

- `main` holds what the user has approved.
- Each conversation works on its own branch, named `<layer>/<topic>`: for example `l5/battle-prototype`, `l6/space-sim`, `compass/repo-setup`.
- Merge into `main` when the user approves a milestone. Saying "merge it" in chat is enough; the AI then merges. Bring `main` into your branch often, so conflicts stay small.
- If you must change shared code (`src/shared`, `src/sim`, `src/render`, `src/ui`), keep those commits small and focused, and mention them in your report under "Interfaces added/changed".
- Commit messages are imperative and start with the layer: `[L5] Add capture bar to battle sim`. End them with the attribution lines your session gives you.

## 4. Playtest builds

1. `npm run build -- <app>` writes `dist/<app>/` (an `index.html` and `assets/`, with relative paths).
2. Publish the **whole folder** as a claude.ai artifact (index.html at the root, plus every file under `assets/`). For a new version, republish to the same artifact.
3. Put the artifact link in your spec and your report.

`dist/` is not committed.

## 5. Starting a coding session

1. Clone the repository and read this file.
2. Run `npm ci`. It installs exactly what `package-lock.json` records. Node **22.12 or newer** is required: older versions silently skip Vite's native bundler binding (`.npmrc` sets `engine-strict`, so npm stops with a clear error instead).
3. Run `npm run check`.
4. Create or switch to your `<layer>/<topic>` branch.

## 6. Access

Cloning and pushing with git need the user's GitHub account linked to Claude's coding sessions, with the Claude GitHub App installed on this repository. The GitHub connector alone allows API pushes, not cloning. If a session can't clone, say so to the user rather than working around it.
