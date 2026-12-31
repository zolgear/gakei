# ADR-0002: Tech stack (FastAPI + React SPA + PostgreSQL)

**Status:** Proposed (Python / FastAPI for the backend is decided)
**Date:** 2026-09-21

## Context

The backend will be in Python (FastAPI). The reasons are its fit with the OpenAI SDK, image processing (Pillow), and a future ComfyUI integration. What remains is the choice of frontend and database.

The frontend has these requirements.
- Pan and zoom for 4K images
- A canvas for painting masks (outputs a PNG with the same dimensions as the input image)
- A gallery with many thumbnails, and a generation tree view
- Job progress shown in real time

The database needs recursive queries to trace generations, and must store parameters that differ by provider.

## Decision

- **Backend:** Python 3.12+ / FastAPI / SQLAlchemy 2 + Alembic / OpenAI Python SDK / Pillow
- **Frontend:** an SPA with React + TypeScript + Vite. FastAPI serves it as static files (a single kind of container is enough)
- **Database:** PostgreSQL (Azure Database for PostgreSQL Flexible Server)
- **API style:** REST + OpenAPI. TypeScript types are generated from OpenAPI
- **Progress notifications:** Server-Sent Events

## Options Considered

### Frontend

| Option | Complexity | Fit with the requirements | Assessment |
|---|---|---|---|
| A: React SPA (Vite) (adopted) | Medium | Many libraries for canvas, viewers, and trees | FastAPI can serve the build output, so operation is simple |
| B: Next.js | Medium to high | Same as above | Adds a Node server. SSR is unnecessary for a tool used inside an organization |
| C: Gradio / Streamlit | Low | Not flexible enough for mask painting, a 4K viewer, and a tree view | Good for prototypes, but hits the same kind of limits as Open WebUI |
| D: HTMX + Jinja | Low | Canvas interaction and state management are painful | Not suited to an image editing UI |

### Database

| Option | Assessment |
|---|---|
| A: PostgreSQL (adopted) | Recursive CTEs can trace generations. JSONB can store parameters. `SKIP LOCKED` lets it double as the job queue (ADR-0005) |
| B: SQLite | The simplest, but concurrent writes from several containers (api and worker) and persistence on Azure are difficult |
| C: Cosmos DB | Weak at graph and recursive queries. Adds transaction boundaries to design |

## Trade-off Analysis

The frontend choice may look at odds with the policy of not over-building. But the edit UI and 4K display are the very reason for this tool, and a simple framework there would not achieve the goal. The complexity is confined to the SPA, and the server side stays with FastAPI alone.

A single PostgreSQL database holds everything: metadata, the generation graph, the job queue, and audit events. Not adding parts took priority.

## Consequences

- There is one container image (the start command switches between api and worker).
- TypeScript / React must be maintained. It is not our main language, so we keep the number of UI libraries small.
- (Note 2026-09-29: ahead of the main track, ADR-0027 made it possible to choose PostgreSQL in the self-hosted local MVP too, by setting `DATABASE_URL`. `SKIP LOCKED` as a job queue is not in yet.)
- Candidate libraries (to be settled when work starts): `react-zoom-pan-pinch` for zooming, the plain Canvas API for mask painting, `React Flow` for the tree view, `TanStack Query` for data fetching.

## Action Items

1. [ ] Decide the approach to frontend UI components (plain CSS / Tailwind / an existing component library)
2. [ ] Add OpenAPI → TypeScript type generation to CI
