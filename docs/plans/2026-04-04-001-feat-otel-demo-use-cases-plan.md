---
title: "feat: Clarify OTel demo use cases for monitoring and domain analytics"
type: feat
status: active
date: 2026-04-04
origin: docs/brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md
---

# Overview

Refocus the project from a technically capable but loosely narrated OpenTelemetry sample into a guided Nuxt end-to-end learning demo. The core change is not new observability plumbing; it is making the existing instrumentation legible as two distinct use cases: operational monitoring/debugging and business-style domain analytics.

The plan preserves the original goal of showcasing OpenTelemetry with Aspire in a realistic Nuxt app while making the learning path explicit in the README, landing page, in-app guidance, and telemetry taxonomy. It also adds deterministic demo scenarios so learners can see expected trace, log, and metric patterns on demand instead of inferring them from incidental app behavior.

# Problem Frame

The repo already contains strong client/server instrumentation, domain spans, and application metrics, but a learner currently has to reverse-engineer the teaching story from implementation details and planning artifacts. The top-level README still describes the Vitesse starter, the home page redirects immediately to the Pokemon list, and the team builder exposes domain metrics without explicitly framing them as the “business/domain KPI” example. This makes the project undersell its actual educational value and obscures the difference between operational observability and domain analytics (see origin: docs/brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md).

# Requirements Trace

- **R1**: Make the Nuxt app easier to understand as an end-to-end OpenTelemetry + Aspire showcase. _source: user request_
- **R2**: Preserve the original project goal: demonstrate OTel + Aspire in a realistic app, with Pokemon features serving as the demo vehicle. _source: origin brainstorm_
- **R3**: Teach two distinct use cases clearly: technical monitoring/debugging and business/domain KPI tracking. _source: user request_
- **R4**: Keep distributed tracing continuity, local Aspire usage, and current instrumentation architecture intact. _source: origin brainstorm_
- **R5**: Present business-style telemetry with bounded, low-cardinality dimensions rather than turning the app into a full product analytics system. _source: research inference_
- **R6**: Give learners guided, reproducible flows they can follow in the UI and in Aspire. _source: best-practices research_

# Scope Boundaries

**In scope:**
- Rewriting learner-facing documentation to explain the project goal and the two demo paths
- Replacing the redirect-only home page with an onboarding page that introduces the two use cases
- Adding concise in-app instructional UI that maps user actions to expected spans, logs, and metrics
- Defining a clearer domain/business telemetry lane for the team builder using a small, explicit taxonomy
- Adding deterministic, dev-only demo scenarios for latency/error exploration and documenting their expected telemetry signatures

**Out of scope:**
- Replacing Aspire with a dedicated product analytics backend
- Building cohort analysis, attribution, retention reporting, or identity-heavy analytics
- Reworking the core client/server exporter architecture
- Introducing authentication or multi-user analytics
- Broad UI redesign unrelated to demo comprehension

# Context & Research

- Existing technical tracing path is already strong across [app/plugins/otel.client.ts](app/plugins/otel.client.ts), [app/plugins/router-tracing.client.ts](app/plugins/router-tracing.client.ts), and [server/plugins/otel.ts](server/plugins/otel.ts). The plan should explain these patterns rather than replace them.
- The team flow already contains domain-style telemetry in [app/composables/team.ts](app/composables/team.ts), [server/api/team/index.post.ts](server/api/team/index.post.ts), [server/utils/teamResponse.ts](server/utils/teamResponse.ts), and [server/utils/appMetrics.ts](server/utils/appMetrics.ts). This is the best foundation for the “business/domain KPI” lane.
- Learner-facing surfaces are weak or misleading today: [README.md](README.md) still describes Vitesse, [app/pages/index.vue](app/pages/index.vue) redirects immediately, and [app/layouts/default.vue](app/layouts/default.vue) does not explain scenario intent.
- Internal knowledge confirms the current architecture should be preserved: [docs/solutions/best-practices/server-side-otel-instrumentation-nitro-nuxt.md](docs/solutions/best-practices/server-side-otel-instrumentation-nitro-nuxt.md) documents Nitro server tracing patterns, and [docs/solutions/integration-issues/aspire-dashboard-otlp-protobuf-encoding.md](docs/solutions/integration-issues/aspire-dashboard-otlp-protobuf-encoding.md) documents Aspire’s OTLP protobuf constraint.
- OpenTelemetry guidance supports a deliberate split: traces for causal request/workflow analysis, metrics for bounded aggregate KPIs, and low-cardinality event names/attributes for domain milestones. Browser instrumentation and JS logs remain less mature than server-side metrics/traces, so the plan should stay conservative in frontend business semantics.

