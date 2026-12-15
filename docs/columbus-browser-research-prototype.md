# Columbus Leads browser research prototype

This prototype moves result-page reading and extraction into the signed-in user's browser.

## Required environment

Configure these backend environment variables (never expose them to the frontend):

- `SERPER_API_KEY` — runs Google-result discovery through Serper.
- `UPSTASH_REDIS_REST_URL` — Upstash Redis REST endpoint.
- `UPSTASH_REDIS_REST_TOKEN` — Upstash Redis REST token.

The browser receives only a campaign task and the search results. It does not receive provider credentials.

## Runtime flow

1. Campaign planning produces the existing country/SOP search tasks.
2. The browser queue is created in Upstash Redis.
3. The page starts one Web Worker on lower-core devices and up to two on desktop-class devices. Each worker claims a task with a 45-second lease.
4. The backend performs the Google search through Serper and returns the organic result records.
5. The browser worker reads up to ten result pages. It first tries browser `fetch()`; if the browser blocks the response because of CORS, it uses the temporary same-origin proxy endpoint.
6. The worker sends page text, public contact evidence and the original search results to the backend.
7. Existing lead validation and quota-aware persistence are reused. Task progress is checkpointed after each completed task.
8. If the tab disappears, the lease expires and another browser worker can reclaim the task.

## Testing

- Prepare a small campaign (5–10 target leads) with one or two countries.
- Start it from the campaign page and keep the tab open.
- Check the browser DevTools Network panel for `browser/claim`, `browser/search`, page reads / `browser/proxy`, and `browser/complete`.
- Open the same campaign in another tab on the same account to test parallel task claims.
- Close one tab during a task; after its lease expires, confirm another worker can reclaim it.
- Pause, resume and cancel a running browser campaign.
- Compare task counts, qualified leads, browser direct-read success and proxy fallback counts.

## Prototype boundaries

- Google Search result discovery still uses the existing Serper API; the browser reads the result pages returned by that search.
- The browser worker is tied to an open Columbus Leads page. Background-tab throttling and mobile browser suspension can slow or pause it.
- The proxy is temporary prototype infrastructure, not a production hardened proxy. Security hardening is intentionally a separate follow-up. The reader extracts text from returned HTML; pages that require client-side JavaScript rendering may provide incomplete evidence.
- Browser tasks are at-least-once: a lease expiry can cause a task to be retried. Existing lead deduplication remains the final duplicate guard.
