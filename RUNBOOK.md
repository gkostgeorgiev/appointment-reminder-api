# Production Deployment & Operations Runbook

Supported target: **Render** (API) + **MongoDB Atlas** (database) + **Twilio** (SMS) + **Resend** (email).

See [SECRETS.md](SECRETS.md) for how production credentials are stored, rotated, and scanned for.

---

# Infrastructure

* API → Render Web Service
* Database → MongoDB Atlas, **replica set** (any tier, including the free M0 — even the shared/free tier is provisioned as a replica set). A replica set is required because `createAppointment`/`updateAppointment` run inside a multi-document transaction (see `AppointmentLock` in `src/controllers/appointment.controller.ts`); transactions aren't supported on a standalone `mongod`.
* SMS → Twilio
* Email → Resend

Render terminates TLS in front of the app and proxies requests, which is why `src/app.ts` sets `app.set("trust proxy", 1)` — this is Render-specific and would need revisiting under a different host.

Environments: local development (`yarn dev`) and CI (GitHub Actions, ephemeral in-memory MongoDB via `mongodb-memory-server`) cover pre-merge testing; production is the single Render service + Atlas cluster described below. No separate staging/UAT environment — solo-dev project, no other testers, so a persistent pre-prod environment would be maintenance overhead (secrets, env vars, another cluster) without a corresponding benefit.

---

# Build & start

Render service settings:

* **Build command**: `yarn install --frozen-lockfile && yarn build`
* **Start command**: `yarn start` (runs `node dist/server.js`)

`PORT` is supplied by Render at runtime — the app already reads it from `env.PORT` (`src/config/env.ts`), no code change needed.

The offline password blocklist is bundled with the compiled application. Its
source, license, snapshot and update procedure are in `src/data/NOTICE.md`.
It is a finite historical list; it does not detect every compromised password.

---

# Environment & secrets

Required env vars are listed in `.env.example` and documented in `CLAUDE.md`. In production these are set directly in Render's per-service **Environment** tab, never through a committed file — see [SECRETS.md](SECRETS.md) for the full policy and per-secret rotation steps.

---

# Health & readiness

`GET /health` (`src/app.ts:58`) reports live DB connectivity:

```json
{ "status": "ok", "db": "connected" }
```

returning `503` with `"status": "error"` if Mongoose isn't connected. Configure this as Render's health check path — a `503` here should be treated as not-ready, not just degraded, since every request handler depends on Mongo.

Also point an external uptime monitor (e.g. UptimeRobot, Better Uptime) at `/health` in production — Render's own health check only affects routing/restarts, it doesn't page anyone.

---

# MongoDB backup & restore

