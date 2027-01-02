# Deploy FlowBot on Google Cloud

Everything runs in project `flowbot-516312`, region `asia-south1`:

| Piece | Service | Name |
| --- | --- | --- |
| App (marketing, `/app`, REST API, all provider webhooks) | Cloud Run | `flowbot` |
| Container image | Artifact Registry | `asia-south1-docker.pkg.dev/flowbot-516312/flowbot/flowbot` |
| Database | Cloud SQL for PostgreSQL 18 | `flowbot-db` |
| Database connection | Cloud SQL Auth Proxy, as a Cloud Run sidecar | container `cloudsql-proxy` |
| Secrets | Secret Manager | one secret per variable |
| Broadcasts + global leads | Cloud Scheduler | `flowbot-broadcasts`, `flowbot-global-leads` |
| Builds | Cloud Build | `gcloud builds submit` |

Unlike Vercel this is a persistent process, so `server.js` takes its
`app.listen()` path: the broadcast worker and delay blocks run in-process and
are no longer bounded by a 60 s function limit. `min-instances=1` keeps one
instance warm so a webhook never waits on a cold start.

## Transport security (post-quantum)

Both legs negotiate TLS 1.3 with the hybrid post-quantum key exchange
**X25519MLKEM768** (ML-KEM-768 combined with X25519, IANA codepoint `0x11ec`):

- **Browser → Cloud Run.** Nothing to configure. Google's front end has
  negotiated the hybrid exchange by default since October 2026.
- **App → Cloud SQL.** The app container connects to `127.0.0.1:5432` inside its
  own instance and the Cloud SQL Auth Proxy sidecar carries it the rest of the
  way. The proxy (v2.15.2+; we pin v2.28.4) offers X25519MLKEM768 by default via
  Go's `crypto/tls`, and it verifies the instance certificate properly. Verify
  the instance end with:

  ```bash
  echo | openssl s_client -connect <instance-public-ip>:3307 \
      -tls1_3 -groups X25519MLKEM768 2>&1 | grep 'Negotiated TLS1.3 group'
  # Negotiated TLS1.3 group: X25519MLKEM768
  ```

  (`s_client` also reports a verification error — it has no copy of the
  per-instance CA. The proxy does, and checks it.)

  The handshake downgrades to classical X25519 on its own if an endpoint does
  not support the hybrid group, so this never causes a connection failure.

This replaces the old path, which reached Postgres through a pgbouncer VM
published on `0.0.0.0/0:6432` with `rejectUnauthorized: false` — encrypted, but
with no verification of who was on the other end. A post-quantum key exchange
would not have helped there: an unauthenticated peer is a weaker link than the
key exchange.

Because `DATABASE_URL` points at `127.0.0.1`, `store.js` takes its `isLocalDb`
branch and adds no TLS of its own — correct, since the hop is loopback inside a
single Cloud Run instance and the proxy owns the encrypted leg.

## Build and deploy

```bash
gcloud builds submit --config=cloudbuild.yaml --timeout=1800s .
./deploy-gcp.sh
```

`Dockerfile` is a three-stage build: Vite builds the frontend (`VITE_*` values
are inlined at build time, so `VITE_GOOGLE_CLIENT_ID` is passed as a build arg),
a second stage installs backend dependencies, and the runtime stage copies both
into a `node:22-slim` image. That image carries OpenSSL 3.5, which is what makes
ML-KEM available to Node should the app ever need to speak TLS 1.3 itself.

## Secrets

Every credential lives in Secret Manager and is mounted as an environment
variable by `deploy-gcp.sh`; the `flowbot-run` service account holds
`roles/secretmanager.secretAccessor`. To rotate one:

```bash
printf '%s' "<new value>" | gcloud secrets versions add <NAME> --data-file=-
gcloud run services update flowbot --region=asia-south1  # pick up :latest
```

## Scheduled work

Cloud Scheduler replaces both the `vercel.json` crons and the external
cron-jobs.com hits. Each job sends `Authorization: Bearer $CRON_SECRET`, which
the endpoints require.

## Background work and multiple instances

`process.env.VERCEL` is unset here, so every `if (!process.env.VERCEL)` branch in
`server.js` is live: broadcasts drain on a 15 s in-process timer, the global lead
worker runs continuously, and booking reminders, stale-escalation sweeps and the
calling-CRM sweep all tick in-process. The Cloud Scheduler jobs are therefore a
fallback rather than the primary driver — they matter if an instance wedges.

Running those timers on up to `max-instances` instances at once is safe: both
queues claim work atomically. `claimDueBroadcasts` flips rows to `sending` under
`FOR UPDATE SKIP LOCKED` and heartbeats `updated_at` (a run is only reclaimed
after two minutes of silence), and `global_lead_jobs` is claimed the same way
behind a ten-minute lease. Raising `max-instances` does not duplicate sends or
spend Serper/Bright Data credits twice.

## Decommissioning the old stack

In order, once the domain is serving from Cloud Run:

1. Remove the Vercel project's domain, then the project.
2. Delete the `cron-jobs.com` jobs.
3. Delete the `flowbot-pgbouncer` VM and the `allow-pgbouncer` firewall rule —
   nothing reaches Postgres that way any more.
4. Set the instance to refuse plaintext: `gcloud sql instances patch flowbot-db
   --ssl-mode=ENCRYPTED_ONLY` (it currently allows unencrypted connections,
   which pgbouncer may be relying on).