# Key Technical Decisions

| Decision | Chosen approach | Why | Alternatives considered |
|----------|----------------|-----|------------------------|
| Demo framing | Introduce two explicit guided paths: “Monitoring & Debugging” and “Domain KPI Tracking” | Makes the teaching goal visible without changing the core architecture | Keep current implicit flow and rely on code/comments |
| Home page behavior | Replace redirect-only index with a lightweight onboarding page | Gives the repo an in-app entry point that mirrors the README walkthrough | Keep redirect and document everything only in README |
| Business telemetry position | Treat team-builder telemetry as domain/business-style observability inside OTel, not as a full analytics product | Aligns with the user goal while staying honest about OTel’s strengths and limits | Present Aspire as a general-purpose product analytics replacement |
| Telemetry taxonomy | Create a separate, small namespace for business/domain events and aggregate metrics with approved low-cardinality attributes | Prevents business signals from blurring into operational dashboards and avoids cardinality drift | Continue adding domain signals ad hoc to existing metrics/spans |
| Scenario design | Add dev-only, deterministic latency/failure toggles tied to documented expected telemetry signatures | Makes the monitoring path teachable and reproducible | Rely on incidental failures or manual browser/network throttling |

# Open Questions

- Should the longer walkthrough live only in `docs/demo/aspire-walkthrough.md`, or should the home page also expose a condensed inline version for workshop/demo mode? This affects how much instructional text the UI should carry.

# High-Level Technical Design

Directional guidance for review, not implementation specification.

```mermaid
flowchart TD
  A[Home / Demo Entry] --> B[Monitoring and Debugging Path]
  A --> C[Domain KPI Path]
  B --> D[Pokemon Browse and Favorites]
  B --> E[Dev Scenario Toggles]
  D --> F[Aspire: traces, logs, latency metrics]
  E --> F
  C --> G[Team Builder]
  G --> H[Business/domain metrics and events]
  H --> I[Aspire: aggregate KPI view plus correlated traces]
```

The learner should encounter one canonical entry point, two clear paths, and one shared observability backend. Operational telemetry remains centered on request paths, dependencies, and failures; domain telemetry remains centered on bounded aggregate outcomes and milestone events for the team-builder workflow.

## Guided Flow Matrix

| Path | Entry point | User action loop | Expected in-app state | Primary Aspire surface | Reset step |
|------|-------------|------------------|-----------------------|------------------------|-----------|
| Monitoring & Debugging | Home page card -> Pokemon list | Browse list -> open detail -> add favorite -> inspect Pokedex -> remove favorite | Empty favorites -> populated favorites -> empty favorites; optional forced latency/failure state with visible recovery copy | Trace explorer plus request/error/latency metrics | Disable active scenario, remove favorite, return to baseline |
| Domain KPI Tracking | Home page card -> Team page | Search -> add Pokemon -> observe score -> trigger duplicate/full/error branches -> remove or clear team | Empty team -> partial team -> richer score context -> reset via Clear Team | Metric/KPI view plus correlated traces for mutations | Clear team and ensure no active scenario |

## Domain KPI Contract

