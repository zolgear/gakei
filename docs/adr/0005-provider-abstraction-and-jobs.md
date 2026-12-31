# ADR-0005: Provider abstraction and job execution

**Status:** Proposed
**Date:** 2026-09-21

## Context

For now, the only generation backend is the gpt-image-2.5 family on Azure OpenAI, but the plan also includes the ComfyUI API and other AI APIs. At the same time, implementing those now would go against our policy of not overbuilding.

Execution has the following constraints.
- High-quality or 4K generation takes from tens of seconds to several minutes. Waiting inside an HTTP request would time out.
- The default rate limit is around 5 images per minute. Several users, or a batch generation, quickly hit 429.
- Jobs must not disappear when a container restarts (that would leave gaps in the records).
- With `stream` + `partial_images`, intermediate images can be received.

## Decision

### Provider abstraction

Define one minimal interface. In Phase 1, implement only the Azure OpenAI adapter.

```python
class ImageProvider(Protocol):
    name: str
    def capabilities(self) -> ProviderCapabilities: ...   # supported sizes, maximum number of inputs, supported parameters
    async def execute(self, run: RunRequest, on_progress: ProgressCallback) -> RunResult: ...
```

- `RunRequest`: operation, prompt, params (kept as a dictionary), and the contents of the input Assets
- `RunResult`: a list of output image bytes, usage, provider_request_id, and the raw response information
- Parameters are not unified. The UI builds its form from `capabilities()`, and the values are saved as they are in `run.params` (ADR-0003).
- Do not build a ComfyUI adapter. Only confirm on paper that it would fit this interface. (Added 2026-09-23: for a local ComfyUI, this is replaced by ADR-0013. Experimental)

### Job execution

- **The queue is the PostgreSQL `run` table itself.** The worker picks up rows with `status = 'queued'` using `SELECT ... FOR UPDATE SKIP LOCKED`.
- The worker runs from the same container image as the api, started with a different command. Start with one process.
- The worker enforces the rate limits with a token bucket per deployment. A 429 is retried with exponential backoff, and the Run becomes `failed` when the retry limit is reached. (Note 2026-12-31: implemented in the in-process worker by ADR-0065)
- State transitions: `queued → running → succeeded | failed | canceled`. A rejection by the content filter is kept as `failed` + `error_code = contentFilter`.
- At startup, rows that have stayed `running` for longer than a set time are returned to `queued` (recovery from a crashed worker).
- The worker writes progress to the DB (`LISTEN/NOTIFY`), and the api streams it to the browser over SSE. Intermediate images go to temporary storage and do not become Assets.

## Options Considered

| Option | Complexity | Survives restarts | Assessment |
|---|---|---|---|
| A: FastAPI BackgroundTasks | Low | No | Jobs disappear when the process dies. Rate control cannot be shared across processes |
| B: Use PostgreSQL as the queue (chosen) | Low to medium | Yes | No extra components. The Run record and the queue are the same row, so they cannot become inconsistent |
| C: Celery / RQ + Redis | Medium | Yes | Adds Redis to operate. Excessive at this scale |
| D: Azure Service Bus / Storage Queue | Medium | Yes | DB rows and messages have to be managed in two places. Local development becomes a chore |

## Trade-off Analysis

At a throughput of a few images per minute, queue performance is not an issue. What matters is that a record always exists from the moment of the request, and that it always ends in either a result or a failure. B, which uses the Run row itself as the queue, meets this most simply. If throughput grows by orders of magnitude, we will move to D, but even then the `run` table remains the source of truth.

## Consequences

- A request is recorded as a `run` immediately, and execution continues even if the browser is closed.
- Batch generation (Phase 2) only needs multiple Run rows to be inserted.
- Running multiple workers would require sharing the rate limit state through the DB (to be handled at that time).
- Connections to Azure OpenAI use a managed identity, with no API key (ADR-0006).

## Action Items

1. [ ] Check the actual rate limits and quota of gpt-image-2.5, and request an increase if needed
2. [ ] Check against the real API whether streaming (`partial_images`) also works with Edit
3. [ ] Confirm on paper whether the ComfyUI API (`/prompt`, `/history`, WebSocket) fits this interface (replaced by ADR-0013)
