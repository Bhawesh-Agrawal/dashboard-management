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

## C1 — Local JWT Verification

- `src/lib/auth-jwt.ts` verifies Supabase access tokens locally using Web Crypto (`crypto.subtle`):
  - **HS256**: verified directly via `SUPABASE_JWT_SECRET` (0 network calls).
  - **RS256 / ES256**: verified via JWKS fetched from `${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/.well-known/jwks.json` and cached in memory for 10 minutes.
  - **Fallback**: when expired or secret/JWKS unavailable, `src/proxy.ts` falls back to `supabase.auth.getUser()` (supporting session refresh) and caches verified tokens by `SHA-256(token)` for 60s.

## C11 — Hot Queries & TLS CA Provisioning

Top 15 most frequent / slowest queries identified by code audit:
1. `UserDashboardPreference.findUnique` (`getDashboardLayout` / `getUserPrefs`) — consolidated into `getUserPrefs` (C4) and removed from `(app)/layout.tsx` (C3).
2. `NotificationPreference.findMany` (`getUserPrefs`) — consolidated & cached 60s.
3. `Task.findMany` (`/api/sync/seed`) — indexed `(userId, status, dueDate)` + `?since=` incremental pull + ETag/304.
4. `Note.findMany` (`/api/sync/seed`) — `?since=` incremental pull + ETag/304.
5. `Event.findMany` (`/api/sync/seed`) — indexed `(userId, dateTime)` + `?since=` incremental pull.
6. `RoutineCompletion.findMany` (`/api/sync/dashboard`, `/api/sync/seed`) — indexed `(routineId, completedAt)`.
7. `Course.findMany` (`/api/sync/dashboard`, `/semesters`) — indexed `(semesterId)`.
8. `Assessment.findMany` (`/api/sync/dashboard`, `/courses/[id]`) — indexed `(courseId)`.
9. `Semester.findMany` (`/today`, `/tasks`) — `select` only `{ id, name, startDate, endDate }`.
10. `AcademicCalendarEntry.findMany` (`getAcademicEntriesForRange`) — deduplicated per-request via `cache()`.
11. `Trip.findMany` (`getNextUpcomingTrip` on `/today`) — indexed `(userId, departAt)` on `TripSegment`.
12. `DailyBrief.findFirst` (`/today`, `/brief`) — indexed `(userId, generatedAt)`.
13. `AiUsage.aggregate` (`checkAssistantQuota`) — parallelized in `Promise.all` (C12).
14. `AiConversation.findFirst` (`getConversationWithMessages`) — parallelized in `Promise.all` (C12).
15. `WeatherCache.findUnique` (`fetchRichWeather`) — moved behind `<Suspense>` on `/today` (C5).

### Supabase pooler TLS in Cloud Run
1. Supabase's public root CA (`prod-ca-2021.crt`) is bundled in `src/lib/supabase-ca.ts` and used automatically for `*.supabase.com` / `*.supabase.co` hosts. No Secret Manager entry or `cloudbuild.yaml` change is required; `rejectUnauthorized: true` stays enabled.
2. `SUPABASE_DB_CA_CERT` can still be supplied as an env var (plain PEM or newline-escaped `\n`) to override the bundled CA, e.g. when rotating CAs or using a different host.
3. `DB_SSL_ALLOW_SELF_SIGNED=true` remains an explicit opt-out for non-Supabase hosts, but should not be used for production Supabase connections.
4. Source of the bundled certificate: `https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt` (SHA-256 `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`, valid until 2031-04-26).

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
