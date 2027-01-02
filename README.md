# RailBondhu Backend API

Backend HTTP API for the RailBondhu railway booking platform. Built with Node.js, Express 5, PostgreSQL, Prisma 7, Better Auth, and Zod.

This repository (`apps/api`) is the Git root for the backend; it is a standalone pnpm project, not a workspace subpackage of a parent Git repository.

## Technology Stack

- **Runtime:** Node.js (`^20.19.0 || ^22.12.0 || >=24.0.0`), ES modules (`"type": "module"`), `pnpm@12.29.0`
- **HTTP:** Express 5.3.0, `express-rate-limit` 8.7.6
- **Database:** PostgreSQL, Prisma 7.10.1 with `@prisma/adapter-pg` and `pg` 8.23.1
- **Authentication:** Better Auth 1.7.32 with `@better-auth/prisma-adapter`
- **Validation:** Zod 4.6.7
- **IDs:** `@paralleldrive/cuid2` 2.3.1
- **Observability:** Pino 10.4.0 / `pino-http` 11.0.0 with sensitive-field redaction and `x-request-id` request context
- **Testing:** Vitest 4.1.12, Supertest 7.3.2, `@vitest/coverage-v8`

## Project Structure

```text
api/index.js                 Vercel serverless entrypoint (default-exports createApp())
src/server.js                Local HTTP server startup and graceful shutdown (SIGTERM/SIGINT)
src/app.js                   Express app factory, middleware, route registration
src/config/                  Environment validation (env.js, env-schema.js), Better Auth (auth.js)
src/db/prisma.js             PrismaClient + PrismaPg adapter pool
src/common/errors.js         AppError types (400/401/403/404/409/500)
src/middleware/              requestContext, rateLimiters.auth, errorHandler, notFoundHandler
src/lib/                     Pino logger, HTTP logger, Better Auth Node handler
src/modules/auth/            /api/auth/*splat route
src/modules/health/          GET /health
src/modules/trains/          GET /api/trains/search
src/modules/reservations/    Holds, cancellation, and expiration (routes/controller/service/validator)
src/modules/bookings/        POST /api/bookings/confirm (routes/controller/service/validator)
src/generated/prisma/        Generated Prisma 7 client (output configured in prisma/schema.prisma)
prisma/schema.prisma         Database models and enums
prisma.config.js             Prisma 7 CLI config (schema, datasource URL, shadow database URL, seed)
prisma/migrations/           Ordered SQL migrations + migration_lock.toml
prisma/seed.js               Fictional demo stations/trains/schedules/stops
tests/*.test.js              Unit/route/controller tests (no database required)
tests/integration/           PostgreSQL integration tests + isolated setup
vercel.json                  Functions, rewrites, and cron schedule
.env.example                 Documented environment variable template (fake placeholders only)
```

## Installation and Local Development

Requirements: Node.js 20.19+/22.12+/24+, pnpm 12.29.0, and PostgreSQL.

```powershell
pnpm install
Copy-Item .env.example .env   # fill in real local values; never commit .env
pnpm db:generate              # regenerate src/generated/prisma from prisma/schema.prisma
pnpm db:migrate               # development migrations (uses SHADOW_DATABASE_URL)
pnpm db:seed                  # optional fictional demo data
pnpm dev                      # node --watch src/server.js, listens on PORT (default 4000)
```

Other scripts in `package.json`:

| Command | Purpose |
|---|---|
| `pnpm start` | `node src/server.js` (connects to the database before listening) |
| `pnpm db:deploy` | `prisma migrate deploy` (non-destructive production migration apply) |
| `pnpm db:studio` | `prisma studio` |
| `pnpm db:seed` | `node prisma/seed.js` (upserts fictional demo stations, trains, schedules, stops) |
| `pnpm test` | `vitest run` on `tests/*.test.js` |
| `pnpm test:watch` | `vitest` watch mode |
| `pnpm test:integration` | `vitest run --config tests/integration/vitest.config.mjs` |

`src/config/env.js` loads `.env` with `dotenv` and validates it with Zod at startup; invalid configuration terminates the process with exit code 1.

## Environment Variables

Names only; never commit values. Required variables are enforced at startup by `src/config/env-schema.js`.

