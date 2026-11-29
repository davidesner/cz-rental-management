# CLAUDE.md

## Project

Personal rental-management SaaS: tracks rental contracts + payments + cost statements, computes annual reconciliation (refund/owe number) between landlord and tenant. See `@README.md` and `@package.json` for stack and scripts.

## Commands you can't guess

```bash
# Tests need an admin Postgres URL — each test provisions its own disposable DB
TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/postgres" pnpm test

# `pnpm build` is type-check only (tsc --noEmit); use vercel-build for actual Vite output
pnpm vercel-build

# Stdio MCP server (legacy npm package) from source; the remote MCP is /mcp on the API
pnpm mcp

# List / revoke AI agents connected to the remote MCP (OAuth clients)
pnpm mcp:clients list
```

`pnpm dev` runs API on :3000 + Vite on :5173. Local Postgres expected via Docker container `rental-pg`.

## Architecture (the non-obvious bits)

- **Monorepo with three entrypoints**: `api/` (Vercel serverless), `server/` (Node dev server), `mcp/` (standalone stdio MCP server, published to npm as `@esnerda/cz-rental-management-mcp`).
- **Remote MCP** is `/mcp` on the API (`server/mcp/`): streamable HTTP, OAuth 2.1 via better-auth `jwt()` + `mcp()` plugins (`core/auth/mcp-oauth.ts` holds the policy). It serves the same `mcp/tools/` definitions; each tool calls the REST API **in-process** as the token's user (`IN_PROCESS_USER` env binding in `server/middleware/auth.ts`), so a new tool in `mcp/tools/` appears on both transports. An MCP access token is never accepted on `/api/*`.
- **Skills are served over `/mcp` too** (`core/skills/catalog.ts`, `server/skills/`, `server/mcp/skills-tools.ts`): the MCP skills extension (SEP-2640) plus `list_skills` / `read_skill` fallback tools, always both (the stateless server cannot tell the client). They are read **from GitHub at run time** (`agent-plugin/skills/` on `main`, 5-minute conditional check, last snapshot served on failure), not from disk, so a skill merge reaches agents without a deploy. `read_skill` only serves files a listed skill has; a binary file comes as a signed 5-minute link (`GET /api/skill-files`). Follow `~/.claude/patterns/mcp-skills-serving.md` when touching this.
- **`core/` is framework-free**. All business logic lives in `core/services/*.ts` + `core/lib/*.ts` and is unit-testable in isolation. Routes (`server/routes/`) and MCP tools (`mcp/tools/`) are thin shells calling into `core/`.
- **`agent-plugin/skills/` obsahuje postup, pracovní složka uživatele znalost.** Metodika a parsery per nemovitost žijí v `<nemovitost>/_agent/` u dokumentů; nemovitost se resolvuje přes `AGENTS.md` v kořeni pracovní složky.
- **DB client auto-switches pool size** based on `process.env.VERCEL` (`core/db/client.ts`). Don't add another switch — extend that one.

## Domain rules (REQUIRED knowledge)

**Money is integer haléře (CZK × 100), never float.** Format with `(v/100).toLocaleString('cs-CZ')`.

**Multi-tenant via `ctx.orgId`.** Every service function accepts `orgId` + `allowedPropertyIds` from `ctx`. NEVER trust `orgId` from request body. Auth middleware in `server/middleware/auth.ts` sets these.

**SCD2 temporal pattern** for `contract_terms`, `contract_utility`, `property_service_tariff`: `validFrom` + `validTo` (null = open). Lookups use `core/lib/temporal.ts#validAt`. To amend: insert new row + close prior open in a transaction. **Never mutate `validFrom`** of an existing row.

**Payment timing (`paymentDueDay`, `paymentAppliesTo`) lives on `contract_terms`, not `contract`.** It changes via amendments. Reconciliation reads per-month terms.

**Rent-first allocation** (`core/lib/allocation.ts`): rent → service advance → utilities. Underpayment deficit lands on advances, not rent. Rent reduction (srážka) applied as `rentEffective = max(0, baseRent − reduction)` BEFORE allocation.

**FIFO payment matching with `naturalMonth`** (`core/lib/payment-matching.ts`): payment lands on its naturalMonth slot; overflow only redirects to *completely unpaid* earlier slots. **One payment never splits across months** — surplus stays per-slot.

**Per-kind `matchPeriod` for reconciliation**: union of cost statements whose `periodFrom` is inside the recon period. **Auto-shift** when a prior statement (same kind) ends in our start month — shifts forward to avoid double-count across years.

**Reconciliation persists totals only.** Breakdown is recomputed on every GET. UI flags stale persisted vs live values.

## Conventions

- Add a field: schema → `pnpm db:generate` → edit migration SQL if needed → `pnpm db:migrate` → update service, route, MCP tool, UI page, test. Test with `freshDb()` helper.
- **`agent-plugin/` changes**: bump the version in **both** `agent-plugin/.claude-plugin/plugin.json` (Claude) and `agent-plugin/.codex-plugin/plugin.json` (ChatGPT / Codex) (semver: patch = text fix, minor = new skill/command, major = workflow break) + add `agent-plugin/CHANGELOG.md` entry. CI fails on drift (`pnpm check:plugin-version`). The repo root is the marketplace for both clients (`.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`).
- **`mcp/` changes = a release.** Bump `mcp/package.json#version` + the matching literal in the `FastMCP` constructor in `mcp/index.ts` (CI fails on drift via `pnpm check:mcp-version`) + add an `mcp/CHANGELOG.md` entry. On merge to `main` the `release-mcp` job publishes to npm and tags `mcp-v<version>`; leaving the version alone is how you merge without releasing. Auth is an npm trusted publisher bound to `ci.yml` — **there is no npm token in this repo, and moving the job to another workflow file breaks publishing** until the binding is updated on npmjs.com.
- **No real PII in code or docs.** Use `<placeholder>` style for names/addresses/amounts in examples and tests.
- **Don't commit `.mcp.json`** — contains API tokens. The one exception is `agent-plugin/.mcp.json`, the plugin's bundled connector: a URL only (OAuth at first use), un-ignored explicitly in `.gitignore`. Never put a token in it.
- **Don't compute money in the LLM head.** Write Python scripts (`agent-plugin/skills/rocni-vyuctovani/scripts/`) for arithmetic. The plugin skill explicitly forbids in-head math.
- **`main` is protected — work on a branch and open a PR.** `.github/workflows/ci.yml` must go green first (`test`, `typecheck`, `build`), and the branch must be up to date with `main`. This applies to admins too.
- **Don't narrow `exclude` in `vitest.config.ts` to root-relative globs.** Setting `exclude` replaces vitest's defaults; patterns need a `**/` prefix or vitest collects dependencies' own test files out of nested `node_modules`.
- **Migrations run in the Vercel build**, via `pnpm migrate:deploy` inside `vercel-build` (`scripts/migrate-deploy.ts`). Each environment is double-gated: `VERCEL_ENV=preview` + `PREVIEW_DB_MIGRATIONS=1`, `VERCEL_ENV=production` + `PRODUCTION_DB_MIGRATIONS=1`. So **merging to `main` migrates production** before the new code goes live. Forward-only — rolling back a deploy does not roll back the schema. See `@DEPLOY.md`.

## Reference

- `tests/reference-property-2024.test.ts` — full reconciliation E2E producing a stable reference number. **If this breaks, the math regressed.**
- `@DEPLOY.md` — Vercel + Neon deployment checklist.
- `@agent-plugin/skills/rocni-vyuctovani/SKILL.md` — end-user workflow skill (annual reconciliation).
