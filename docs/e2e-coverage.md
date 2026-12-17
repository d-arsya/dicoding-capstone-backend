# E2E scenario to backend test coverage

Source: `../dicoding-capstone-testing/features/**/*.feature` at 2026-12-17. This matrix expands every Examples row. `Direct backend` means the cited test executes the named server predicate through HTTP or a real service. `Related backend` means the cited test exercises only part of the scenario. `E2E only` means its remaining assertion is browser, deployed infrastructure, or external AI behavior. `Backend gap` identifies server behavior still requiring a focused test. A listed test is evidence only after `pnpm test` has actually run with `TEST_DATABASE_URL` for PostgreSQL suites; discovery alone does not count.

Coverage inventory: **144 declared scenarios**, expanded to **207 desktop Gherkin cases** across **30** feature files. `playwright test --list` discovers **214** tests in 30 files: the extra seven are mobile-project runs of existing Gherkin cases. Discovery does not mean those Playwright tests ran or passed.

| Feature:line | Exact scenario / example | Classification | Executable backend evidence or boundary |
| --- | --- | --- | --- |
| `auth/auth-security.feature:7` | Opening /login on the public host redirects to the public landing page | E2E only | Browser hostname/route/banner behavior |
| `auth/auth-security.feature:12` | Opening /login on the platform host redirects to the platform console | E2E only | Browser hostname/route/banner behavior |
| `auth/auth-security.feature:17` | Opening /platform/tenants on a tenant host is blocked from platform console | E2E only | Browser hostname/route/banner behavior |
| `auth/auth-security.feature:22` | Login page with changed=true query displays password changed banner | E2E only | Browser hostname/route/banner behavior |
| `auth/auth-security.feature:27` | Unauthenticated access to /change-password redirects to login | E2E only | Browser hostname/route/banner behavior |
| `auth/auth-security.feature:32` | Authenticated user without mustChangePassword is redirected away from /change-password | E2E only | Browser hostname/route/banner behavior |
| `auth/auth-security.feature:37` | Unauthenticated GET /api/v1/auth/me is rejected with HTTP 401 | Direct backend | auth.controller.e2e-spec.ts; auth.service.spec.ts; security-boundaries.controller.e2e-spec.ts |
| `auth/auth-security.feature:42` | Unauthenticated POST /api/v1/auth/refresh is rejected with HTTP 401 | Direct backend | auth.controller.e2e-spec.ts; auth.service.spec.ts; security-boundaries.controller.e2e-spec.ts |
| `auth/auth-security.feature:47` | Authenticated POST /api/v1/auth/logout without X-CSRF-Token is rejected with HTTP 403 | Direct backend | auth.controller.e2e-spec.ts; auth.service.spec.ts; security-boundaries.controller.e2e-spec.ts |
| `auth/auth-security.feature:52` | Replaying a rotated refresh token is detected and rejected with HTTP 401 | Direct backend | auth.controller.e2e-spec.ts; auth.service.spec.ts; security-boundaries.controller.e2e-spec.ts |
| `auth/login.feature:8` | Successful login redirects each staff role properly [role=owner, expectedUrl=/dashboard] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:8` | Successful login redirects each staff role properly [role=admin, expectedUrl=/app] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:8` | Successful login redirects each staff role properly [role=cashier, expectedUrl=/app] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:20` | Login succeeds with uppercase and padded email | Related backend | auth.service.spec.ts; auth.schemas.spec.ts (loginSchema lowercases email; browser trims whitespace padding) |
| `auth/login.feature:26` | Staff user can submit the login form using the Enter key | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:32` | Failed login with valid email and wrong password | Related backend | auth.service.spec.ts (401 INVALID_CREDENTIALS); auth.schemas.spec.ts; UI alert remains E2E |
| `auth/login.feature:38` | Failed login with unregistered email | Related backend | auth.service.spec.ts (401 INVALID_CREDENTIALS); auth.schemas.spec.ts; UI alert remains E2E |
| `auth/login.feature:44` | Granular client-side validation on tenant login form [email=∅, password=∅, message=Masukkan email yang valid.] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:44` | Granular client-side validation on tenant login form [email=∅, password=∅, message=Kata sandi minimal 8 karakter.] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:44` | Granular client-side validation on tenant login form [email=not-an-email, password=password, message=Masukkan email yang valid.] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:44` | Granular client-side validation on tenant login form [email=banyubening.owner@tumbass.my.id, password=1234567, message=Kata sandi minimal 8 karakter.] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:44` | Granular client-side validation on tenant login form [email=∅, password=password, message=Masukkan email yang valid.] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:44` | Granular client-side validation on tenant login form [email=banyubening.owner@tumbass.my.id, password=∅, message=Kata sandi minimal 8 karakter.] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:59` | Deep-link redirect returns user to requested page after login | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:66` | Open-redirect attempts in login query safely fall back to tenant workspace [maliciousRedirect=https://evil.example.com] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:66` | Open-redirect attempts in login query safely fall back to tenant workspace [maliciousRedirect=//evil.example.com/phish] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:77` | Unauthenticated access to protected tenant routes redirects to login [protectedPath=/dashboard] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:77` | Unauthenticated access to protected tenant routes redirects to login [protectedPath=/reviews] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:77` | Unauthenticated access to protected tenant routes redirects to login [protectedPath=/cashier] | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:88` | Authenticated session persists across page reload and auto-redirects away from login | E2E only | Browser form, redirect, session, or route behavior |
| `auth/login.feature:98` | Logging out clears the tenant session and blocks protected routes | E2E only | Browser form, redirect, session, or route behavior |
| `auth/rbac.feature:6` | Cashier is blocked from unauthorized routes [blockedPath=/dashboard] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:6` | Cashier is blocked from unauthorized routes [blockedPath=/reviews] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:6` | Cashier is blocked from unauthorized routes [blockedPath=/staff] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:6` | Cashier is blocked from unauthorized routes [blockedPath=/settings/restaurant] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:6` | Cashier is blocked from unauthorized routes [blockedPath=/inventory/warehouse] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:6` | Cashier is blocked from unauthorized routes [blockedPath=/assistant] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:20` | Admin is blocked from Owner-only and Cashier-only routes [blockedPath=/dashboard] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:20` | Admin is blocked from Owner-only and Cashier-only routes [blockedPath=/cashier] | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:30` | Owner is blocked from Cashier-only route | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `auth/rbac.feature:35` | Owner has read-only access on the Reviews dashboard | E2E only | Browser route permission; API roles checked in api-security-matrix.controller.e2e-spec.ts |
| `cashier/cashier-pos.feature:7` | Cashier switches between active order queue tabs and refreshes | E2E only | Cashier UI; payment state covered in public-order-flow.spec.ts |
| `cashier/cashier-pos.feature:13` | Cashier opens shift, confirms a pending cash order, and transitions to delivered | Direct backend | public-order-flow.spec.ts |
| `cashier/cashier-pos.feature:22` | Void order form validates required reason and 4-digit Owner PIN [reason=∅, pin=1234, message=Alasan wajib diisi.] | E2E only | Browser modal messages; server validation in cashier-operations.schemas.spec.ts |
| `cashier/cashier-pos.feature:22` | Void order form validates required reason and 4-digit Owner PIN [reason=Salah pesan, pin=12, message=PIN Owner harus 4 digit angka.] | E2E only | Browser modal messages; server validation in cashier-operations.schemas.spec.ts |
| `cashier/cashier-pos.feature:37` | Void order rejects an invalid Owner PIN and succeeds with valid Owner PIN | Direct backend | public-order-flow.spec.ts (Owner PIN, void state) |
| `cashier/cashier-pos.feature:49` | Additional order modal validates empty cart and creates a new cash invoice | Related backend | public-order-flow.spec.ts (separate invoice); cashier-operations.schemas.spec.ts (rejects empty items); modal UI remains E2E |
| `cashier/cashier-pos.feature:61` | Print receipt button appears only after payment and opens valid receipt page | E2E only | Cashier UI; payment state covered in public-order-flow.spec.ts |
| `cashier/cashier-pos.feature:72` | Cashier creates a QRIS additional order, inspects the manual QRIS panel, and settles it | Related backend | public-order-flow.spec.ts (cashier QRIS invoice and manual settlement); panel remains E2E |
| `cashier/cashier-security.feature:7` | Unauthenticated GET /api/v1/orders is rejected with HTTP 401 | Direct backend | security-boundaries.controller.e2e-spec.ts |
| `cashier/cashier-security.feature:7` | Unauthenticated GET /api/v1/shifts/current is rejected with HTTP 401 | Direct backend | security-boundaries.controller.e2e-spec.ts |
| `cashier/cashier-security.feature:7` | Unauthenticated GET /api/v1/realtime/credentials is rejected with HTTP 401 | Direct backend | security-boundaries.controller.e2e-spec.ts |
| `cashier/cashier-security.feature:18` | Owner and Admin are forbidden from Cashier-only /api/v1/shifts/current | Direct backend | security-boundaries.controller.e2e-spec.ts |
| `cashier/cashier-security.feature:18` | Owner and Admin are forbidden from Cashier-only /api/v1/realtime/credentials | Direct backend | security-boundaries.controller.e2e-spec.ts |
| `cashier/cashier-security.feature:30` | Owner and Admin cannot open a cashier shift via POST /api/v1/shifts | Direct backend | security-boundaries.controller.e2e-spec.ts |
| `cashier/cashier-shift.feature:7` | Closed shift disables payment, void, and additional order actions | Related backend | public-order-flow.spec.ts (payment, voidOrder, and createAdditionalOrder rejected when shift is closed); disabled button UI remains E2E |
| `cashier/cashier-shift.feature:15` | Cashier can open a shift and close it with counted cash | Direct backend | public-order-flow.spec.ts |
| `chatbot/chatbot-security.feature:7` | GET chat history without Bearer session token is rejected with HTTP 401 | Direct backend | chatbot.controller.e2e-spec.ts; chat-session.service.spec.ts |
| `chatbot/chatbot-security.feature:13` | POST chat messages without Bearer session token is rejected with HTTP 401 | Direct backend | chatbot.controller.e2e-spec.ts; chat-session.service.spec.ts |
| `chatbot/chatbot-security.feature:19` | POST chat session with invalid table token is rejected with HTTP 404 | Direct backend | chatbot.controller.e2e-spec.ts; chat-session.service.spec.ts |
| `chatbot/chatbot-security.feature:24` | Internal chatbot complaints endpoint without X-Service-Token is rejected with HTTP 401 | Direct backend | chatbot.controller.e2e-spec.ts; chat-session.service.spec.ts |
| `chatbot/chatbot.feature:8` | Chatbot widget displays starter quick replies, disclaimer, and input guardrails | Related backend | chat-session.service.spec.ts; recommendation-gateway.spec.ts (server contract); widget/UI remains E2E |
| `chatbot/chatbot.feature:16` | Customer selects daily recommendation quick reply and can add menu from chat card | Related backend | chat-session.service.spec.ts; recommendation-gateway.spec.ts (server contract); widget/UI remains E2E |
| `chatbot/chatbot.feature:26` | Customer asks about spicy menu options via quick reply | Related backend | chat-session.service.spec.ts; recommendation-gateway.spec.ts (server contract); widget/UI remains E2E |
| `chatbot/chatbot.feature:34` | Customer asks about restaurant opening hours via chatbot | Related backend | chat-session.service.spec.ts; recommendation-gateway.spec.ts (server contract); widget/UI remains E2E |
| `chatbot/chatbot.feature:42` | Chatbot conversation persists across close-reopen and browser reload | Related backend | chat-session.service.spec.ts; recommendation-gateway.spec.ts (server contract); widget/UI remains E2E |
| `chatbot/chatbot.feature:54` | Customer asks chatbot to add a menu item into the cart | Related backend | chat-session.service.spec.ts; recommendation-gateway.spec.ts (server contract); widget/UI remains E2E |
| `chatbot/chatbot.feature:63` | Customer complaint in chatbot escalates to Cashier POS and can be marked handled | Related backend | complaints.service.spec.ts; chatbot.controller.e2e-spec.ts |
| `chatbot/complaints-security.feature:7` | Unauthenticated GET /api/v1/complaints is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts; complaints.service.spec.ts |
| `chatbot/complaints-security.feature:7` | Unauthenticated GET /api/v1/complaints/summary is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts; complaints.service.spec.ts |
| `chatbot/complaints-security.feature:7` | Unauthenticated GET /api/v1/cashier/complaints is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts; complaints.service.spec.ts |
| `chatbot/complaints-security.feature:18` | Cashier is forbidden from Owner/Admin complaint history and summary endpoints | Direct backend | api-security-matrix.controller.e2e-spec.ts; complaints.service.spec.ts |
| `chatbot/complaints-security.feature:25` | Cashier active complaints endpoint returns HTTP 200 without leaking customer chat summaries | Direct backend | api-security-matrix.controller.e2e-spec.ts; complaints.service.spec.ts |
| `evaluation/forecast-and-ai-evaluation.feature:8` | Restock panel and Owner Dashboard match the 7-day Forecast API for ingredient ID, unit, period, prediction, and safety stock | Related backend | inventory-forecast.service.spec.ts (API mapping); UI reconciliation remains E2E |
| `evaluation/forecast-and-ai-evaluation.feature:13` | Menu Chatbot passes 10 catalog questions and 10 out-of-scope questions and records provider and version evidence | E2E only | External AI evaluation and evidence |
| `evaluation/forecast-and-ai-evaluation.feature:19` | Pre-LLM Intent Router classifies and selects the target route before answering across at least 5 intents | E2E only | External AI evaluation and evidence |
| `evaluation/pos-consistency-and-fefo.feature:8` | QR table order matches identically across Customer Tracking, Cashier POS, and Receipt after cash settlement | Related backend | public-order-flow.spec.ts (server tracking, cashier detail, and receipt consistency); three browser surfaces remain E2E |
| `evaluation/pos-consistency-and-fefo.feature:15` | Two-batch FEFO ingredient deduction and Owner Dashboard revenue, tax, and HPP reconcile with zero variance | Related backend | public-order-flow.spec.ts (FEFO deduction plus zero-variance salesBeforeTax, taxCollected, totalCollected, and HPP/gross-profit finance report); UI remains E2E |
| `inventory/inventory-security.feature:7` | Unauthenticated GET /api/v1/ingredients is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `inventory/inventory-security.feature:7` | Unauthenticated GET /api/v1/purchases is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `inventory/inventory-security.feature:7` | Unauthenticated GET /api/v1/stock-opnames is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `inventory/inventory-security.feature:18` | Cashier GET /api/v1/ingredients is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `inventory/inventory-security.feature:18` | Cashier GET /api/v1/purchases is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `inventory/inventory-security.feature:18` | Cashier GET /api/v1/stock-opnames is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `inventory/inventory-security.feature:29` | Owner can read ingredients but is forbidden from Admin-only inventory mutations | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `inventory/inventory.feature:7` | Admin opens the warehouse inventory module | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:7` | Admin opens the purchases inventory module | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:7` | Admin opens the recipes inventory module | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:7` | Admin opens the expiry inventory module | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:7` | Admin opens the stock-opname inventory module | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:7` | Admin opens the restock inventory module | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:7` | Admin opens the restock/drafts inventory module | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:22` | Owner views warehouse stock in read-only mode without add-ingredient controls | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:27` | Admin drills down into the first ingredient detail in warehouse | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:33` | Add ingredient modal validates required name and threshold [name=∅, threshold=10, message=Nama bahan wajib diisi.] | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:33` | Add ingredient modal validates required name and threshold [name=Bahan Uji, threshold=∅, message=Batas minimum harus bilangan bulat 0 atau lebih.] | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:45` | Admin creates a unique ingredient and finds it via warehouse search | Related backend | inventory-purchase-flow.spec.ts (create/search/receive/stock/idempotency); UI remains E2E |
| `inventory/inventory.feature:52` | New purchase draft form validates unselected ingredient | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:58` | Admin creates a purchase draft for a new ingredient, receives stock, and sees updated warehouse stock | Related backend | inventory-purchase-flow.spec.ts (create/search/receive/stock/idempotency); UI remains E2E |
| `inventory/inventory.feature:67` | Admin opens the first menu recipe editor | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `inventory/inventory.feature:73` | Navigating to /inventory root redirects to /inventory/purchases | E2E only | Inventory UI; schema and stock opname service tests are separate |
| `ordering/customer-ordering.feature:7` | Customer opens menu via valid table QR and completes a cash checkout | Direct backend | public-order-flow.spec.ts |
| `ordering/customer-ordering.feature:18` | Customer checks out without optional name using local 08 phone format | Related backend | order.schemas.spec.ts; public-order-flow.spec.ts (phone normalization); form message remains E2E |
| `ordering/customer-ordering.feature:26` | Checkout form validates required and well-formed phone number [phone=∅] | Related backend | order.schemas.spec.ts; public-order-flow.spec.ts (phone normalization); form message remains E2E |
| `ordering/customer-ordering.feature:26` | Checkout form validates required and well-formed phone number [phone=123] | Related backend | order.schemas.spec.ts; public-order-flow.spec.ts (phone normalization); form message remains E2E |
| `ordering/customer-ordering.feature:39` | Customer switches between menu category tabs | E2E only | Browser catalog/cart/search/recommendation behavior |
| `ordering/customer-ordering.feature:49` | Customer searches menu items and sees empty state for unmatched keyword | E2E only | Browser catalog/cart/search/recommendation behavior |
| `ordering/customer-ordering.feature:58` | Customer increments, decrements, and removes an item from the cart | E2E only | Browser catalog/cart/search/recommendation behavior |
| `ordering/customer-ordering.feature:70` | Co-purchase recommendation strip appears after adding a menu item | E2E only | Browser catalog/cart/search/recommendation behavior |
| `ordering/customer-ordering.feature:77` | Invalid table QR token shows not found feedback | Direct backend | public-order-flow.spec.ts |
| `ordering/customer-ordering.feature:82` | Invalid order tracking token shows order not found feedback | Direct backend | public-order-flow.spec.ts |
| `ordering/customer-ordering.feature:87` | Table pending order anti-spam limit blocks the 4th unpaid order with HTTP 409 and cleans up | Direct backend | public-order-flow.spec.ts |
| `ordering/order-idempotency-and-webhooks.feature:7` | Public order creation without Idempotency-Key is rejected with HTTP 400 | Direct backend | public-order-flow.spec.ts |
| `ordering/order-idempotency-and-webhooks.feature:13` | Replaying an identical public order with the same Idempotency-Key returns X-Idempotent-Replay and rejects payload tampering with HTTP 409 | Direct backend | public-order-flow.spec.ts |
| `ordering/order-idempotency-and-webhooks.feature:21` | Public QRIS order creation returns QRIS instructions or graceful QRIS_UNAVAILABLE based on local config | Direct backend | public-order-flow.spec.ts |
| `ordering/order-idempotency-and-webhooks.feature:27` | Unknown webhook provider is rejected with HTTP 404 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `ordering/order-idempotency-and-webhooks.feature:32` | Midtrans webhook rejects malformed payload and rejects cash order payment mismatch with HTTP 400 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `platform/platform-admin.feature:7` | Platform Admin logs in and views tenant list and AI assistant usage | E2E only | Platform UI; platform-auth.service.spec.ts covers credential predicate |
| `platform/platform-admin.feature:15` | Platform Admin searches tenants and opens tenant detail page | Related backend | platform-tenant-flow.spec.ts (search and detail); page navigation remains E2E |
| `platform/platform-admin.feature:24` | Create tenant modal validates required restaurant and owner fields | Related backend | platform-tenant-flow.spec.ts (create and required fields); modal remains E2E |
| `platform/platform-admin.feature:31` | Platform Admin drills down into a tenant AI assistant usage detail page | Related backend | assistant-reporting.spec.ts (platformTenant detail); page remains E2E |
| `platform/platform-admin.feature:38` | Legacy platform route /platform/admins redirects to /platform/tenants | E2E only | Platform UI; platform-auth.service.spec.ts covers credential predicate |
| `platform/platform-admin.feature:38` | Legacy platform route /platform/audit-log redirects to /platform/tenants | E2E only | Platform UI; platform-auth.service.spec.ts covers credential predicate |
| `platform/platform-security.feature:7` | Unauthenticated GET /api/v1/platform/me is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `platform/platform-security.feature:7` | Unauthenticated GET /api/v1/platform/tenants is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `platform/platform-security.feature:7` | Unauthenticated GET /api/v1/platform/sentiment is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `platform/platform-security.feature:7` | Unauthenticated GET /api/v1/platform/assistant-usage is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `platform/platform-sentiment.feature:7` | Platform Admin views cross-tenant sentiment overview and tenant drill-down without PII | Related backend | platform-sentiment-flow.spec.ts (PostgreSQL aggregation and zero-PII enforcement); platform-sentiment.service.spec.ts; UI remains E2E |
| `platform/platform-sentiment.feature:16` | Platform Admin switches sentiment overview across all period ranges | Related backend | platform-sentiment-flow.spec.ts (PostgreSQL 7/30/90/365-day ranges); platform-sentiment.service.spec.ts; UI period switcher remains E2E |
| `platform/platform-sentiment.feature:23` | Platform Admin triggers sentiment model reload from S3 | Direct backend | platform-sentiment.service.spec.ts |
| `reporting/owner-reporting.feature:7` | Owner opens the dashboard overview and sees all KPI and operational panels | Related backend | reporting.service.spec.ts; assistant-reporting.spec.ts (data), panels remain E2E |
| `reporting/owner-reporting.feature:13` | Owner switches period presets and preserves period across drill-down links | Related backend | reporting.schemas.spec.ts; api-security-matrix.controller.e2e-spec.ts; browser period state remains E2E |
| `reporting/owner-reporting.feature:27` | Custom date range rejects reversed dates and ranges over 366 days | Related backend | reporting.schemas.spec.ts; api-security-matrix.controller.e2e-spec.ts; browser period state remains E2E |
| `reporting/owner-reporting.feature:35` | Owner opens the finance and shifts reports | Related backend | reporting.service.spec.ts; assistant-reporting.spec.ts (data), panels remain E2E |
| `reporting/owner-reporting.feature:44` | Owner views AI assistant analytics and sees 30-day retention guard for older dates | Related backend | reporting.service.spec.ts; assistant-reporting.spec.ts (data), panels remain E2E |
| `reporting/owner-reporting.feature:52` | Restaurant Admin can access the AI assistant analytics page | Related backend | reporting.service.spec.ts; assistant-reporting.spec.ts (data), panels remain E2E |
| `reporting/owner-reporting.feature:58` | Paid cash order in cashier POS increments paid transaction count on Owner Dashboard | Direct backend | public-order-flow.spec.ts; reporting.service.spec.ts |
| `reporting/reporting-security.feature:7` | Unauthenticated GET /api/v1/reports/overview is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:7` | Unauthenticated GET /api/v1/reports/shifts is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:7` | Unauthenticated GET /api/v1/reports/assistant is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:18` | Cashier GET /api/v1/reports/overview is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:18` | Cashier GET /api/v1/reports/shifts is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:18` | Cashier GET /api/v1/reports/assistant is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:29` | Admin is forbidden from owner financial reports but allowed on assistant report | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:38` | Owner GET with invalid date range ?from=2026-12-10&to=2026-12-01 on /api/v1/reports/overview is rejected with HTTP 400 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:38` | Owner GET with invalid date range ?from=2025-01-01&to=2026-12-01 on /api/v1/reports/overview is rejected with HTTP 400 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reporting/reporting-security.feature:38` | Owner GET with invalid date range ?from=2026-10-01&to=2026-12-01 on /api/v1/reports/assistant is rejected with HTTP 400 | Direct backend | api-security-matrix.controller.e2e-spec.ts; reporting.schemas.spec.ts |
| `reviews/admin-reviews.feature:5` | Submitted review is scored by AI and Admin can override manual sentiment label | Related backend | public-order-flow.spec.ts; reviews-flow.spec.ts (outbox worker scoring, manual override preservation, and dead-letter handling with mocked SentimentClient); live AI inference remains E2E |
| `reviews/admin-reviews.feature:14` | Admin switches across all sentiment filters and triggers CSV dataset export | Related backend | reviews-flow.spec.ts; public-order-flow.spec.ts (sentiment/needsReview/aiStatus filters and CSV export rows); filter buttons and download UI remain E2E |
| `reviews/admin-reviews.feature:25` | Owner can inspect reviews in read-only mode without manual relabel actions | E2E only | Admin review dashboard, filters, CSV and complaint history UI |
| `reviews/admin-reviews.feature:31` | Admin and Owner see the chat complaints history section on the reviews page | E2E only | Admin review dashboard, filters, CSV and complaint history UI |
| `reviews/customer-review.feature:5` | Review CTA is hidden before payment and appears after order is paid | E2E only | Browser CTA and form behavior; API review gate checked in public-order-flow.spec.ts |
| `reviews/customer-review.feature:15` | Customer submits a review with rating, tags, and comment and cannot submit twice | Direct backend | public-order-flow.spec.ts; reviews.service.spec.ts |
| `reviews/customer-review.feature:27` | Direct review link for an unpaid order blocks submission | Direct backend | public-order-flow.spec.ts; reviews.service.spec.ts |
| `reviews/customer-review.feature:34` | Direct review link with an invalid order token shows not-found state | Direct backend | public-order-flow.spec.ts; reviews.service.spec.ts |
| `reviews/customer-review.feature:39` | Customer submits a rating-only review and duplicate API submission returns HTTP 409 | Direct backend | public-order-flow.spec.ts; reviews.service.spec.ts |
| `reviews/reviews-security.feature:7` | Unauthenticated GET /api/v1/reviews is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `reviews/reviews-security.feature:7` | Unauthenticated GET /api/v1/reviews/summary is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `reviews/reviews-security.feature:7` | Unauthenticated GET /api/v1/reviews/export is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `reviews/reviews-security.feature:18` | Cashier GET /api/v1/reviews is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `reviews/reviews-security.feature:18` | Cashier GET /api/v1/reviews/summary is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `reviews/reviews-security.feature:28` | Owner cannot call Admin-only manual sentiment or retry-sentiment endpoints | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `reviews/reviews-security.feature:35` | Public review POST rejects invalid rating 0 with HTTP 400 | Direct backend | public-order-flow.spec.ts |
| `reviews/reviews-security.feature:35` | Public review POST rejects invalid rating 6 with HTTP 400 | Direct backend | public-order-flow.spec.ts |
| `reviews/reviews-security.feature:45` | Public review POST rejects unknown order token with HTTP 404 | Direct backend | public-order-flow.spec.ts |
| `security/isolation.feature:7` | Internal AI sentiment endpoint rejects requests without X-Service-Token | E2E only | External Python AI service /v1/internal/sentiment/predict guard; NestJS internal service-token guard covered separately in chatbot.controller.e2e-spec.ts |
| `security/isolation.feature:12` | Internal AI sentiment endpoint rejects requests with an invalid X-Service-Token | E2E only | External Python AI service /v1/internal/sentiment/predict guard; NestJS internal service-token guard covered separately in chatbot.controller.e2e-spec.ts |
| `security/isolation.feature:17` | Unpaid order cannot receive a customer review via public API | Direct backend | public-order-flow.spec.ts |
| `settings/recommendation-security.feature:7` | Unauthenticated GET /api/v1/recommendation-settings is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/recommendation-security.feature:7` | Unauthenticated GET /api/v1/cashier/recommendations is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/recommendation-security.feature:17` | Cashier is forbidden from recommendation curation settings but allowed on cashier recommendations | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/recommendation-security.feature:24` | Owner can view recommendation settings but cannot mutate category roles or menu companions | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:7` | Unauthenticated GET /api/v1/restaurant-config is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:7` | Unauthenticated GET /api/v1/restaurant-config/info is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:7` | Unauthenticated GET /api/v1/restaurant-config/tax-rates is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:7` | Unauthenticated GET /api/v1/categories is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:7` | Unauthenticated GET /api/v1/tables is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:20` | Cashier GET /api/v1/restaurant-config is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:20` | Cashier GET /api/v1/restaurant-config/tax-rates is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:20` | Cashier GET /api/v1/categories is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:20` | Cashier GET /api/v1/tables is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/settings-security.feature:32` | Owner can read restaurant config but is forbidden from Admin-only categories and tables APIs | Direct backend | api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:7` | Owner opens the restaurant store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:7` | Owner opens the info store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:7` | Owner opens the tax store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:18` | Tax rate form rejects invalid rate "" [message=Tarif wajib diisi.] | Related backend | restaurant-info.schemas.spec.ts; restaurant configuration form remains E2E |
| `settings/store-settings.feature:18` | Tax rate form rejects invalid rate "150" [message=Tarif harus berada di antara 0% dan 100%.] | Related backend | restaurant-info.schemas.spec.ts; restaurant configuration form remains E2E |
| `settings/store-settings.feature:29` | Admin opens the restaurant store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:29` | Admin opens the info store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:29` | Admin opens the tax store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:29` | Admin opens the products store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:29` | Admin opens the tables store settings page | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:42` | Admin searches products, validates empty category modal, and opens new product editor | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:52` | Admin searches QR tables and validates empty create table modal | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:60` | New product editor validates required fields and existing product editor loads curation panels | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `settings/store-settings.feature:71` | Navigating to /settings root redirects to /settings/restaurant | E2E only | Store settings/product/table UI; API role guards checked in api-security-matrix.controller.e2e-spec.ts |
| `smoke/health.feature:4` | Backend and AI services report healthy status | E2E only | Deployed service and frontend hostname smoke |
| `smoke/health.feature:9` | Multi-surface hostnames route to the right landing surfaces | E2E only | Deployed service and frontend hostname smoke |
| `smoke/health.feature:14` | Host context API resolves public, tenant, and platform surfaces and rejects unknown hosts with HTTP 404 | E2E only | Deployed service and frontend hostname smoke |
| `staff/staff-security.feature:7` | Unauthenticated GET /api/v1/staff is rejected with HTTP 401 | Direct backend | api-security-matrix.controller.e2e-spec.ts; staff.service.spec.ts |
| `staff/staff-security.feature:12` | Cashier sees zero staff accounts on GET and is rejected with HTTP 403 on POST | Direct backend | api-security-matrix.controller.e2e-spec.ts; staff.service.spec.ts |
| `staff/staff-security.feature:19` | Cross-role staff creation is rejected with HTTP 403 | Direct backend | api-security-matrix.controller.e2e-spec.ts; staff.service.spec.ts |
| `staff/staff.feature:7` | Owner opens staff management and sees Admin scope with existing accounts | E2E only | Staff UI modals; role hierarchy checked in api-security-matrix.controller.e2e-spec.ts |
| `staff/staff.feature:13` | Owner create-Admin modal validates required fields | E2E only | Staff UI modals; role hierarchy checked in api-security-matrix.controller.e2e-spec.ts |
| `staff/staff.feature:22` | Owner reset password and reset PIN modals reject invalid values | E2E only | Staff UI modals; role hierarchy checked in api-security-matrix.controller.e2e-spec.ts |
| `staff/staff.feature:31` | Admin opens staff management and sees Cashier scope with existing accounts | E2E only | Staff UI modals; role hierarchy checked in api-security-matrix.controller.e2e-spec.ts |
| `staff/staff.feature:37` | Admin create-Cashier modal validates required fields | E2E only | Staff UI modals; role hierarchy checked in api-security-matrix.controller.e2e-spec.ts |

Totals: E2E only 86; Direct backend 85; Related backend 36; Backend gap 0.

## Execution gate

`CI=true` without `TEST_DATABASE_URL` fails during Vitest config load. For local PostgreSQL suites use a disposable development database: the migration helper drops its schema. Record file/test pass counts from an actual `pnpm test` run, and inspect Vitest output for skipped/todo tests. This matrix does not convert Playwright discovery into backend execution.

## Verification on 2026-12-17

- Backend Vitest with disposable PostgreSQL: **67 files, 299/299 tests passed**, zero failed, pending, skipped, or todo assertions in the JSON reporter (adding credential rejection tests in `auth.service.spec.ts` & `auth.schemas.spec.ts`, empty-item guard in `cashier-operations.schemas.spec.ts`, optional-name/phone rejection in `order.schemas.spec.ts`, tax-rate schema checks in `restaurant-info.schemas.spec.ts`, closed-shift `void`/`additional-order` guards + 3-surface server consistency + HPP/gross-profit zero-variance checks in `public-order-flow.spec.ts`, `platform-sentiment-flow.spec.ts`, and `reviews-flow.spec.ts`).
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and `pnpm build` passed. A negative `CI=true` run without `TEST_DATABASE_URL` failed at configuration load (`CI requires TEST_DATABASE_URL for the PostgreSQL test suites`).
- Playwright `--list` discovered **214** cases; this was discovery only. Browser and external-AI cases in the matrix were not executed in this backend run.