| Name | Required | Validation / default | Used by |
|---|---|---|---|
| `DATABASE_URL` | Yes | Valid URL | Prisma adapter (`src/db/prisma.js`), Prisma CLI, tests |
| `BETTER_AUTH_SECRET` | Yes | ≥ 32 chars; placeholder markers rejected | Better Auth (`src/config/auth.js`) |
| `BETTER_AUTH_URL` | Yes | Valid URL | Better Auth `baseURL` |
| `FRONTEND_URL` | Yes | Valid URL | Better Auth `trustedOrigins` |
| `CRON_SECRET` | Operationally required for cron | ≥ 16 chars, optional in schema | `Authorization: Bearer <CRON_SECRET>` on `POST /api/reservations/expire`; fails closed with 401 if unset |
| `NODE_ENV` | No | `development` \| `test` \| `production`; default `development` | Secure cookies when `production`, logger level, health response |
| `PORT` | No | Positive integer; default `4000` | `src/server.js` |
| `PAYMENT_MODE` | No | `sandbox` \| `live`; default `sandbox` | Validated at startup |
| `SHADOW_DATABASE_URL` | Dev/test only | Valid URL (not in `envSchema`) | `prisma.config.js` (`shadowDatabaseUrl`) and `tests/integration/setup.js` |
| `DB_POOL_MAX` | No | Integer 1–100; default `10` | `PrismaPg` pool max |
| `DB_POOL_CONNECTION_TIMEOUT_MS` | No | Integer 0–120000; default `10000` | `PrismaPg` connection timeout (0 disables) |
| `DB_POOL_IDLE_TIMEOUT_MS` | No | Integer 0–600000; default `30000` | `PrismaPg` idle timeout (0 disables) |
| `TRUST_PROXY` | No | `"false"`, `"loopback"`, or integer hop count 0–10; default `"false"` | Express `trust proxy` (`src/app.js`) |
| `RATE_LIMIT_AUTH_WINDOW_MS` | No | Integer 1000–3600000; default `900000` | Auth rate-limit window |
| `RATE_LIMIT_AUTH_MAX` | No | Integer 1–10000; default `20` | Auth rate-limit max requests per key per window |
| `SHUTDOWN_TIMEOUT_MS` | No | Integer 1–120000; default `10000` | Graceful shutdown deadline in `src/server.js` |

Note: `TRUST_PROXY` does **not** accept the literal string `true` in the current schema. Keep `false` for direct/local use and set an explicit hop count or `loopback` only behind a known reverse proxy.

## Database Setup and Prisma Migrations

`prisma/schema.prisma` defines Better Auth tables (`User`, `Session`, `Account`, `Verification`), timetable tables (`Station`, `Train`, `TrainSchedule`, `TrainStop`, `SeatClass`, `Seat`), and booking/reservation tables (`SeatReservation`, `Booking`, `Passenger`). Enums: `Weekday`, `ReservationStatus` (`HELD`, `CONFIRMED`, `CANCELLED`, `EXPIRED`), `BookingStatus` (`CONFIRMED`). Prisma 7 uses `prisma.config.js`; the generated client is written to `src/generated/prisma` and loaded in `src/db/prisma.js` via `createRequire`.

Ordered migrations in `prisma/migrations/` (provider `postgresql`):

1. `20261227120402_init_better_auth`
2. `20261228143053_add_train_search_foundation`
3. `20261228232000_add_seat_reservation_foundation` — installs `btree_gist`, creates `SeatClass`, `Seat`, `SeatReservation`, checks, and the `SeatReservation_no_overlap_active` GiST exclusion constraint
4. `20261228235347_add_seat_reservation_foundation` — drops custom stop FKs (foundation chain step)
5. `20261229070000_restore_seat_reservation_stop_foreign_keys` — restores same-schedule stop FKs
6. `20261230104339_add_booking_and_passenger` — adds `bookingId`, `Booking`, `Passenger`, and composite FK/unique constraints

Key database integrity rules:

- `SeatReservation_no_overlap_active`: excludes overlapping active (`HELD`/`CONFIRMED`) reservations for the same `scheduleId`, `serviceDate`, and `seatId` over the half-open stop range `[fromStopOrder, toStopOrder)`.
- `SeatReservation_stop_order_range_chk`: `fromStopOrder >= 0 AND toStopOrder > fromStopOrder`.
- `SeatReservation_hold_expiry_chk`: `HELD` rows require `holdExpiresAt`.
- `CREATE EXTENSION IF NOT EXISTS btree_gist` in migration 3 requires the database role to have extension creation privilege (or the extension pre-installed by a DBA).

