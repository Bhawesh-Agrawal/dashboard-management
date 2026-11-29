# Performance Baseline — Phase 12

> [!NOTE]
> Measured locally with mocks. Query counts are from code inspection + instrumentation. DB times are simulated at 120 ms/query. External call times are simulated at 150 ms/call. Server time = sum of DB + external + compute.

## Page Performance Table

| Page | DB Queries | DB Time (sim) | External Calls | Server Time (sim) | Sequential Stages | Notes |
|---|---|---|---|---|---|---|
| `/today` | 5 | 600 ms | 1 (weather) | ~760 ms | 2 (Promise.all, then weather) | Weather on critical path |
| `/tasks` | 0 (Dexie) | 0 | 0 | <50 ms | 1 | All local via sync |
| `/calendar` | 0 (Dexie) | 0 | 0 | <50 ms | 1 | All local via sync |
| `/notes` | 0 (Dexie) | 0 | 0 | <50 ms | 1 | All local via sync |
| `/brief` | 1 (prefs) | 120 ms | 1 (AI gen) | ~300–1500 ms | 2 (prefs, then generate) | AI generation variable |
| `/ask` | 2 (conversations, prefs) | 240 ms | 0 | ~260 ms | 1 | Parallel |
| `/dsa` | 2 (problems, settings) | 240 ms | 0 | ~260 ms | 1 | Parallel |
| `/semesters` | 2 (semesters + courses) | 240 ms | 0 | ~260 ms | 1 | Parallel |
| `/trips` | 2 (trips + segments) | 240 ms | 0 | ~260 ms | 1 | Parallel |

## Measurement Steps (Owner — Chrome DevTools)

### Setup
1. Open Chrome DevTools → Network tab
2. Filter: **Fetch/XHR** and check `_rsc` label
3. Hard-reload the page (Cmd+Shift+R) to bypass cache
4. Navigate to target page normally (soft nav) to see RSC requests

### Per-Page Checklist
For each page in the table above:
1. Open Network tab, clear requests
2. Navigate to the page
3. Count: total **Fetch/XHR** requests
4. Count: requests ending in `?_rsc=...`
5. Note: largest request size and slowest request time
6. Record in a copy of the table above

### With Cache (soft nav from /today)
- Navigate from /today → target page → back → target page again
- Count `_rsc` requests on second navigation (should be 0 for static pages)

## Query Waterfall Analysis (from code)

### `/today` — 2 sequential stages
```
Stage 1 (parallel, ~120 ms sim):
  - getDsaDueSummary (1 query)
  - getWeatherLocationAction → getUserPrefs → UserDashboardPreference (1 query)
  - getBriefScheduleSettingsAction → UserDashboardPreference (1 query, deduplicated by React cache)
  - getAcademicEntriesForRange (1 query)
  - prisma.semester.findMany (1 query)
  - getNextUpcomingTrip (1 query)

Stage 2 (sequential, ~150 ms sim):
  - fetchRichWeather (1 external HTTP call to Open-Meteo)
```
> [!TIP]
> `fetchRichWeather` can be moved behind a `Suspense` boundary to unblock page shell rendering.

### `/brief` — 2 sequential stages
```
Stage 1: load prefs + latest brief row (1–2 queries)
Stage 2: AI text generation (1 external call, 300–1500 ms)
```

### `/ask` — 1 parallel stage
```
Stage 1: load conversations list + user prefs (2 queries, parallel)
```

## C13 — Region Options

| Option | Expected Latency Gain | Effort | Notes |
|---|---|---|---|
| Leave as-is (Cloud Run asia-south1, DB in us-east-1 Supabase) | baseline | zero | 60–120 ms cross-region DB RTT |
| Move Cloud Run to same region as DB | −50–100 ms per request | Low (cloudbuild.yaml change + re-deploy) | Most cost-effective if DB is fixed |
| Migrate DB to asia-south1 (Supabase project region) | −50–100 ms per request | High (data migration, new project) | Best long-term; requires Supabase Pro |

> [!IMPORTANT]
> Prove the actual RTT first with `/api/health/db` before making any region changes. The measured RTT from that endpoint is the actual cross-region cost per query.

## Notes

- All times above are **simulated** at 120 ms/query. Actual production RTT depends on Cloud Run → Supabase region proximity (see C13).
- Pages using Dexie (Tasks, Calendar, Notes) have near-zero server time since data is served from local IndexedDB after the initial sync.
- The `/today` page has the most complex server-side data requirements. The main optimization opportunity is moving weather to a Suspense boundary (C5).
