# AGENTS.md — Bamboo Project Guide

## Project Overview

**Bamboo (竹)** is a local-first Mandarin Chinese reading and spaced-repetition (SRS) web application built around infer-first reading: read uninterrupted first (Pass 1), mark unfamiliar words in context, reveal definitions and character breakdowns, re-read with inline pinyin support and sentence translations (Pass 2), and review vocabulary using FSRS anchored to the original sentences.

## Architecture & Tech Stack

- **Frontend (`index.html`, `src/`, `app/`, `components/`):** Vite + React 19 + React Router + Tailwind CSS v4 + Radix UI. Standard client-side SPA that can be hosted on any static host with SPA fallback.
- **Local-First Storage (`lib/db/`):** Dexie.js (IndexedDB) is the primary store for passages, marks, word bank, contexts, FSRS cards, review logs, settings, offline CC-CEDICT dictionary (`public/dict/cedict.json`), and LLM caches.
- **Shared Core (`lib/`):** Runtime-agnostic Chinese segmentation (`lib/segment/`), FSRS scheduling (`lib/srs/`), pinyin/dictionary utilities (`lib/dict/`), and LLM provider/prompts/schemas (`lib/llm/`).
- **Edge API (`worker/index.ts`):** Thin Web Standards (`Request`/`Response`/`fetch`) adapter currently deployed to Cloudflare Workers via `@cloudflare/vite-plugin` and `cf` CLI (`cloudflare.config.ts`). Handles `/api/llm/*` (opt-in CORS proxy / future subscriber LLM access) and will host future auth, sync, and billing endpoints.

## Development Commands

- `npm install` — Install dependencies
- `npm run dev` — Start local Vite + Cloudflare Workers dev server
- `npm run build` — Build production SPA assets and Worker bundle
- `npm run preview` — Preview built SPA and Worker locally
- `npm run deploy` — Build and deploy to Cloudflare Workers via `cf deploy`
- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)
- `npm run lint` — Run ESLint across the codebase
- `npm run test` — Run Vitest unit tests
- `npm run build:dict` — Re-download and compile CC-CEDICT into `public/dict/cedict.json`

## Engineering Standards

- **Prioritize optimal language acquisition:** Ground product and UI/UX decisions in Second Language Acquisition (SLA) principles — protecting reading flow, encouraging contextual inference ("desirable difficulty"), bridging Chinese character-to-sound gaps before falling back to English, and anchoring review to authentic sentence context — rather than zero-friction passive shortcuts that weaken retention.
- **Best-practice architecture over quick fixes:** Default to standard, maintainable patterns (semantic HTML, atomic Dexie transactions, strict Zod validation, SSRF-guarded proxies) rather than temporary workarounds.
- **Surface tradeoffs upfront:** When a simpler shortcut exists alongside the proper solution, explicitly state what the shortcut sacrifices and recommend the proper pattern unless the user asks for a quick throwaway test.
- **Design for real-world deployments, not `localhost`:** Account for CORS, SSRF protection on user-supplied URLs, offline/slow networks, mobile touch viewports, and hosting limits (e.g., 25 MiB static asset limit).
- **Stay platform-portable (no vendor lock-in):**
  - Isolate hosting/deployment configuration to `cloudflare.config.ts`, `vite.config.ts`, and thin adapter glue in `worker/`. Never import Cloudflare-specific packages or bindings inside `src/`, `app/`, `components/`, or `lib/`.
  - Write server handlers against Web Standards (`Request`, `Response`, `fetch`, `URL`, Web Crypto) or portable routers (e.g., Hono) so the API can run on Cloudflare Workers, Node.js, Bun, Deno, Vercel, or AWS Lambda with minimal adapter changes.
  - When adding cloud persistence (sync, auth, billing), keep database access behind a portable repository/ORM layer (e.g., Drizzle ORM) rather than scattering vendor-specific DB calls through business logic.
- **Preserve the BYOK privacy boundary:**
  - By default, BYOK LLM requests go directly from the browser to the user's configured provider — never touching Bamboo's servers.
  - Only route BYOK requests through `/api/llm/*` when the user explicitly opts into the CORS proxy.
  - Never log, persist server-side, or include `settings.apiKey` in cloud sync.
- **Cloudflare tooling:** Use `cf` CLI + `cloudflare.config.ts` (do not add Wrangler config files unless explicitly requested).

## Git & Commit Guidelines

- Follow **Conventional Commits** with concise, lowercase, descriptive messages explaining both *what* changed and *why*:
  - `feat: ...` — new user-facing capability
  - `fix: ...` — bug fix
  - `perf: ...` — performance improvement
  - `refactor: ...` — structural code improvement with no behavior change
  - `docs: ...` — documentation updates
  - `chore: ...` — build, tooling, or config maintenance
- **One atomic unit of work per commit (commit as you go):** Each commit should represent a single feature, bug fix, performance improvement, or refactor so any individual change can be cleanly rolled back without affecting unrelated work. When implementing a multi-item changelist, complete, verify, and commit each item individually before moving to the next — never batch multiple distinct features into one large commit at the end, even when they touch the same file.
- Always run `npm run typecheck` and `npm run build` before each commit.