Commands:

```powershell
pnpm db:generate   # prisma generate; run after schema changes / on CI build
pnpm db:migrate    # prisma migrate dev (local development only; requires SHADOW_DATABASE_URL)
pnpm db:deploy     # prisma migrate deploy (use for production and pre-traffic releases)
pnpm db:studio     # prisma studio
```

Do not run `prisma migrate dev` or `migrate reset` against production.

`pnpm db:seed` upserts fictional demo stations (`DEMO-*`), trains (`DEMO-101`, `DEMO-102`), schedules, and stops, including an overnight journey using `arrivalDayOffset`/`departureDayOffset`. All seeded schedules and times are fictional demo data, not verified Bangladesh Railway schedules. The seed does not create seats or reservations.

## Authentication and Authorization

- Better Auth is configured in `src/config/auth.js` with the Prisma adapter, `emailAndPassword.enabled: true`, `session.cookieCache.enabled: false`, `trustedOrigins: [FRONTEND_URL]`, and `advanced.useSecureCookies: env.NODE_ENV === "production"`.
- `ALL /api/auth/*splat` is handled by Better Auth's Node handler and rate-limited by `rateLimiters.auth` (`src/middleware/rate-limit.js`).
- Reservation hold, reservation cancellation, and booking confirmation controllers call `auth.api.getSession({ headers: req.headers, returnHeaders: true })`, return `401 UNAUTHORIZED` when there is no valid session/user, and forward `Set-Cookie` headers from session refresh before running service logic.
- The `userId` passed to reservation/booking services is always derived from the session and placed last to override any client-supplied `userId`.
- `POST /api/reservations/expire` does **not** use a Better Auth session; it requires `Authorization: Bearer <CRON_SECRET>`, compared with `crypto.timingSafeEqual` after a length check. Missing `CRON_SECRET` or header results in `401 UNAUTHORIZED`.

## Domain Functionality

### Train search (`src/modules/trains/`)

`GET /api/trains/search` takes `from`, `to`, and `date` (`YYYY-MM-DD`, valid calendar date, `from !== to`). It looks up active stations by code, finds active schedules serving both stations, selects the eligible departure and arrival stops (`stopOrder` increasing), resolves `runningDays` using the departure stop's `departureDayOffset`, computes the UTC arrival date using `arrivalDayOffset - departureDayOffset` and formats the arrival time in UTC, and sorts by departure time then train number. Unknown station codes return `404`; validation errors return `400 VALIDATION_ERROR`.

### Reservation hold (BSR-1, `src/modules/reservations/service.js`)

`createSeatHold` validates `scheduleId`, `seatId`, `serviceDate`, `fromStopOrder`, `toStopOrder` (plus server-derived `userId`), verifies the active schedule, active seat belonging to that schedule, existing user, and stops belonging to that schedule. Inside a transaction it first marks expired `HELD` rows for the same schedule/seat/service date as `EXPIRED`, then creates a `HELD` reservation with `holdExpiresAt = now + 10 minutes` (`HOLD_DURATION_MINUTES = 10`). The PostgreSQL exclusion constraint enforces segment non-overlap; the verified `P2039` + `23P01` adapter error is mapped to `409 SEAT_RESERVATION_CONFLICT`.

### Reservation cancellation (BSR-2, `src/modules/reservations/service.js`)

`cancelReservation` runs in a transaction and enforces ownership (missing or foreign reservations both return `404`):

- `HELD` (with `bookingId === null`): atomically transitions to `CANCELLED`.
- `CONFIRMED` (with `bookingId !== null`): locks the reservation with `FOR UPDATE`, computes the departure instant in UTC from `serviceDate` + `fromStop.departureDayOffset` + `fromStop.departureTime`, and enforces a **2-hour** cancellation deadline (`CONFIRMED_CANCELLATION_DEADLINE_HOURS = 2`) against database `clock_timestamp()`. The JavaScript deadline pre-check (`databaseNow >= cancellationDeadline`) returns `409 RESERVATION_CANCELLATION_DEADLINE_PASSED`; the conditional SQL `UPDATE` repeats the deadline predicate, and if it affects zero rows the service returns `409 RESERVATION_UNAVAILABLE`.
- `CANCELLED`, `EXPIRED`, or inconsistent rows return `409` (`RESERVATION_ALREADY_CANCELLED`, `RESERVATION_CANCELLATION_NOT_ALLOWED`, or `RESERVATION_UNAVAILABLE`).

