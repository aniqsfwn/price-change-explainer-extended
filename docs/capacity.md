# Capacity measurement (PR-15)

Measured 2026-12-07T04:32 UTC with `node scripts/capacity.ts` (autocannon, 20 concurrent connections, 10 s per endpoint)
against the production build (`node .output/server/index.mjs`) in demo mode on the developer laptop (Windows 11, Node v26.14.0).
All 20 connections come from one address, so the per-IP API limit was raised for this run (`NUXT_API_RATE_PER_MINUTE=1000000`);
with the default of 300 per minute per address the same run is answered with 429 "Too many requests", as intended.
Latencies in milliseconds. autocannon reports p97.5 rather than p95; p97.5 is the stricter of the two, so a p97.5 under 1,000 ms
meets "p95 under 1 second".

| Endpoint | Requests | p50 | p90 | p97.5 | p99 | max | all 2xx |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Sign-in page (HTML) | 2120 | 90 | 130 | 155 | 169 | 180 | yes |
| Supplier history | 6472 | 28 | 39 | 49 | 57 | 119 | yes |
| Item manager queue | 3514 | 54 | 71 | 87 | 101 | 146 | yes |
| Procurement comparison | 441 | 418 | 617 | 687 | 722 | 866 | yes |
| Procurement page (HTML) | 1634 | 104 | 139 | 162 | 1054 | 1055 | yes |

The AI answer is not part of this table: it is limited to 10 per user per hour, shows a progress counter, and gives up after 30 s
(then the rule-based answer is shown). With gpt-6-luna it took 9 to 21 s in the evaluation runs.