The canonical taught domain KPI is `team.coverage_score`, treated as a bounded domain-quality metric rather than a general product analytics metric. Supporting aggregates may include `team.completed.count` and bounded outcome counters, but they are secondary.

| Operation | KPI effect | Supporting business metric effect |
|----------|------------|----------------------------------|
| Add success | Recompute and record new `team.coverage_score` | Increment success counter; record source/result attributes |
| Remove success | Recompute and record new `team.coverage_score` | Increment remove outcome counter |
| Clear team | Reset visible KPI context to empty-state baseline; record zero-value or explicit reset semantics consistently | Increment clear/reset counter |
| Duplicate / team full / not found / upstream failure | Do not change KPI value | Increment bounded failure counter with approved `result`/`reason` |

This contract should be documented both in the taxonomy doc and in the walkthrough so learners understand why failed attempts belong in outcome metrics but do not mutate the KPI itself.

# Implementation Units

- [ ] **Unit 1: Reframe the learner-facing entry points**

**Goal:** Make the project’s purpose and the two demo paths obvious before the user opens Aspire.
**Requirements:** R1, R2, R3, R6
**Dependencies:** None
**Files:**
- Modify: `README.md`
- Modify: `app/pages/index.vue`
- Modify: `app/layouts/default.vue`
- Modify: `app/constants/index.ts`
- Test: `tests/client/demo-entry.test.ts`

**Approach:** Replace the generic starter-template README with a concise project guide that explains the Nuxt + OTel + Aspire setup, how to launch the dashboard, and two guided exercises. Replace the redirecting home page with a lightweight onboarding page that introduces the two demo paths and links directly into the relevant parts of the app. Update app-level copy so the navigation and page labels reinforce the scenario framing instead of assuming the learner already knows the intent.
**Patterns to follow:** Existing simple page composition in `app/pages/team.vue`; current project metadata conventions in `app/constants/index.ts`

**Test scenarios:**
- Happy path: Visiting `/` renders both guided demo paths and links to the expected pages.
- Edge case: Telemetry disabled in runtime config still leaves the onboarding content comprehensible and does not promise unavailable behavior.
- Edge case: Aspire unavailable or exporter-disabled mode shows a degraded-mode explanation with a fallback path that still lets the user explore the app without telemetry promises.
- Integration: README launch steps and home-page calls to action reference the same routes and Aspire URL.

**Verification:** A first-time reader can understand what the project is, where Aspire runs, and which path to follow for each use case without opening planning artifacts.

- [ ] **Unit 2: Add in-app guidance for signal interpretation**

**Goal:** Teach learners what to expect in traces, logs, and metrics while they use the app.
**Requirements:** R1, R3, R6
**Dependencies:** Unit 1
**Files:**
- Create: `app/components/TelemetryGuide.vue`
- Modify: `app/pages/pokemon/index.vue`
- Modify: `app/pages/pokemon/[id].vue`
- Modify: `app/pages/pokedex.vue`
- Modify: `app/pages/team.vue`
- Test: `tests/client/telemetry-guide.test.ts`

**Approach:** Introduce a small reusable guidance component or page-local panel that explains the current demo path, the actions to take, and the signal signatures to expect in Aspire. The Pokemon/favorites flow should be positioned as the operational debugging path, including the empty -> populated -> removed favorites loop and explicit recovery copy for forced list/detail failures. The team builder should be positioned as the domain KPI path, with guidance that explains the canonical KPI, what success/failure branches mean, and how to reset to baseline. Guidance should be concise and action-oriented, not a wall of documentation embedded in the app.
**Patterns to follow:** Existing UI composition style in `app/pages/team.vue`; current navigation/content structure in `app/layouts/default.vue`

