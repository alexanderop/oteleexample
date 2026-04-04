---
title: "Specflow: OTel demo use cases"
date: 2026-04-04
plan: docs/plans/2026-04-04-001-feat-otel-demo-use-cases-plan.md
status: active
---

# Summary

Flow analysis for the plan to clarify the project’s two teaching paths: operational monitoring/debugging and domain KPI tracking.

# Critical gaps resolved in plan

- Monitoring-path failure flows now require explicit in-app failure and recovery states for Pokemon list/detail scenarios.
- Demo scenarios now have a defined lifecycle: dev-only, one active scenario at a time, sticky within the current browser session until reset, default-off, and isolated from unrelated routes.
- The canonical domain KPI is fixed as `team.coverage_score`, with failed mutations affecting bounded outcome metrics but not the KPI value itself.

# Important flows to cover

## Monitoring path

| Step | Expected app state | Expected telemetry |
|------|--------------------|-------------------|
| Open home page | Two-path onboarding visible | No special requirement |
| Enter Pokemon path | Guidance explains list/detail/favorites loop | Route/navigation and page load telemetry |
| Favorite a Pokemon | Favorites state moves from empty to populated | Request traces, dependency spans, success logs/metrics |
| Remove favorite | Favorites state returns to empty baseline | Request traces and removal success telemetry |
| Trigger failure scenario | Visible error/recovery state | Error traces/logs plus bounded failure metrics |

## Domain KPI path

| Step | Expected app state | Expected telemetry |
|------|--------------------|-------------------|
| Open team page | Empty team baseline | Existing page/request telemetry |
| Add Pokemon | Team grows and coverage score updates | Mutation traces plus business/domain KPI metrics |
| Trigger duplicate/full branch | Team state unchanged | Bounded failure metrics; KPI unchanged |
| Clear team | Empty baseline restored | Reset semantics and follow-up telemetry remain consistent |

# Residual checks

- Ensure onboarding explains degraded mode when Aspire is unavailable or telemetry is disabled.
- Ensure the walkthrough defines reset steps for favorites, team state, and active scenarios.
- Ensure repeated submissions keep outcome dimensions bounded and team state consistent.