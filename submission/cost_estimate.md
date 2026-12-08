# Cost estimate

- **Run:** 2026-12-07; the run log `logs/runs.jsonl` holds 24 AI calls (12 per model, over two evaluation runs). The
  figures below come from the final run `run_20261207T044059`, which has 6 calls per model.
- **Default model:** `gpt-6-luna` (OpenAI). The comparison model is `gpt-4.1-mini`.
- **Prices:** standard tier, USD per 1 million tokens, read on 2026-12-07 from
  <https://developers.openai.com/api/docs/pricing>:

| Model | Input | Cached input | Output |
| --- | --- | --- | --- |
| gpt-6-luna | 0.10 | 0.01 | 0.50 |
| gpt-4.1-mini | 0.40 | 0.10 | 1.60 |

## Per question

One question is one press of "Explain the change" for one product: one call carrying the changed items, the amounts
and the reasons.

| Model | Avg tokens in | Avg tokens out | Calculated cost per question | Avg cost in the run log | Avg seconds |
| --- | --- | --- | --- | --- | --- |
| gpt-6-luna | 6,318 | 1,671 | 6,318 × 0.10 / 1M + 1,671 × 0.50 / 1M = **USD 0.00147** | USD 0.001467 | 9.6 |
| gpt-4.1-mini | 6,319 | 500 | 6,319 × 0.40 / 1M + 500 × 1.60 / 1M = **USD 0.00333** | USD 0.003328 | 6.4 |

The calculation agrees with the run log, which prices every call from its own token counts. Discounts for cached
input were not counted.

The input is smaller than the standard edition's (about 6,300 against 8,500 tokens) because flags are sent as kind and item only.

## Per month

The volume assumption:
- 12 products;
- after each round of approvals, procurement re-reads each changed product about 3 times (distributor questions);
- 2 approval rounds a month in the busy season.

That gives 12 × 3 × 2 + about 30 one-off questions ≈ **100 questions in a busy month**.

| Model | Busy month (100 questions) | Year (about 600 questions) |
| --- | --- | --- |
| gpt-6-luna | USD 0.15 | USD 0.88 |
| gpt-4.1-mini | USD 0.33 | USD 2.00 |

Submissions, approvals, the comparison and the rule-based answer need no AI and cost nothing.

Two limits protect the bill:
- the daily cap `NUXT_DAILY_COST_CAP_USD`, default USD 2.00, about 1,300 questions;
- the limit of 10 AI answers per user per hour.

Every call is priced even when no prices are configured: unknown models are priced high on purpose.

## Load

20 users at once were measured in `docs/capacity.md`: every page and API answers with p97.5 under 1 second. The AI
answer is outside that measurement; it takes about 10 seconds and gives up after 30 seconds.