**Test scenarios:**
- Happy path: On the Pokemon and team pages, the guidance panel renders the correct title, action steps, and expected telemetry labels for that path.
- Edge case: Mobile-width layout keeps the guidance readable and does not obscure primary actions.
- Edge case: Forced list/detail failure renders an understandable UI state with a recovery step, not only a backend error signal.
- Integration: The favorites path explicitly covers empty state, add, inspect, remove, and return-to-empty as the canonical monitoring loop.
- Integration: Following the instructions on the page generates the named spans/metrics already emitted by the current implementation.

**Verification:** A learner on any guided page can predict which telemetry to inspect next and whether they are in the operational path or the domain KPI path.

- [ ] **Unit 3: Separate and constrain the business/domain telemetry lane**

**Goal:** Make the team builder a deliberate example of bounded domain analytics rather than an accidental pile of domain attributes.
**Requirements:** R3, R4, R5, R6
**Dependencies:** Unit 1
**Files:**
- Modify: `app/composables/team.ts`
- Modify: `server/utils/appMetrics.ts`
- Modify: `server/api/team/index.post.ts`
- Modify: `server/api/team/[pokemonId].delete.ts`
- Modify: `server/api/team/index.delete.ts`
- Modify: `server/utils/teamResponse.ts`
- Create: `docs/telemetry/otel-demo-taxonomy.md`
- Test: `tests/server/team-business-telemetry.test.ts`

**Approach:** Define a minimal business/domain telemetry vocabulary for the team builder around one canonical KPI, `team.coverage_score`, plus a small set of supporting counters/histograms/events with approved low-cardinality attributes such as source, result, and team-size buckets. Keep operational spans and HTTP metrics intact, but document and instrument the business lane under a separate namespace or scope so learners can see that the signals serve different questions. The taxonomy document should include a transition matrix covering add, remove, clear, duplicate, team-full, not-found, and upstream-failure outcomes, and should explain what belongs in metrics versus spans/events and what must be excluded for safety and cardinality reasons.
**Execution note:** characterization-first for existing team telemetry, then refine names and attributes with minimal blast radius
**Patterns to follow:** Existing app metric helper in `server/utils/appMetrics.ts`; existing domain span usage in `app/composables/team.ts` and `server/utils/teamResponse.ts`

**Test scenarios:**
- Happy path: Adding a Pokemon from the team page records the expected business/domain metric(s) and updates the canonical KPI context.
- Edge case: Duplicate or team-full responses increment failure metrics with bounded `result` or `reason` values and do not create unbounded metric attributes.
- Edge case: Removing or clearing the team applies the documented KPI reset semantics consistently and leaves the UI in the empty baseline state.
- Error path: External API failure still records operational error telemetry while keeping business-domain metrics semantically correct.
- Error path: Repeated clicks or stale-client duplicate attempts still emit bounded outcomes and preserve consistent team state.
- Integration: Team add, remove, and clear operations produce both operational traces and domain/business aggregates without naming collisions.

**Verification:** The team flow exposes one clearly named domain KPI path in Aspire and the taxonomy doc explains why those signals are business-style observability rather than general product analytics.

- [ ] **Unit 4: Add deterministic demo scenarios and walkthrough coverage**

**Goal:** Make the monitoring/debugging path reproducible and show how operational symptoms connect to domain outcomes.
**Requirements:** R1, R3, R4, R6
**Dependencies:** Units 1, 2, 3
**Files:**
- Create: `app/composables/demoScenarios.ts`
- Modify: `server/api/pokemon/index.get.ts`
- Modify: `server/api/pokemon/[id].get.ts`
- Modify: `server/api/team/index.post.ts`
- Modify: `nuxt.config.ts`
- Modify: `README.md`
- Create: `docs/demo/aspire-walkthrough.md`
- Test: `tests/server/demo-scenarios.test.ts`