* **Paid Atlas tiers (M10+)**: enable Atlas's continuous backups (point-in-time restore). Restoring is a few clicks in the Atlas UI — restore to a new cluster first, verify, then cut over.
* **Free M0 tier**: Atlas does **not** provide automated backups on M0. Until the project is upgraded off M0 (not currently planned — see `.local/production-go-live-notes.md`), backups are automated outside Atlas instead: `.github/workflows/backup.yml` runs daily (`0 3 * * *` UTC) plus on-demand via `workflow_dispatch`, and:

  1. Installs `mongodb-database-tools` on the runner.
  2. Runs `mongodump --uri="$MONGO_BACKUP_URI" --archive="backup-<date>.gz" --gzip` against a dedicated **read-only** Atlas DB user (`backup-readonly`, scoped to just this database) — deliberately not the app's own read-write `MONGO_URI`, so a leaked backup credential can't write or delete production data.
  3. Uploads the archive to a private Backblaze B2 bucket via `aws-cli` (B2's API is S3-compatible) — see `SECRETS.md` for the credentials involved.

  Retention is a 30-day bucket lifecycle rule on the B2 side (auto-deletes anything older), not script logic — the bucket should always hold roughly the last 30 daily dumps, no manual pruning needed.

  A failed scheduled run triggers GitHub's own automatic email to the repo owner — no additional alerting is wired up for this (it's a CI-only script, not app runtime, so it doesn't go through Sentry). Note GitHub auto-disables scheduled workflows after 60 days of zero repository activity; worth a glance at the Actions tab if this repo goes quiet for a while.

  To restore, download the archive from the B2 bucket (`aws s3 cp "s3://$B2_BUCKET/backup-<date>.gz" . --endpoint-url "$B2_ENDPOINT"`, using the same endpoint/credentials as the workflow) and run:

  ```
  mongorestore --uri="$MONGO_URI" --archive=backup-<date>.gz --gzip
  ```

  **Without `--drop`, `mongorestore` will not overwrite a document whose `_id` already exists in the target collection** — it silently reports it as a failure (`E11000 duplicate key error`) and moves on, rather than erroring out or halting. The command still exits cleanly and looks like it succeeded unless you actually read the final `X document(s) restored successfully, Y document(s) failed to restore` line. This matters for a real incident: restoring into a database that's only partially damaged (not empty) will silently skip every document that survived, giving false confidence that a full restore happened. Add `--drop` (drops each collection before restoring into it) if the intent is a full replace rather than a fill-in, and always check that final restored/failed count rather than just the exit code — confirmed by an actual test restore against prod data on 2026-09-21, which silently skipped every document for exactly this reason.

  Given this DB holds patient-adjacent PII (customer name/phone/email — see `sentry.ts`'s scrubbing), don't skip this just because M0 makes it manual to set up.

---

# Index rollout

Mongoose's default `autoIndex: true` (unchanged in `src/config/db.ts`) builds missing schema-declared indexes, but does not replace existing indexes with different options.

## Customer tombstone deployment

Before deploying customer tombstones, schedule a maintenance window and stop **all** old API instances and workers; do not allow old and new application versions to run together. With an index-management-capable `MONGO_URI` supplied through the deployment environment, run `node scripts/migrate-customer-phone-index.mjs` once against the correct database, then deploy the new version and resume traffic. The script first creates the new unique partial index, then explicitly drops any old non-partial unique index on the same keys; it is safe to rerun. If either step fails, keep traffic stopped, investigate and rerun before deploying. It does not read an env file.

Verify `professional_phone_active` is unique and has `partialFilterExpression: { phone: { $type: "string" } }`, and that no legacy non-partial unique `{ professional: 1, phone: 1 }` index remains. Existing hard-deleted customers are **not** reconstructed: their appointments still populate `customer: null`, and their notes are not erased by this rollout. Review and handle historical records separately. Do not roll back to the old application after tombstones exist: it cannot safely handle them and may recreate the old index.

Current indexes:

* `Customer`: unique compound `{ professional, phone }`, partial on string `phone` (`professional_phone_active`)
* `Appointment`: `{ professional, start, reminderSent }` (calendar queries), `{ reminderSent, start }` (reminder worker poll), `{ status, start }` (auto-completion job poll)

If the `Customer`/`Appointment` collections ever grow large enough that a startup index build becomes disruptive (blocking connect, or building a large index under load), switch to `autoIndex: false` in `mongoose.connect()` and run `Model.syncIndexes()` explicitly as a one-off deploy step, so index builds happen on your schedule rather than on every restart.

## Erasure and retention limitations

Deletion removes customer name, phone and email and appointment notes from the live database transactionally. Appointment `service` is unrestricted user-entered text and can contain identifying or health information; it is retained. The API does not store Twilio's returned SMS delivery record, but sends Twilio the recipient phone and message body. Custom reminder templates are free text and may themselves contain personal information. Provider records and logs are outside this deletion transaction; confirm Twilio's configured retention and deletion options directly.

The request logger records the original URL, including name and phone search query parameters; development Morgan logs URLs too. Error messages and stacks are scrubbed for phone/email patterns, not names or arbitrary text, and Sentry scrubbing does not guarantee all event fields are clean. Render, Sentry and other provider log retention settings and historical contents must be checked with those providers; no retention duration is established by this repository.

Backblaze's documented lifecycle is 30 days, subject to verifying its actual configuration; Atlas backups and other copies may follow different settings. Existing backups can contain deleted data and a restore can resurrect it. Confirm the live backup inventories, retention and deletion/restore procedures, and reconcile erasures after restoration before resuming service.

**Legal review required:** a qualified person familiar with the applicable jurisdiction and health-practice recordkeeping must determine whether deleting names or notes conflicts with retention obligations and how erasure requests, provider records and backups should be handled. The code and this runbook are not legal confirmation.

---

# Alerting

* `errorHandler.ts` reports to Sentry only for `statusCode >= 500` — expected 4xxs are noise-free by design (see CLAUDE.md's "Error reporting" section for the full policy, including the deliberate email-delivery exceptions).
* `reminderJob.ts` reports both a failed tick (`Appointment.find` failure) and a failed per-appointment send to Sentry.
* `appointmentCompletionJob.ts` reports a failed tick (`Appointment.updateMany` failure) to Sentry.
* A reminder that exhausts `MAX_REMINDER_ATTEMPTS` (4) fires a **distinct** `Sentry.captureMessage("Reminder permanently failed...")` — treat this as a real, actionable alert (a patient will not get their reminder), not just noise alongside transient failures still retrying.
* `server.ts`'s `uncaughtException`/`unhandledRejection` handlers report to Sentry, flush (bounded 2s), then shut down — a spike of these means the process is crash-looping.
* Point an uptime monitor at `/health` (see above) for infra-level (not app-level) alerting.

If `SENTRY_DSN` isn't set, none of this fires — `initSentry()` no-ops silently. Set it in every environment that matters for alerting.

---

# Rollback

No data migrations exist today — only Mongoose index changes (see above), which are additive and safe to roll forward/back. Rollback is therefore just a code rollback:

* Render: redeploy the previous successful build from the service's deploy history.
* Or: `git revert` the bad commit(s) on `main` and push — CI (`yarn build && yarn test`) gates the revert the same as any other change.

If a change ever does need a real data migration, that migration needs its own rollback plan at the time — this section doesn't cover that case.

---

# Single-reminder-worker requirement

`RUN_REMINDER_WORKER=true` must be set on **exactly one** Render instance. The reminder job (`src/jobs/reminderJob.ts`) is a polling `node-cron` job started in-process by `server.ts`, not a separately-deployed worker — running it on more than one instance means more than one process polling and calling Twilio for the same window.

This is a cost/waste concern, not a correctness one: `reminderJob.ts` claims each appointment atomically before sending (`reminderClaimedUntil`, a short TTL lease — see the comment at the top of the claim logic), so a second worker racing on the same appointment finds nothing left to claim and skips it rather than double-sending. If this invariant is ever accidentally violated (e.g. Render autoscaling spins up a second instance with the same env), reminders stay correct but Twilio gets polled and (occasionally) called twice for no benefit.

Keep autoscaling disabled on the reminder-worker-enabled service, or run the reminder worker as a separate, single-instance Render service (with `RUN_REMINDER_WORKER=true` only there) if the web tier is ever scaled horizontally.

This requirement does **not** apply to the appointment auto-completion job (`src/jobs/appointmentCompletionJob.ts`) — it runs unconditionally on every instance, with no env var gating it and no lease to coordinate. It's a single idempotent conditional `updateMany` with no external side effect, so any number of instances running it concurrently is harmless.
