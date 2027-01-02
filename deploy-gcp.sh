#!/usr/bin/env bash
# Deploy FlowBot to Cloud Run (asia-south1, next to the Cloud SQL instance).
#
# Why a sidecar instead of the pgbouncer VM:
#   The app container talks to 127.0.0.1:5432 inside its own instance; the
#   Cloud SQL Auth Proxy sidecar carries that the rest of the way. The proxy
#   (>= v2.15.2) negotiates TLS 1.3 with the hybrid post-quantum key exchange
#   X25519MLKEM768 by default and verifies the instance certificate properly,
#   where the old path used rejectUnauthorized:false over a pgbouncer exposed
#   on 0.0.0.0/0. Browser -> Cloud Run needs nothing: Google's front end has
#   negotiated the same hybrid exchange by default since October 2026.
set -euo pipefail

PROJECT=flowbot-516312
REGION=asia-south1
SERVICE=flowbot
INSTANCE="$PROJECT:$REGION:flowbot-db"
IMAGE="asia-south1-docker.pkg.dev/$PROJECT/flowbot/flowbot:v1"
PROXY_IMAGE="gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.28.4"
SA="flowbot-run@$PROJECT.iam.gserviceaccount.com"

# Secrets live in Secret Manager; the service account has secretAccessor.
# Only the ones that actually exist are mounted, so a partially populated
# project still deploys and the list grows as secrets are added. Each name is
# both the secret and the environment variable the app reads.
WANTED=(
  DATABASE_URL CRON_SECRET PUBLIC_BASE_URL APP_URL FLOWBOT_ADMIN_EMAILS
  VITE_GOOGLE_CLIENT_ID
  PAYMENT_ENC_KEY EMAIL_OAUTH_ENC_KEY SHOPIFY_TOKEN_ENCRYPTION_KEY
  GOOGLE_SHEETS_TOKEN_ENCRYPTION_KEY GOOGLE_SHEETS_CLIENT_ID
  GOOGLE_SHEETS_CLIENT_SECRET GOOGLE_SHEETS_REDIRECT_URI
  META_APP_ID META_APP_SECRET META_ES_CONFIG_ID META_WEBHOOK_VERIFY_TOKEN
  GROQ_API_KEY SARVAM_API_KEY SERPER_API_KEY
  BRIGHTDATA_API_KEY BRIGHTDATA_UNLOCKER_ZONE
  CLOUDINARY_CLOUD_NAME CLOUDINARY_API_KEY CLOUDINARY_API_SECRET
  RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET
  # Email Tracking (Gmail) is parked: with GOOGLE_CLIENT_ID and
  # GOOGLE_CLIENT_SECRET set, email-google.js reports configured:true to the
  # UI, and the connect flow then dies on redirect_uri_mismatch. Left unset
  # so the panel says plainly that it is not configured.
  GOOGLE_REDIRECT_URI
  SHOPIFY_API_KEY SHOPIFY_API_SECRET SHOPIFY_REDIRECT_URI
  UPSTASH_REDIS_REST_URL UPSTASH_REDIS_REST_TOKEN
  SIDEKICK_WORKER_URL SIDECAR_SERVICE_SECRET
  COMPANIES_HOUSE_API_KEY
)
EXISTING=$(gcloud secrets list --project="$PROJECT" --format="value(name)")
SECRETS=""
MISSING=""
for name in "${WANTED[@]}"; do
  if grep -qx "$name" <<<"$EXISTING"; then
    SECRETS="${SECRETS:+$SECRETS,}$name=$name:latest"
  else
    MISSING="${MISSING:+$MISSING }$name"
  fi
done
[ -n "$MISSING" ] && echo "note: not yet in Secret Manager, skipping: $MISSING" >&2

gcloud run deploy "$SERVICE" \
  --project="$PROJECT" --region="$REGION" \
  --service-account="$SA" \
  --allow-unauthenticated \
  --min-instances=1 \
  --max-instances=5 \
  --concurrency=80 \
  --timeout=900 \
  --container=app --image="$IMAGE" \
    --port=8080 --cpu=0.75 --memory=1Gi \
    --set-env-vars="GRAPH_API_BASE=https://graph.facebook.com/v21.0,GREEN_API_BASE=https://api.green-api.com,WHAPI_API_BASE=https://gate.whapi.cloud,BRIGHTDATA_MODE=on_demand,BRIGHTDATA_MAX_CONCURRENT=3,BRIGHTDATA_TIMEOUT_MS=30000,LEAD_PAGE_CACHE_ENTRIES=100" \
    --set-secrets="$SECRETS" \
  --container=cloudsql-proxy --image="$PROXY_IMAGE" \
    --cpu=0.25 --memory=256Mi \
    --args="--structured-logs,--port=5432,$INSTANCE"

gcloud run services describe "$SERVICE" --region="$REGION" --format="value(status.url)"
