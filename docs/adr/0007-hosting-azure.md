# ADR-0007: Hosting (Azure, Japan regions)

**Status:** Proposed (the body is not written yet. Only hosting on Azure is decided)
**Date:** 2026-09-21

## Context

The main track (ADR-0002 to 0006) assumes Azure (Container Apps or App Service, Azure OpenAI, Blob Storage, PostgreSQL, and Easy Auth with Entra ID). The initial study (HANDOFF.md) settled on Azure's Japan regions for hosting, but the details of the setup (choice of services, Bicep structure, region, cost) have not been written up.

## Decision

- Host on Azure. The region is in Japan (Japan East / Japan West).
- The details will be decided by rewriting this ADR when work on the main track starts. The open questions before then are whether gpt-image-2.5 is available in the Japan regions, the visibility, the retention period, and the expected usage (CLAUDE.md).

## Consequences

- The local MVP (ADR-0008) and Docker (ADR-0016) work independently of this ADR.
- For authentication, the local track assumes ADR-0019 (OIDC) and the Azure track assumes ADR-0006 (Easy Auth). How to support both will be decided when work on the main track starts.