**Approach:** Add a dev-only scenario mechanism that can intentionally inject one or two latency and failure conditions into key flows without affecting production behavior. The scenario contract should be explicit: one active scenario at a time, sticky within the current browser session until reset, default-off, unavailable outside development, and guaranteed not to affect unrelated routes. Document each scenario with a healthy baseline, the user action to take, the expected in-app state, the expected trace/log/metric changes in Aspire, and the reset step, including where operational degradation should and should not affect the domain KPI path. Keep the toggle surface narrow and explicit so the demo remains stable and easy to teach.
**Patterns to follow:** Best-effort and non-breaking telemetry behavior in `server/api/__otel.post.ts`; current runtime-config usage in `nuxt.config.ts`

**Test scenarios:**
- Happy path: With no scenario enabled, the Pokemon and team flows behave as they do today and the walkthrough baseline matches observed telemetry.
- Edge case: Enabling a latency scenario slows the targeted call and surfaces longer spans and latency metrics without breaking unrelated routes.
- Error path: Enabling a targeted failure scenario yields the documented status code, trace error shape, and bounded failure metrics.
- Edge case: Reloading or navigating within the same session preserves the active scenario until reset, while reset returns the app to baseline deterministically.
- Integration: Only one scenario can be active at a time, and unaffected routes continue to behave normally.
- Integration: The walkthrough demonstrates how an operational fault alters service-health signals and, when applicable, the domain KPI flow.

**Verification:** A learner can enable a scenario, perform one documented action, and observe the expected telemetry signature in Aspire without guessing.

# System-Wide Impact

- **Interaction graph:** The entry point shifts from implicit redirect to guided onboarding, and page-level learning cues become part of the normal navigation path.
- **Error propagation:** Dev-only scenario faults must stay isolated to targeted routes and should preserve current error recording and response semantics.
- **State lifecycle risks:** Scenario toggles must have explicit session-scoped persistence and reset semantics; favorites/team baseline reset flows must be documented so one guided path does not contaminate the next.
- **API surface parity:** Team mutation endpoints should expose a consistent business telemetry shape across add, remove, and clear operations.
- **Integration coverage:** Verification needs to cover the journey from user action to Aspire trace/log/metric visibility, not just unit-level rendering or metric emission.
- **Unchanged invariants:** Existing OTLP export flow, traceparent propagation, server request instrumentation, and the core Pokemon/favorites/team features remain intact.

# Risks & Dependencies

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| README and in-app guidance drift out of sync | Medium | Medium | Use the home page and README as mirrors of the same two-path model and update them in the same unit |
| Business telemetry becomes high-cardinality or misleading | Medium | High | Define an explicit taxonomy doc, approve bounded attributes only, and add focused tests around result/reason dimensions |
| Scenario toggles leak into non-dev behavior | Low | High | Gate all scenario code behind dev/runtime flags and verify default-off behavior |
| Learners still confuse domain KPIs with full product analytics | Medium | Medium | State the boundary explicitly in docs and the team-page guidance |
| Added guidance panels clutter the UI | Medium | Low | Keep panels concise, collapsible if needed, and scoped to the relevant pages only |

# Sources & References

- **Origin document:** `docs/brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md`
- Related code: `app/plugins/otel.client.ts`
- Related code: `server/plugins/otel.ts`
- Related code: `app/composables/team.ts`
- Related code: `server/utils/appMetrics.ts`
- Related plan: `docs/plans/2026-04-04-feat-pokemon-team-builder-otel-showcase-plan.md`
- Related plan: `docs/plans/2026-04-04-feat-otel-tracing-logging-metrics-improvements-plan.md`
- Related analysis: `docs/specflows/2026-04-04-001-otel-demo-use-cases-specflow.md`
- Solution note: `docs/solutions/best-practices/server-side-otel-instrumentation-nitro-nuxt.md`
- Solution note: `docs/solutions/integration-issues/aspire-dashboard-otlp-protobuf-encoding.md`
- External docs: `https://opentelemetry.io/docs/concepts/signals/`
- External docs: `https://opentelemetry.io/docs/security/handling-sensitive-data/`
- External docs: `https://prometheus.io/docs/practices/naming/`