### Reservation expiration (BSR-3, `src/modules/reservations/service.js`)

`expireHeldReservations()` runs in a transaction and acquires `pg_try_advisory_xact_lock(hashtext('railbondhu:reservation-expiration'))`. If another run holds the lock, it returns `{ lockAcquired: false, processed: 0, expiredReservationIds: [] }`. Otherwise it selects up to `EXPIRATION_BATCH_SIZE = 500` rows with `status = 'HELD'`, `bookingId IS NULL`, `holdExpiresAt <= clock_timestamp()` using `FOR UPDATE SKIP LOCKED`, updates them to `EXPIRED`, and returns `{ lockAcquired: true, processed, expiredReservationIds }`. The service accepts a `batchSize` option (integer 1–10000), but the HTTP endpoint calls it with defaults only. Hold creation also performs on-demand lazy expiry of expired holds for the same schedule, seat, and service date.

### Booking confirmation and passengers (`src/modules/bookings/`)

`POST /api/bookings/confirm` requires `reservationIds` (unique, ≥ 1) and `passengers` (≥ 1), where each passenger has `seatReservationId`, `fullName`, and `age` (integer 1–120), and exactly one passenger maps to each reservation ID. Inside a transaction the service verifies ownership, ensures all reservations are unexpired `HELD` rows with `bookingId === null` for the same schedule and service date, creates a `Booking` with a `RB-<cuid2>` reference, atomically claims the reservations via conditional `updateMany` (`status = CONFIRMED`, `bookingId` set, `holdExpiresAt = null`, `count` check), and creates the `Passenger` rows. Up to `MAX_BOOKING_REFERENCE_RETRIES = 3` retries occur only for verified `Booking_bookingReference_key` unique collisions. The response is `201` with booking summary, passengers, and sorted reservation IDs.

## API Routes

All paths below are registered in `src/app.js` and the module route files. Error responses use `{ "error": { "code", "message", "requestId" } }` (`src/middleware/error-handler.js`).

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | None | Static status response: `status: "ok"`, `service: "railbondhu-api"`, `version: "0.1.0"`, `environment: process.env.NODE_ENV`. Does not check database connectivity. |
| `ALL` | `/api/auth/*splat` | Better Auth | Better Auth Node handler (email/password sign-up, sign-in, session, etc.), rate-limited. |
| `GET` | `/api/trains/search` | None | Query `from`, `to`, `date=YYYY-MM-DD`; returns `{ success: true, data: { journeyDate, trains } }`. |
| `POST` | `/api/reservations/holds` | Better Auth session | Body: `scheduleId`, `seatId`, `serviceDate`, `fromStopOrder`, `toStopOrder`; returns `201` with the `HELD` reservation. |
| `DELETE` | `/api/reservations/:reservationId` | Better Auth session | Cancels a `HELD` or `CONFIRMED` reservation owned by the session user; returns `200` with the updated reservation. |
| `POST` | `/api/reservations/expire` | `Authorization: Bearer <CRON_SECRET>` | Expires eligible `HELD` reservations; returns `200` with `{ success: true, data: { lockAcquired, processed, expiredReservationIds } }`. |
| `POST` | `/api/bookings/confirm` | Better Auth session | Body: `reservationIds`, `passengers`; returns `201` with `{ success: true, message, data: { booking, passengers, reservations } }`. |

Unmatched routes return `404 NOT_FOUND`. `x-request-id` is echoed in the response; a client-supplied value matching `/^[a-zA-Z0-9._-]{1,64}$/` is preserved, otherwise a UUID is generated (`src/middleware/request-context.js`).

## Testing

```powershell
pnpm test              # unit/route/controller tests; no database needed
pnpm test:watch        # watch mode
pnpm test:integration  # PostgreSQL integration tests
```

