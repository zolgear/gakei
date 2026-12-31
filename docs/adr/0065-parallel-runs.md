# ADR-0065: Execute OpenAI Runs in parallel within the rate limits

**Status:** Proposed
**Date:** 2026-12-31

## Context

- The runner has one execution lane per provider and executes one Run at a time in each lane (ADR-0013 section 5). An OpenAI generation takes from a few seconds to several minutes, so with several users everyone waits for the generations ahead of theirs. A single user who repeats a generation (ADR-0042) also gets one at a time.
- Rate limits are not managed (ADR-0008). 429s are left to the retries of the OpenAI SDK. That works for serial execution, but parallel Runs would each retry on their own, and because failed requests also count against the limit, the congestion would last longer.
- OpenAI limits its image models by images per minute (IPM) and tokens per minute (TPM) (official model pages, checked on 2026-12-31). GPT Image 2.5 has the limits below. GPT Image 2.6 has no table; its page refers to the organization's Limits page.

  | Tier | IPM | TPM |
  |---|---|---|
  | Build | 20 | 250,000 |
  | Launch | 150 | 3,000,000 |
  | Grow | 250 | 8,000,000 |

- Responses of the image API had no `x-ratelimit-*` headers (checked on 2026-12-31 with Generate on GPT Image 2.6 Flare), so the limits cannot be read automatically.
- With OpenAI-compatible proxies (such as LiteLLM) and Azure OpenAI (ADR-0017), the requests per minute (RPM) can differ per deployment or API key.

## Decision

### 1. Scope

- Only the OpenAI lane executes in parallel (`ImageProvider.supports_parallel_runs`). ComfyUI and SD WebUI compete for the local GPU, so they stay serial.
- The queue is still the `run` table (ADR-0005), and the status transitions do not change.

### 2. Limit settings

The limits are on the OpenAI page of the admin settings. Saving takes effect from the next pick, without a restart. They are stored in `app_setting` as `openai.run_limits`. The API is `GET` / `PATCH /api/settings/openai-run-limits` (admins only).

| Item | Default | When empty |
|---|---|---|
| Concurrent Runs (1 to 100) | 4 | Not allowed |
| Requests per minute (RPM) | No limit | No limit |
| Images per minute (IPM) | 20 | No limit |
| RPM / IPM per model | None | Uses the shared value |

- The default IPM is the value of the lowest published tier.
- A model with its own value is counted alone. Models without one are counted together against the shared value. RPM and IPM are decided separately.
- There are no environment variables.

### 3. Picking Runs

- The runner remembers in memory what it sent in the last 60 seconds, and starts the next Run when both the concurrency and the per-minute limits have room. A Run with `n` of 2 or more counts as that many images. At startup, it reads the Runs started in the last 60 seconds from the `run` table.
- **Fair between users.** Users with fewer running Runs go first, then those who started one least recently. Within a user, the oldest goes first. A user who is alone can use every slot. In personal mode, the order is simply oldest first.
- A Run whose model has no room is skipped, so that Runs of models that use other pools can start. A pool that made a Run wait is not given to the Runs behind it.
- A Run with more images than the limit is sent when the pool is empty.

### 4. Handling 429s

- The runner handles 429s instead of the SDK (it adds `x-should-retry: false` to the response to tell the SDK). The SDK still retries 5xx and connection errors (`OPENAI_MAX_RETRIES`).
- On a 429, **that model** starts no new Runs. The Run that got it stays `running`, waits, and resends. The wait is `retry-after-ms` / `Retry-After` from the response, or else 5 seconds, doubling up to 60. After the wait, the waiting Runs are resent first, one second apart.
- If 10 minutes pass after the first 429, or the requested wait would go past that, the Run becomes `failed` + `rateLimited`.
- 429s caused by a lack of credit or budget (such as `insufficient_quota`) cannot be fixed by waiting, so the Run becomes `failed` + `quotaExceeded` immediately.
- TPM is not counted, because it cannot be estimated accurately before sending. Going over it results in a 429, handled as above.

### 5. Ingesting outputs

At most two outputs are ingested at once (decoding the image and making its derivatives), so that 4K images arriving together do not use too much memory. The time spent waiting for a Mod's verdict (ADR-0051) is part of this.

### Not included

- Reading the limits automatically
- Control based on estimated tokens (TPM)
- Sharing the limits between processes (there is one process today; ADR-0008)
- Limits per user
- Canceling a Run that is waiting after a 429 (as before, only queued Runs can be canceled)

## Options Considered

| Option | Assessment |
|---|---|
| A: One lane that runs in parallel while watching the limits (chosen) | The queue and the status transitions stay as they are. Limits and fairness are decided in one place |
| B: A fixed number of OpenAI lanes | Simple, but goes over the per-minute limit with short generations and leaves it unused with long ones. Cannot respect limits per model |
| C: No limits; adjust only by 429s | Nothing to configure, but keeps hitting the limit, and failed requests count against it |
| D: A separate worker process and a token bucket in the DB (the main track plan in ADR-0005) | Can scale out, but has too many parts for the current size |

## Trade-off Analysis

Asking the admin to enter the limits takes some effort, but they cannot be read from responses, and they differ per deployment with proxies and Azure, so a setting is the only reliable way. If the value is higher than the real limit, the 429 handling keeps things moving; if it is lower, generation is only slower. Either way, Runs are rarely lost.

Keeping the per-minute record in memory avoids searching the whole table by `started_at`, and also counts the requests resent after a 429. It moves to the DB if there are ever several processes.

## Consequences

- Runs may finish in a different order from the one they were queued in. The result area shows Runs queued together in the order they were queued (ADR-0042).
- A restart during execution turns as many Runs as were executing into `failed` + `interrupted` (ADR-0008). The endpoint may already have charged for them.
- A Run waiting after a 429 uses one of the concurrent slots.
- This implements, for a single process, the part of ADR-0005 that says the worker respects the rate limits.

## Action Items

1. [x] Limit settings (API and page)
2. [x] Parallel execution, fair picking, and 429 handling in the runner
3. [x] Docs (`docs/configuration.md`)
