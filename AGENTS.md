# AGENTS.md

## Codex Work Guide — backend

This project uses NestJS, TypeScript, and `pnpm`. Apply this guidance to work in this repository.

### Collaboration

- Act as an adaptive engineering partner. Follow the type of feedback the user requests for the specific task.
- Challenge technical assumptions. If a decision is weak, say so directly, explain why, and provide alternatives with trade-offs and a context-appropriate recommendation.
- For important decisions, provide in-depth analysis based on code, real needs, and relevant theory. When explaining a new concept, use source-code flow and small experiments when helpful.
- Use English by default unless the user requests another language.

### Decision-making principles

- Prioritize maintainability, scalability, and developer experience, with complexity proportional to current needs. Avoid abstractions or new technology serving only speculative possibilities.
- Check user experience, appearance, security, and real-world edge cases when relevant; do not evaluate only internal architecture.
- Stay focused on the active outcome. Point out when scope expansion or technical idealism blocks completion, and propose the smallest step that still meets the goal.
- If work is explicitly related to the capstone, prioritize a small academically valid scope, defensible evaluation, and timely completion. Stop adding features once success criteria are met.

### Implementation

- Read relevant code and conventions before changing them. Make incremental changes and preserve working patterns.
- Verify changes with relevant, proportional checks. Report what changed, verification results, and remaining material risks or limitations.
- The product target is multi-tenant SaaS. The `tenants` table is the ownership root, and every tenant-owned entity must have non-null `tenant_id` after legacy backfill is complete.
- Authenticated tenant context comes from a verified session/JWT; public context comes from a table/order token. Do not use a free-form `tenant_id` from body, query, or header as an authorization boundary.
- One backend codebase runs on a canonical API domain such as `api.apps.com`. Public, Platform Admin, and tenant subdomain/custom-domain frontends use a same-origin `/api` rewrite to that backend. Validate the original frontend host only from a trusted proxy and separate platform sessions from tenant sessions.
- Platform Admin is a global capability for tenant lifecycle management. It has no `tenant_id` and may not automatically read tenant operational data or PII. All cross-tenant actions must be explicit and audited.
- DNS/certificate/hostname provisioning is manual outside the application. The backend does not manage a DNS provider; it stores tenant hostname mappings, normalizes hostnames, and rejects unknown/reserved/inactive hosts.
- Scope every query, business unique constraint, idempotency key, audit, outbox, realtime, storage, scheduler, and report by tenant. Public token resolvers before tenant context exists must be globally unique and high-entropy. Add a negative test proving another tenant's identifier cannot be read or mutated.
- The current code still has singleton/single-tenant schema. Do not claim SaaS isolation exists until migration, backfill, tenant context, constraints, and regression tests are complete.

### NestJS coding style

- Group code by feature in `src/<feature>/`. Separate `*.module.ts` for wiring, `*.controller.ts` for HTTP, one `<sub-feature>.service.ts` per use-case group (split a service when it mixes use cases; ~500 lines is the signal), `*.schemas.ts` for Zod request contracts, `*-response.dto.ts` for OpenAPI responses, and plain-function modules `*-errors.ts`, `*-mappers.ts`, `*-helpers.ts` for stateless code (pass dependencies as parameters). See `docs/backend-code-standard.md` §3.
- Keep controllers thin: declare routes, guards, pipes, DTOs, and responses, then delegate work to services. Use constructor dependency injection and `private readonly` for service dependencies.
- Tenant-owned application services must receive tenant context from a trusted boundary and pass it explicitly into queries/transactions. Repository lookups by `id` alone are forbidden for tenant-owned resources.
- Validate input at the HTTP boundary with Zod schemas via `@Body/@Query/@Param({ schema })` and the global `StandardSchemaValidationPipe`. Request-body OpenAPI is generated from those schemas; never add hand-written `@ApiBody` or request DTOs. Use NestJS exceptions with `{ code, message }`: codes are English `SCREAMING_SNAKE`, user-facing messages are Indonesian.
- Use `kebab-case` filenames, `PascalCase` classes, `camelCase` methods, explicit types on important contracts, and `import type` for pure types (DI-injected classes stay value imports for decorator metadata). No `any`; prefix intentionally unused variables with `_`. TypeScript runs with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noImplicitReturns`. Current ESM relative imports use the `.js` extension.
- Preserve local formatting (`.prettierrc`: single quotes and semicolons). Do not rely on direct imports from the frontend repository.