- `pnpm test` runs `tests/*.test.js` with `vitest.config.mjs` and `tests/setup.js`, which sets fake local test environment values (no database connection).
- `pnpm test:integration` runs `tests/integration/**/*.test.js` with `tests/integration/vitest.config.mjs` (`fileParallelism: false`, 30s test/hook timeouts) and `tests/integration/setup.js`. The integration setup **requires** `.env` values where `DATABASE_URL` targets the local `railbondhu` database on `127.0.0.1:5432` and `SHADOW_DATABASE_URL` targets the local `127.0.0.1:5432/railbondhu_shadow` database, with different database names. It rejects URL query parameters (`host`, `hostaddr`, `port`, `database`, `dbname`) that could override the target and redirects `DATABASE_URL` to the shadow database before tests run.
- Apply migrations to `railbondhu_shadow` before running integration tests; `tests/integration/setup.js` does not run migrations itself. Integration tests cover holds, expiration/advisory locking/batching, BSR-2 lock-wait and cancellation deadline behavior, and database/Better Auth storage.

## Vercel Deployment

### Verified repository configuration (`vercel.json`, `api/index.js`)

- `functions["api/index.js"].maxDuration = 60`.
- `rewrites`: `/(.*)` → `/api/index.js`.
- `api/index.js` default-exports `createApp()` from `src/app.js`; there is no static build output.
- `schedules["expire-held-reservations"]`: `*/15 * * * *`, `timezone: UTC`, `path: /api/reservations/expire`, `requestMethod: POST`.

### Recommended Vercel project settings (not defined in repository config)

- **Repository:** the Git remote of `apps/api` (`sagorhowlader1/railbondhu-backend`).
- **Root Directory:** `./` (the Git root is `apps/api`).
- **Framework Preset:** Other.
- **Build Command:** `pnpm db:generate` (the generated client is also checked in under `src/generated/prisma/`).
- **Output Directory:** leave blank/default (serverless function, not static output).
- **Install Command:** default `pnpm install` (lockfile declares `pnpm@12.29.0`; `.npmrc` and `pnpm-workspace.yaml` allow required Prisma/esbuild build scripts).
- **Node.js Version:** 22.x or 24.x (within `engines`).
- **Region:** choose a region close to the production PostgreSQL instance.

### Cron expiration configuration

`vercel.json` schedules `POST /api/reservations/expire` every 15 minutes in UTC (`*/15 * * * *`), compatible with Vercel Hobby's 15-minute minimum interval and 60-second function limit; Hobby may apply a jitter window. Set `CRON_SECRET` (≥ 16 random characters) in the Vercel project environment **before deploying**, because Vercel Schedules sends `Authorization: Bearer <CRON_SECRET>` only when that variable is present at build/deploy time. Rotating `CRON_SECRET` requires redeployment. Unauthorized calls return `401`. The advisory lock and `FOR UPDATE SKIP LOCKED` make overlapping or jittered runs safe, and on-demand lazy expiry protects holds between scheduled runs.

## Important Production Deployment Prerequisites

1. Provision PostgreSQL and set `DATABASE_URL`; ensure the database role can create the `btree_gist` extension (or pre-install it) and that the session `TimeZone` is `UTC`. The UTC session timezone is required so the SQL cancellation-deadline predicate in `src/modules/reservations/service.js` agrees with UTC application calculations.
2. Set `NODE_ENV=production` so Better Auth enables secure cookies, and set `BETTER_AUTH_SECRET` (≥ 32 random characters, no placeholder markers), `BETTER_AUTH_URL` (deployed API origin), `FRONTEND_URL` (production frontend origin), and `CRON_SECRET` (≥ 16 random characters) in the Vercel project environment. Never commit `.env` or real secret values.
3. Run `pnpm db:deploy` against the production `DATABASE_URL` before sending traffic. Do not use `prisma migrate dev` or `migrate reset` in production.
4. Verify `GET /health` returns `200` with `environment: "production"`; note that it does not verify database connectivity, so confirm table/index/constraint presence and DB reachability separately.
5. Verify auth sign-up/sign-in, train search, hold → booking confirmation → cancellation flows, that `POST /api/reservations/expire` returns `401` without a valid bearer token, and that an authorized cron request returns `200` with expiration statistics.
6. `TRUST_PROXY` defaults to `"false"`; auth rate limiting therefore keys off the direct peer IP unless configured for a known reverse proxy.
