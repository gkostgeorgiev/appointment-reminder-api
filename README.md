# Appointment Reminder API

![Node.js](https://img.shields.io/badge/node.js-20.x-green)
![TypeScript](https://img.shields.io/badge/typescript-7.x-blue)
![Express](https://img.shields.io/badge/express-5.x-lightgrey)
![MongoDB](https://img.shields.io/badge/mongodb-atlas-green)
![OpenAPI](https://img.shields.io/badge/openapi-swagger-green)
![License](https://img.shields.io/badge/license-MIT-blue)
![API Docs](https://img.shields.io/badge/API-Documentation-green)

A backend API for managing appointments and automatically sending SMS reminders to patients before their scheduled visits.

The system is designed as a **multi-tenant SaaS backend**, allowing professionals to manage their customers and appointments while the platform automatically handles reminder notifications.

---

# Features

* Professional authentication (JWT)
* Multi-tenant architecture
* Customer management
* Appointment scheduling
* Appointment conflict detection
* Automatic SMS reminders
* Cron-based reminder worker
* Automatic completion of past appointments
* Input validation with Zod
* Centralized error handling
* Production security middleware

---

# Tech Stack

Backend

* Node.js
* Express
* TypeScript

Database

* MongoDB
* Mongoose

Validation

* Zod

Authentication

* JWT

Background Jobs

* node-cron

SMS

* Twilio

Security

* helmet
* express-rate-limit
* hpp
* cors

---

# Architecture Overview

The API follows a **multi-tenant architecture**.

Each professional can only access their own data.

Professional → Customers → Appointments

All queries are scoped using the authenticated user:

req.user.userId

This ensures complete isolation between different professionals using the system.

---

# API Base URL

Production: `https://api.napomnyane.eu`

All API routes are versioned and live under `/api/v1`, e.g.
`https://api.napomnyane.eu/api/v1/appointments`. Interactive docs are at
`/docs`, and the OpenAPI spec at `/docs-json`.

---

# Building a client

If you're building a frontend (or any other consumer) against this API, start
with **[`docs/frontend/`](docs/frontend/)** rather than the OpenAPI spec alone.
The spec describes paths and payloads correctly, but it can't express the
cookie/CSRF handshake, the response envelope and its exceptions, the strict
request bodies, or the UTC date semantics — all of which will bite you.

That bundle is **served by this API** so consumers read the current contract
rather than a copy that drifts:

```
GET /guide                    index of the bundle (JSON)
GET /guide/API_GUIDE.md       the contract document
GET /guide/api-types.ts       TypeScript types for every request/response
GET /guide/api-client.ts      zero-dependency reference client
```

Live at <https://api.napomnyane.eu/guide>. Public and unauthenticated, like
`/docs`.

---

# Health Check

GET /health

Used for uptime monitoring and deployment verification.

---

# Authentication

Base route:

/api/v1/professionals

## Register Professional

POST /api/v1/professionals/register

Creates a new professional account and emails a verification link (valid 24 hours) via Resend. No session is created at this point — the response contains no token, and no cookies are set. The account must be verified before login will succeed.

Outside production (`NODE_ENV !== "production"`), the response also includes `verificationToken` — the raw token, directly usable with `/verify-email` — so you can test with made-up addresses (e.g. `test1@example.com`) without needing a real, deliverable inbox. `/resend-verification` does the same. This is never present in production. Since the token now grants account access, never expose a non-production environment to untrusted users or use real accounts there.

Request body

```json
{
  "name": "Dr. Ivan Petrov",
  "email": "ivan@example.com",
  "password": "password123"
}
```

---

## Verify Email

POST /api/v1/professionals/verify-email

Consumes the single-use token, marks the account verified, sets the same three authentication cookies as login, and returns `data.userId`. Browser requests must include credentials and compare `data.userId` with `/professionals/me` before treating the browser as signed in. The verification link grants account access and must be kept private.

Request body

```json
{
  "token": "raw-token-from-email"
}
```

---

## Resend Verification Email

POST /api/v1/professionals/resend-verification

Rate-limited (5/hour per client). Always returns the same generic message, whether or not the account exists or is already verified, so it can't be used to enumerate accounts. Sends a new verification link only if the account exists and isn't verified yet.

Request body

```json
{
  "email": "ivan@example.com"
}
```

---

## Login

POST /api/v1/professionals/login

Issues no token in the response body. Sets an httpOnly `token` cookie (1h), a companion readable `csrfToken` cookie, and an httpOnly `refreshToken` cookie (30 days, scoped to the `/api/v1/professionals` path). Fails with `403` if the account's email hasn't been verified yet.

Request body

```json
{
  "email": "ivan@example.com",
  "password": "password123"
}
```

Authenticate via the cookie (`fetch(url, { credentials: "include" })`) — it is the only supported auth method.

Every mutating request (`POST`/`PUT`/`PATCH`/`DELETE`) must also send an `X-CSRF-Token` header equal to the `csrfToken` cookie's value (read it with client-side JS — it is not httpOnly). This is a CSRF mitigation required by the cookie being `SameSite=None`.

---

## Refresh

POST /api/v1/professionals/refresh

Exchanges the `refreshToken` cookie for a new `token`/`csrfToken`/`refreshToken` cookie triple, so a client doesn't need to prompt for a password again just because the 1h access token expired. Rotates the refresh token on every call — a refresh cookie can only be used once. No request body, no CSRF header required. Fails with `401` if the refresh cookie is missing, invalid, or expired (including after `/logout` or a password reset/change, both of which invalidate it).

---

## Get Current Professional

GET /api/v1/professionals/me

Returns information about the authenticated professional.

Authentication required (cookie).

---

## Logout

POST /api/v1/professionals/logout

Clears the `token`, `csrfToken`, and `refreshToken` cookies, and invalidates the stored refresh token server-side. Authentication required.

---

## Forgot Password

POST /api/v1/professionals/forgot-password

Request body

```json
{
  "email": "ivan@example.com"
}
```

Always responds with the same generic message, whether or not an account exists for that email:

```json
{
  "message": "If an account with that email exists, a password reset link has been sent."
}
```

If the account exists, an email is sent (via Resend) containing a reset link (`${FRONTEND_URL}/reset-password?token=...`). The token is single-use and expires after 1 hour. This endpoint is rate-limited to 5 requests/hour per client.

---

## Reset Password

POST /api/v1/professionals/reset-password

Request body

```json
{
  "token": "the-token-from-the-email",
  "password": "newPassword123"
}
```

On success, previous access and refresh tokens are invalidated. For a verified account, the response sets the same authentication cookies as login and includes `data.requiresEmailVerification: false` and `data.userId`. Browser requests must include credentials and compare that ID with `/professionals/me` before treating the browser as signed in. For an unverified account, no cookies or `userId` are returned and `data.requiresEmailVerification` is `true`: the user must verify their email before signing in.

---

# Customers

Base route:

/api/v1/customers

All customer records belong to the authenticated professional.

Customer fields:

* firstName
* lastName
* phone
* email (optional)

---

## Create Customer

POST /api/v1/customers

Request body

```json
{
  "firstName": "Maria",
  "lastName": "Ivanova",
  "phone": "+359888123456",
  "email": "maria@example.com"
}
```

---

## Get Customers

GET /api/v1/customers

Returns customers belonging to the authenticated professional, paginated.

### Query Parameters

```
?phone=888
?name=John
?page=1
?limit=50
```

`limit` defaults to 50, max 200. Response shape:

```json
{
  "ok": true,
  "status": 200,
  "data": {
    "items": [ /* customers */ ],
    "pagination": { "page": 1, "limit": 50, "total": 132, "totalPages": 3 }
  }
}
```

---

## Get Customer

GET /api/v1/customers/:id

Returns a specific customer.

---

## Update Customer

PATCH /api/v1/customers/:id

Updates customer information.

---

## Delete Customer

DELETE /api/v1/customers/:id

Removes a customer.

---

# Appointments

Base route:

/api/v1/appointments

Appointments represent scheduled meetings between a professional and a customer.

Fields:

* professional
* customer
* start
* duration
* service
* notes
* status
* reminderSent

Possible status values:

scheduled
completed
cancelled
no-show

`scheduled` appointments are completed automatically once their end time (`start + duration`) has passed — see "Appointment Auto-completion" below. The professional can also set `status` explicitly at any time via `PATCH`, including on a past appointment (e.g. to record `no-show` or `cancelled` instead).

---

## Create Appointment

POST /api/v1/appointments

Request body

```json
{
  "customer": "customerId",
  "start": "2026-03-20T15:00:00Z",
  "duration": 30,
  "service": "check-up"
}
```

---

## Get Appointments

GET /api/v1/appointments

Returns appointments belonging to the authenticated professional, paginated.

Supports flexible date filtering.

### Query Parameters

Filter by day

```
?start=2026-03-20
```

Filter by date range

```
?from=2026-03-20&to=2026-03-25
```

Predefined ranges

```
?range=today
?range=week
?range=month
```

Filter by customer (returns that customer's full history if used alone, with no date filter)

```
?customer=customerId
```

Pagination

```
?page=1
?limit=100
```

`limit` defaults to 100, max 500.

If none of `start`/`range`/`from`/`to`/`customer` are given, the query defaults to a rolling window of 7 days back through 30 days forward from now, instead of every appointment ever created — this bounds the response for accounts with a lot of history while still showing the near-term schedule by default.

Appointments are returned sorted by start time. Response shape:

```json
{
  "ok": true,
  "status": 200,
  "data": {
    "items": [ /* appointments */ ],
    "pagination": { "page": 1, "limit": 100, "total": 42, "totalPages": 1 }
  }
}
```

---

## Get Appointment

GET /api/v1/appointments/:id

Returns a specific appointment, with the customer populated (firstName, lastName, phone, email).

---

## Update Appointment

PATCH /api/v1/appointments/:id

---

## Delete Appointment

DELETE /api/v1/appointments/:id

---

# Reminder System

The system automatically sends SMS reminders approximately **24 hours before an appointment**.

Process:

cron worker
↓
find appointments starting in ~24h
↓
populate customer
↓
send SMS via Twilio
↓
mark reminderSent = true

Cron schedule:

```
*/5 * * * *
```

The worker checks every 5 minutes.

---

# Appointment Auto-completion

A `scheduled` appointment is marked `completed` automatically once its end time (`start + duration`) has passed. This runs as its own cron job, independent of the reminder worker:

```
*/5 * * * *
```

Unlike the reminder job, this one runs on **every** instance — it's a single idempotent conditional database update with no external side effect (no SMS, no email), so there's no need for a single-worker lock. Only appointments still `scheduled` at the moment the job writes are touched, so a professional's own status change (`cancelled`, `no-show`, or manually confirming `completed`) via `PATCH /api/v1/appointments/:id` is never overwritten.

---

# Reminder Worker Safety

To prevent duplicate reminders when scaling the API, the worker runs only when enabled:

```
RUN_REMINDER_WORKER=true
```

---

# Examples Reminder Message

Reminder: Appointment tomorrow at 17:50.

Напомняне: Имате час утре в 17:50 ч.

Notes:

* Bulgarian messages use Unicode SMS encoding
* Maximum 70 characters per SMS segment

---

# Database Indexes

Appointments include optimized indexes:

```
{ professional: 1, start: 1, reminderSent: 1 }
{ reminderSent: 1, start: 1 }
```

These support:

* calendar queries
* reminder worker queries

---

## Architecture

The system follows a service-oriented backend architecture designed for SaaS scalability.

```
Client Application
        │
        ▼
   Express API
        │
        │ JWT Authentication
        │ Request Validation (Zod)
        ▼
     MongoDB Atlas
        │
        ▼
 Appointment Storage
        │
        ▼
 Reminder Worker (node-cron)
        │
        ▼
   SMS Service (Twilio)
        │
        ▼
     Patient Phone
```

### Components

**Express API**

Handles authentication, business logic, and data validation.

**MongoDB**

Stores professionals, customers, and appointment data.

**Reminder Worker**

Runs every 5 minutes and checks for appointments occurring in the next 24 hours.

**SMS Service**

Sends reminder messages to customers using Twilio.


# Security

The API includes several protection layers.

Request validation

* Zod schemas

Security middleware

* helmet
* express-rate-limit
* hpp
* cors

Payload protection

```
app.use(express.json({ limit: "10kb" }));
```

---

# Environment Variables

Example `.env`

```
PORT=5000
MONGO_URI=mongo_connection_string
JWT_SECRET=secret
CORS_ORIGIN=https://your-frontend.example.com

TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_PHONE_NUMBER=...

RUN_REMINDER_WORKER=true

RESEND_API_KEY=...
EMAIL_FROM=noreply@your-domain.example.com
FRONTEND_URL=https://your-frontend.example.com

SENTRY_DSN=https://...@...ingest.sentry.io/...
```

`CORS_ORIGIN` is a comma-separated list of allowed origins (e.g. `https://app.example.com,https://staging.example.com`). It's required because cookie-based auth needs `credentials: true` on CORS, which the spec forbids combining with a wildcard `*` origin.

`SENTRY_DSN` is optional — when unset, error reporting is disabled and nothing else changes. When set, unexpected 5xx errors, failed reminder-job ticks, and uncaught exceptions/unhandled rejections are reported to Sentry (see `src/config/sentry.ts`); 4xx validation/not-found errors are never reported. Error messages are scrubbed for phone-number- and email-shaped substrings before being sent.

---

# Running Locally

For live frontend testing against the development database, follow the
[frontend local development guide](docs/frontend/API_GUIDE.md#local-frontend-development-with-the-development-database).
It covers the restricted Atlas user, disabled reminder worker, real email
side effects, HTTPS, and checks to avoid accidentally using production.

Install dependencies

```
yarn install
```

Cookie-based auth uses `SameSite=None` cookies, which only get set/sent over HTTPS — and it's the only auth method, so local HTTPS isn't optional for exercising it. Generate a trusted local certificate with [mkcert](https://github.com/FiloSottile/mkcert) and save it as `certs/dev-cert.pem` / `certs/dev-key.pem` (gitignored) — `yarn dev` will pick it up automatically and serve over HTTPS. Without it, dev falls back to plain HTTP and login/refresh/logout cookies won't be set or sent at all.

Start development server

```
yarn dev
```

---

# Production Deployment

Supported target: Render (API) + MongoDB Atlas (database) + Twilio (SMS) + Resend (email).

See [RUNBOOK.md](RUNBOOK.md) for the full deployment/operations runbook (build & start commands, health checks, backup/restore, index rollout, alerting, rollback, and the single-reminder-worker requirement) and [SECRETS.md](SECRETS.md) for secret storage, rotation, and scanning.

Recommended environments:

* development
* staging
* production

---

# Project Status

MVP feature set implemented and the backend is **deployed and confirmed live in production** (Render + Atlas + Twilio + Resend + custom domain, backed up daily). There's no frontend yet, so there's no way for a real user to actually use the product — see "Next step" below. See the repo's issue tracker for any open items; the summary below will drift out of date as issues close.

Implemented:

* Authentication
* Password reset (forgot/reset password)
* Customers CRUD
* Appointments CRUD
* Conflict detection
* SMS reminders
* Cron worker
* Security middleware
* Health endpoint
* Automated daily database backups (GitHub Actions + Backblaze B2, 30-day retention — see `RUNBOOK.md`)

As of 2026-09-18, the concurrency/correctness issues found in review are fixed: atomic refresh-token rotation and single-use password-reset/email-verification tokens, transaction-guarded booking to prevent double-booked slots, an enforced customer-deletion policy, reliable (Sentry-reported) email delivery failures, and an atomic per-appointment claim to prevent duplicate reminder SMS sends. Structured PII-safe logging, bounded timeouts on every network call, a code-level leader-election guard for the reminder worker, and rate-limiting on the refresh endpoint have also since shipped.

As of 2026-09-20/21, the backend side of going live is done: a verified sending domain in Resend (`napomnyane.eu`, `EMAIL_FROM` cut over), a paid Twilio account with a production number, Render's Starter (always-on) tier, the `api.napomnyane.eu` custom domain, and automated backups (above) are all live and confirmed working against production, not just configured.

Parked, no near-term driver (see the issue tracker for details — dependency major-version bumps with no security driver, and a possible future move to a queue-based reminder architecture if usage grows past what polling comfortably handles).

Next step:

Frontend dashboard — the backend is deployed and production-configured, but there's no way for a real user to use the product until this exists.
