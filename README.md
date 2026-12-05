# Warlord of the Cosmos

A top-down 2D game in which you are a mercenary general. Rulers of space kingdoms and empires hire you to attack and defend planets. You fight with procedurally generated, modular units, and you command them only through group objective orders.

- **Design docs** live in the claude.ai Project "Warlord of the Cosmos". Start with `compass/00_READ_FIRST.md` and `spec/00_core_concept.md`. This repository holds **code only**.
- **How to work in this repository:** [`docs/REPO.md`](docs/REPO.md). Read it before changing anything. Coding sessions also load `CLAUDE.md`.

## Quick start

```bash
npm ci             # needs Node 22.12 or newer (see .nvmrc); install once, again after dependency changes
npm run check      # type-check + tests; must pass before every push
npm run dev        # serves every app; open http://localhost:5173/<app>/
npm run build      # builds each app into dist/<app>/ (publishable as a claude.ai artifact)
```

## Apps

| App | Owner | What it is |
|---|---|---|
| `apps/unit-chart/` | compass | Legacy template: the Unit recognition chart v2 (part drawings for every unit type). |

## Stack

TypeScript (strict) · Vite · PixiJS 8 · Vitest. Exact versions are pinned in `package.json`.
