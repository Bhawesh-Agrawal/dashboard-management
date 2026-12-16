# Performance & Offline-First Architecture Plan (`plan.md`)

**Baseline Commit:** `0995775` (with working tree on branch)  
**Date:** 2026-12-15  
**Target Stack:** Next.js `16.2.10` (App Router, `output: "standalone"`), Prisma `7.8.0` (`@prisma/adapter-pg`), Supabase Postgres (`us-east-1`), Google Cloud Run (`asia-south1`, `512Mi`, `1 CPU`, `min-instances=0`, `max-instances=2`), Dexie `4.4.4` (IndexedDB).

---

## 1. Executive Summary & Root Cause

The application already has a partial **Dexie (IndexedDB)** sync layer (`src/lib/sync/`) and a service worker (`public/sw.js`), yet user-facing navigation and page loads remain painfully slow across both desktop and mobile. Five compounding factors cause this:

1. **Every navigation blocks on cross-region Postgres SSR:** `AppLayout` (`src/app/(app)/layout.tsx`) sets `export const dynamic = "force-dynamic"` and runs `OverdueBanner` (`prisma.task.count`) on every route render. All **38** `(app)` pages are dynamic (`0` prerendered), and `public/sw.js` skips `_rsc` requests, causing online navigations to stall on cross-region DB round-trips and offline navigations to fail.
2. **Existing Dexie pages still block UI behind network calls:** `SeedLoadingGate`, `TodayPageClient`, and `CalendarView` show spinners/skeletons until API fetches return, hiding data already stored in IndexedDB.
3. **Half the app bypasses Dexie completely:** Newer modules (DSA, Daily Briefs, Focus, Semesters/Courses, Academic Calendar, Notes Inbox/Document Library, Projects, Reviews, Trips/Tickets) and several write dialogs (`CreateTaskDialog`, `EditTaskDialog`, `CreateRoutineDialog`, `EditRoutineDialog`, `FabCluster`, `TodayClassesCard`) are online-only.
4. **Severe $O(n+1)$ DB query loops multiplied by a 5-connection pool:** `src/lib/prisma.ts` caps `pg.Pool` at `max: 5`. Across a cross-region link (`asia-south1` Cloud Run $\leftrightarrow$ `us-east-1` Supabase, ~60–120 ms/RTT per `docs/PERF_BASELINE.md`), pages like `/semesters` (unbatched `computeCourseGrade` loops) or endpoints like `/api/sync/seed` and `/api/sync/dashboard` serialize into multiple sequential RTT waves.
5. **Multi-API fan-outs, polling, and un-selected heavy blobs:** Pages like `/today`, `/calendar`, `/notes`, and `/settings` trigger 5–12+ server queries/actions on mount, `FocusProvider` polls every 4 seconds globally, and `Note` / `Review` queries fetch large `extractedText`, `embedHtml`, and JSON blobs unnecessarily.

---

## 2. Baseline Snapshot (Before Implementation)

> [!NOTE]
> **Measurement Sources:**
> - **Static / Build Baseline (Section 2.1):** Measured directly from `.next/` and `vitest run`.
> - **Live Production Baseline (Section 2.3):** Measured directly from the owner's Chrome DevTools HAR capture (`dashboard-management-862005715307.asia-south1.run.app.har`, 175 total requests / 95 non-static requests) against the live Cloud Run (`asia-south1`) deployment.
> - **Query Counts & Code Paths (Section 2.2):** Verified directly from source code (no live database commands were run per `AGENTS.md`).

### 2.1 Measured Static, Build & Test Baseline

| Metric | Current Baseline (`0995775`) | Source / Verification |
| --- | --- | --- |
| **Vitest Suite (`npm test`)** | **102 files / 486 tests passed** in `8.11s` | `vitest run` |
| **Bundle Budget (`scripts/bundle-budget.ts`)** | **Passed** (`0` `framer-motion` imports; main tabs $\le 220\text{ kB}$) | `npx tsx scripts/bundle-budget.ts` |
| **Root Main + Polyfill JS (uncompressed)** | **556.7 kB** | `.next/build-manifest.json` |
| **Total `(app)` Page Routes** | **38** | `.next/app-path-routes-manifest.json` |
| **Prerendered Static `(app)` Pages** | **0 / 38** (only `/`, `/_global-error`, `/_not-found` prerendered) | `.next/prerender-manifest.json` |
| **API Routes** | **30** | `.next/app-path-routes-manifest.json` |
| **`pg.Pool` Max Connections** | **5** (`max: 5`, `statement_timeout: 15_000`) | `src/lib/prisma.ts` |
| **Dexie Synced Tables** | **9** (`tasks`, `courses`, `notes`, `routines`, `events`, `routineCompletions`, `attendance`, `classSchedules`, `assessments`) | `src/lib/sync/db.ts` |
| **Dexie-First Non-Blocking Routes** | **0 / 38** (every route hits `AppLayout` SSR DB query and/or mount network gate) | `src/app/(app)/layout.tsx`, `providers.tsx`, page audit |

### 2.2 Route-by-Route Baseline Matrix (Code-Verified)

*(Note: `docs/PERF_BASELINE.md` from Phase 12 is outdated—it lists `/tasks`, `/calendar`, and `/notes` as `0` DB queries and `/semesters` as `2` queries. The table below reflects the actual current code.)*

| Route / Flow | SSR DB Queries (`revalidate=0` / `force-dynamic`) | Client Mount APIs / Actions | Total Queries & External Calls (Cold Cache) | Render Blocked Until Network? | Offline Capable Today? |
| --- | --- | --- | --- | --- | --- |
| **Every `(app)` navigation** (`AppLayout`) | `1` (`OverdueBanner`: `task.count`) + `cookies()` | `AccentSetter`: `getDashboardLayout` if no cookie | `1–3` DB queries | Yes (SSR + `PageTransition` remount) | **No** (`sw.js` skips `_rsc`) |
| **App Init** (`Providers` / `SyncProvider`) | — | `GET /api/sync/seed` (if `taskCount === 0`, or `pullAll()` in bg) | `9` parallel DB queries (`pg.Pool max: 5` = 2 batches) | **Yes** when `taskCount === 0` (`SeedLoadingGate`) | Partial (broken if `0` tasks) |
| **`/today`** | `1` (`OverdueBanner`) + `2` (`getUserPrefs`) + `7` parallel (`getDsaDueSummary` [2], `computeActivityStreak` [6], `getTodayFocusSummary` [2], `academicEntries` [1], `semester` [1], `nextTrip` [1], `dailyBrief` [1]) + `<WeatherTodaySection>` (`1` DB + 1–2 Open-Meteo) | `GET /api/sync/dashboard` (`~14+` DB queries + Google Calendar API) + `SyncProvider.pullAll()` (`9` DB queries) + `NextTripCard` PDF re-download bug | **~40+ DB queries** + Weather + Google Calendar | **Yes** (`TodayPageClient:284` hides Dexie until `/api/sync/dashboard` returns) | **No** (blocks on SSR & `/api/sync/dashboard`) |
| **`/tasks`** | `1` (`OverdueBanner`) + `4` (`getUserTimezone` [2], `project.findMany` [1], `semester.findMany` [1]) | None on mount (reads Dexie); filter clicks call `router.push` (re-triggers SSR) | `5` DB queries on load + `5` per filter change | Yes (SSR) | **No** (SSR & create/edit dialogs bypass Dexie) |
| **`/calendar`** | `1` (`OverdueBanner`) + `2` (`getUserTimezone`) | `GET /api/academic-calendar` (`1` DB) + `POST /api/sync/calendar` (`6+` DB + Google Calendar API); event click fires `3` Server Actions | `10+` DB queries + Google Calendar HTTP | **Yes** (`CalendarView:1684` shows `<CalendarSkeleton />` until both fetches finish) | **No** (skeleton never clears offline if not cached) |
| **`/notes`** | `1` (`OverdueBanner`) + `1` (`getInboxNotes`) | `NotesInboxClient` re-fetches `fetchInboxNotesAction` (`1` DB) 220ms after mount; `Files` tab fires `/api/health/storage` + `4` Server Actions | `3` DB queries on load; `7+` on `Files` tab | Yes (SSR) | **No** (`NotesPage` & `NotesInboxClient` ignore Dexie) |
| **`/notes/[id]`** | `1` (`OverdueBanner`) | Reads Dexie `useNoteById` + `fetch(/api/notes/[id]/related)` + `fetch(/api/notes/[id]/backlinks)` | `1` (SSR) + `4` DB queries (client) | Partial (note renders from Dexie after SSR layout) | Partial (related/backlinks fail) |
| **`/routines`** | `1` (`OverdueBanner`) | Reads Dexie `useRoutines` + `routineCompletions` | `1` DB query (SSR layout) | Yes (SSR layout) | Partial (create/edit/delete dialogs bypass Dexie; completions have no retry queue) |
| **`/semesters`** | `1` (`OverdueBanner`) + `getSemesters` (`1`) + `getUserTimezone` (`2`) + **`N × computeCourseGrade`** (`4–6+` queries/course) | None | **For 30 courses: ~125–185+ DB queries** | Yes (SSR) | **No** |
| **`/semesters/[id]`** | `1` (`OverdueBanner`) + `getSemesterById` + `getSemesters` + `getUserTimezone` + **`N × computeCourseGrade`** | `<FileManager>` fires `getFileAttachments` on mount | **For 6 courses: ~30–40+ DB queries** | Yes (SSR) | **No** |
| **`/courses/[id]`** | `1` (`OverdueBanner`) + `getCourseById` (`1–3` if backfill) + redundant `getAttendanceMarksConfig` & `getGradingConfig` (`2–4`) | `<FileManager>` fires `getFileAttachments` on mount | `5–9` DB queries | Yes (SSR) | **No** |
| **`/dsa`** (+ 8 sub-routes) | `1` (`OverdueBanner`) + `getDsaDashboardData` (`6+`, loads all problems & attempts) + `getDsaWeeklyTopicTrend` (`3`, duplicates topics/tz) | None | `10+` DB queries | Yes (SSR) | **No** |
| **`/focus`** | `1` (`OverdueBanner`) + `getUserTimezone` + `getFocusSettings` + `8` parallel queries | Global `FocusProvider` polls `getActiveFocusSessionAction()` **every 4s** when active | `11+` DB queries + 15 req/min polling | Yes (SSR) | **No** (timer in `localStorage`, history/analytics SSR-only) |
| **`/brief`** | `1` (`OverdueBanner`) + `getLatestDailyBriefs` + `getBriefUserConfig` | `pinTravelDocuments` in `useEffect` | `3–5` DB queries | Yes (SSR) | **No** (except pinned ticket PDFs) |
| **`/settings`** | `1` (`OverdueBanner`) + `6` parallel SSR queries (redundant `getUserPrefs` calls) | **5 child components fire 6 Server Actions** in `useEffect` (`getAiSettingsAction`, `getTicketAiConsentAction`, `getGoogleCalendarAccountsAction`, `getWidgetTokenStatus`, `getPushStatus`, `getNotificationWeeklyStats` [N+1]) | `15–20+` DB queries across SSR + mount burst | Yes (SSR + child spinners) | **No** |
| **`/projects`**, **`/reviews`**, **`/trips`**, **`/ask`**, **`/search`** | `1` (`OverdueBanner`) + `1–4` SSR queries (`getReviews` fetches full JSON blobs) | `/trips` `NextTripCard` / `FullscreenTicketViewer` miss cache due to URL-key bug | `2–6` DB queries | Yes (SSR) | **No** |

### 2.3 Live Production Benchmark Baseline (Measured from HAR)

Captured from live Chrome sessions on `https://dashboard-management-862005715307.asia-south1.run.app` (Baseline `0995775`: `175` requests, `7,639 KB` body / `1,560 KB` transfer; Post-deploy `0fd4922`: `236` requests, `6,833 KB` body / `1,593 KB` transfer):

| Route / Flow | Baseline Measured (Before — Live HAR) | Breakdown of Observed Requests & Bottlenecks | Target (After Phase 4) | Actual After (`0fd4922` — Live HAR) |
| --- | --- | --- | --- | --- |
| **Login (`POST /login` + `/today` transition)** | **`8,233 ms`** (login action `5,021 ms` + `/today` SSR `2,276 ms` + `AccentSetter` `936 ms`) + **`3,007 ms`** `/api/sync/dashboard` | `POST /login` (`5,021 ms`) -> `POST /today` (`2,276 ms`, `1,747 ms` streaming SSR) -> `AccentSetter` (`936 ms`) -> `GET /api/sync/dashboard` (`3,007 ms`) | **< 50 ms** UI from Dexie; `<= 1` bg delta req | **`1,153 ms`** `POST /login` (**`4.4x` faster**; static `/today` `x-nextjs-cache: HIT` returned inline; **`0`** `POST /today` SSR calls, **`0`** `AccentSetter` calls) |
| **`/today` initial document & return nav** | **`2,179 ms`** (`_rsc`, `195 ms` wait + `1,976 ms` streaming) | `GET /today?_rsc=...` blocks on `OverdueBanner` + 7 parallel SSR queries + `WeatherTodaySection` | **< 30 ms** (`0` blocking reqs) | **`188 ms`** `onContentLoad` / **`481 ms`** `onLoad`; **`64–92 ms`** `_rsc` (**`24x` faster**, static shell `x-nextjs-cache: HIT`) |
| **`/tasks` soft-nav** | **`1,414 ms`** (`_rsc`, `103 ms` wait + `1,303 ms` streaming) | `GET /tasks?_rsc=...` blocks on SSR (`OverdueBanner` + `timezone` + `projects` + `semesters`) | **< 30 ms** (`0` blocking reqs) | **`78–86 ms`** `_rsc` (**`17x` faster**, static shell) |
| **`/calendar` soft-nav + background sync** | **`~2,980 ms`** (`355 ms` `_rsc` + **`1,578 ms`** `/api/academic-calendar` & **`2,497 ms`** `POST /api/sync/calendar`) | `CalendarView` keeps `<CalendarSkeleton />` blocking until **both** endpoints finish | **< 50 ms** (Dexie renders immediately; async bg merge) | **`71–88 ms`** `_rsc` (**`4x` faster**, renders from Dexie immediately); bg APIs still fire **`2x`** (`2,228/3,431 ms` `/api/academic-calendar`, `2,842/2,358 ms` `POST /api/sync/calendar`) |
| **`/notes` soft-nav + mount** | **`~1,600 ms`** (`540 ms` `_rsc` + `1,036 ms` mount Server Action) + **28 prefetch `_rsc` requests** | SSR loads 50 notes, then `NotesInboxClient` immediately re-fetches via `POST /notes` (`1,036 ms`); `<Link>` prefetching fires **28** `_rsc` requests | **< 40 ms** (from Dexie; `prefetch={false}` on list links) | **`67–100 ms`** `_rsc` (**`5–8x` faster**); **note list links no longer prefetch `28` `_rsc`s** (only `1` clicked note fetched) |
| **`/notes` -> `Files` tab + open PDF** | **`~3,795 ms`** (`1,651 ms` `/api/health/storage` + sequential `816 ms` -> `1,011 ms` -> `317 ms` Server Actions) + **`~2,200 ms`** PDF open | `DocumentLibrary` fires `/api/health/storage` (`1,651 ms`) + 3 sequential `POST /notes` actions (`2,144 ms`), then PDF open fires 2 more `POST /notes` (`628 ms` + `510 ms`) + `1.34 MB` worker + 3 S3 fetches | **< 100 ms** (cached metadata + cached S3/PDF blob) | `/api/health/storage` **`1,354 ms`**, `5` sequential `POST /notes` actions (`1,357`, `1,113`, `1,018`, `966`, `473 ms`), `pdf.worker` **`2.8 ms`**, `highlighter.worker` `308 ms`, S3 PDF `264–779 ms` |
| **`/more` soft-nav** | **`1,940 ms`** (`_rsc`) | `GET /more?_rsc=...` (`OverdueBanner` + dynamic layout/page SSR) | **< 30 ms** (`0` blocking reqs) | **`88 ms`** (`_rsc`, **`22x` faster**) |
| **`/semesters` soft-nav** | **`3,589 ms`** (1st) / **`2,877 ms`** (2nd) + **10 prefetch `_rsc` requests** | `SemestersPage` N+1 `computeCourseGrade` across all semesters/courses | **< 50 ms** (from Dexie; batched backend `<= 5` queries) | **`84–96 ms`** `_rsc` (**`38x` faster**; static shell, prefetched from `/today`, **`0`** blocking DB wait) |
| **`/brief`, `/projects`, `/focus`, `/trips`, `/routines`, `/dsa` shells** | *(Not visited in baseline HAR; all previously dynamic SSR)* | Dynamic SSR with `OverdueBanner` + per-route Prisma queries | **< 50 ms** static shells + Dexie | **`68–124 ms`** `_rsc` across all 6 routes (prefetched once; `/dsa` bg `GET /api/dsa/dashboard` takes **`3,289 ms`**, `db;dur=2717` / 7 queries) |
| **Secondary dynamic SSR routes (`/ask`, `/reviews`, `/notes/graph`)** | *(Not visited in baseline HAR)* | Server-rendered secondary routes | Low-hundred-ms SSR | `/ask` **`534 ms`**, `/reviews` **`639 ms`**, `/notes/graph` **`919 ms`** |

*(Live HAR comparison also identified 4 concrete follow-up optimizations: (1) deduplicate `/calendar`'s double-fired `GET /api/academic-calendar` + `POST /api/sync/calendar`, (2) parallelize the 7 sequential queries in `GET /api/dsa/dashboard` (`db;dur=2717 ms`), (3) collapse the 5 sequential `POST /notes` Server Actions in `DocumentLibrary` / PDF viewer, and (4) avoid unauthenticated `307 -> /login` redirects during `sw.js` `APP_SHELL_FILES` precache when `/today` is opened while signed out.)*

---

## 3. Complete Catalog of Identified Problems

### Category A — Render-Blocking UI & Broken Offline-First Shell (`P0`)
1. **`AppLayout` forces dynamic DB query on every route (`src/app/(app)/layout.tsx:10,22-24,42`):**
   - `export const dynamic = "force-dynamic"`, `await cookies()`, and `<OverdueBanner />` (`src/components/layout/overdue-banner.tsx:6-39`) running `prisma.task.count()` on every navigation.
   - `AccentSetter` (`src/components/shared/accent-setter.tsx:20`) fires `getDashboardLayout()` in `useEffect` if `accent_color` cookie is missing.
   - `PageTransition` (`src/components/shared/page-transition.tsx:5-13`) uses `<div key={pathname}>`, forcing full client-tree remounts on every navigation.
2. **`SeedLoadingGate` & `SyncProvider` lifecycle bugs (`src/components/shared/providers.tsx:6-23`, `src/lib/sync/provider.tsx:66-77`, `src/app/layout.tsx:63`):**
   - Checks `db.tasks.count() === 0` to decide whether to block the entire viewport behind a spinner and await `seedAll()`. Users with 0 tasks trigger a blocking seed on **every** full page load.
   - **Pre-login mount bug (verified in HAR):** Because `SyncProvider` wraps `RootLayout` (`src/app/layout.tsx:63`), visiting `/login` runs `init()` once unauthenticated (401 on `/api/sync/seed`) and never re-runs after `login` redirects to `/today`—leaving a fresh device with an unseeded Dexie until a hard refresh! Move `SyncProvider` (or trigger `init()`) on `(app)/layout.tsx` / auth state change.
3. **`TodayPageClient` blocks Dexie data (`src/features/dashboard/components/today-page-client.tsx:128-168,284`):**
   - `if (loading && !serverData)` prevents rendering Dexie tasks, routines, and events until `/api/sync/dashboard` finishes.
4. **`CalendarView` blocks Dexie events (`src/features/calendar/components/calendar-view.tsx:1394-1450,1684`):**
   - `if (loading) return <CalendarSkeleton />` hides local Dexie events/tasks until both `/api/academic-calendar` and `POST /api/sync/calendar` (with Google Calendar HTTP calls) resolve.
5. **Service Worker skips RSC & misses routes (`public/sw.js:18-31,141-150,221`):**
   - Explicitly skips `_rsc`, `RSC: 1`, and `Next-Router-Prefetch: 1`, breaking offline `<Link>` navigation.
   - `APP_SHELL_FILES` omits `/offline.html`, `/dsa`, `/focus`, `/trips`, and `/more`.
6. **Offline Ticket Cache-Key Mismatch Bug (`src/lib/pdf/offline-cache.ts:8-71`):**
   - `NextTripCard` (`src/features/tickets/components/next-trip-card.tsx:26-35`), `TripDetailClient` (`src/features/tickets/components/trip-detail-client.tsx:101-107`), and `FullscreenTicketViewer` (`src/features/tickets/components/fullscreen-ticket-viewer.tsx:51-75`) pass `/api/tickets/${fileId}/file` instead of `fileId` to `isDocumentCached()` / `getCachedDocumentBlobUrl()`, causing constant cache misses and re-downloads.

### Category B — $O(n+1)$ Database Queries & Row-by-Row Loops (`P0` / `P1`)
1. **`SemestersPage` (`src/app/(app)/semesters/page.tsx:29-42`) & `SemesterDetailPage` (`src/app/(app)/semesters/[id]/page.tsx:46-48`):**
   - Call `computeCourseGrade(course)` (`src/features/assessments/lib/queries.ts:27-68`) without `prefetched` in a loop across all courses. Each course fires `assessment.findMany`, `attendanceRecord.findMany`, `getGradingConfig` (up to 3 queries), `getAttendanceMarksConfig` (up to 2 queries), and possible backfill `findFirst`/`create`.
   - `/api/sync/dashboard` (`src/app/api/sync/dashboard/route.ts:229-243`) prefetches assessments/attendance but still invokes `getGradingConfig` / `getAttendanceMarksConfig` per course inside the loop.
2. **Attendance bulk marking:**
   - `bulkMarkAttendance` (`src/features/attendance/lib/actions.ts:216-261`) sequentially runs `upsert` / `findFirst` + `update` per occurrence.
   - `TodayClassesCard.handleMarkAllPresent` (`src/features/attendance/components/today-classes-card.tsx:123-132`) triggers `N` parallel `markAttendance` Server Actions (each running 4–5 DB queries).
3. **Daily Brief class check (`src/features/briefs/lib/generate.ts:128-156`):**
   - `getClassesForDate` runs `await prisma.attendanceRecord.findFirst(...)` inside `for (const occ of occurrences)`.
4. **Notification Scheduler & Engine (`src/features/notifications/lib/scheduler.ts:323-368,686-819`, `engine.ts:213-223,318-452`):**
   - `generateClassEndCandidates` runs `attendanceRecord.findFirst` in a loop over occurrences.
   - `runNotificationScheduler` loops sequentially over `activeUserIds` running all preference & candidate queries per user.
   - `claimNotificationKeys` loops `await tx.sentNotification.create` instead of `createMany`; `dispatchNotifications` claims/releases per candidate sequentially.
5. **Notification Weekly Stats & Preferences (`src/features/notifications/lib/actions.ts:256-287,325-342`):**
   - `getNotificationWeeklyStats` loops over `groupBy` rows running `await prisma.sentNotification.count(...)` per type.
   - `resetToDefaultPreferences` runs sequential `create` loops instead of `createMany`.
6. **Semantic Links (`src/features/notes/lib/semantic-links.ts:147-183,346-375`):**
   - `generateSemanticLinks` loops over `otherNotes` executing `findUnique` + `update`/`create` per match.
   - `regenerateAllLinks` executes `await prisma.noteLink.createMany` inside a nested $O(n^2)$ loop instead of batching all pairs into a single `createMany`.
7. **Document Folders (`src/features/notes/lib/actions-documents.ts:252-262,309-318`):**
   - `getFolderBreadcrumb` and `moveDocumentFolder` walk ancestor folders via sequential `while (currentId) { await prisma.documentFolder.findUnique(...) }`.
8. **Knowledge Graph Traversal (`src/features/knowledge-graph/lib/traversal.ts:39-74,393-478`):**
   - Recursive `hop()` runs `fetchEntity` + `getConnections` sequentially per node; `searchEntitiesForContext` loops sequentially over courses, tasks, notes, and projects.
9. **Vault Import, Wizard, Timetable, Capture, DSA Restore, Trips, GCal, Travel:**
   - `importVaultFiles` (`src/features/notes/lib/actions-import.ts:108-194`): 3 sequential `for` loops (folders, notes, wikilinks).
   - `copyCoursesFromSemesterAction` (`src/features/semesters/lib/wizard-actions.ts:52-72`): sequential `course.create`.
   - `bulkCreateClassSchedulesAction` (`src/features/schedule/lib/timetable-actions.ts:48-61`): sequential `classSchedule.create`.
   - `confirmTimetableImportAction` (`src/features/schedule/lib/timetable-import-actions.ts:66-111`): sequential `course.create` per unmatched course.
   - `convertMeetingActionItemsToTasks` (`src/features/notes/lib/capture-actions.ts:222-246`): sequential `task.create`.
   - `restoreDsaBackup` (`src/features/dsa/lib/backup-actions.ts:322-535`): 5 sequential merge loops doing `findFirst`/`findUnique` + `update`/`create` per record.
   - `saveTripAction` / `updateTripAction` (`src/features/tickets/lib/trip-actions.ts:108-191,245-258`): sequential `tx.event.create` + `tx.tripSegment.create` / `updateMany`.
   - `syncSubscriptionsForAccount` (`src/features/calendar/lib/google-calendar.ts:249-280`): sequential `googleCalendarSubscription.upsert`.
   - `attachTravelMetadataToEventAction` (`src/features/briefs/lib/travel.ts:72-86`): sequential `eventDocument.upsert`.
   - `startFocusSessionAction` (`src/features/focus/lib/actions.ts:206-225`) & `applyWidgetFocusMutation` (`src/features/focus/lib/widget-sync.ts:378-393`): sequential `focusSession.update` over lingering sessions.
   - `/api/cron/daily-diagnostics` (`src/app/api/cron/daily-diagnostics/route.ts:66-78`) & `purgeOldConversationsAllUsers` (`src/features/assistant/lib/persistence.ts:189-199`): sequential per-user loops.
10. **Dexie Client Sync Loops (`src/lib/sync/sync-manager.ts:372-529,644-660`):**
    - `mergeTable` awaits `table.get(row.id)` + `table.put(...)` row-by-row instead of `bulkGet`/`bulkPut`.
    - `pushDirtyRows` sends one `POST /api/sync/write` per dirty record sequentially per table.

### Category C — Multi-API Fan-Outs, Polling & Redundant Same-Request Queries (`P0` / `P1`)
1. **`/today` multi-stage burst:** SSR runs `getUserPrefs` + 7 parallel DB queries + `WeatherTodaySection`; client simultaneously calls `GET /api/sync/dashboard` (14+ DB queries + Google Calendar API) AND `SyncProvider.pullAll()` -> `GET /api/sync/seed` (9 parallel DB queries).
2. **`/calendar` dual mount fetch + dialog fan-out:** Calls `GET /api/academic-calendar` + `POST /api/sync/calendar` (sending full Dexie tasks/events JSON in body, blocking on Google Calendar HTTP); `EventDetailModal` fires 3 parallel Server Actions on click (`getEventTravelMetadataAction`, `getDocumentLibraryChoicesAction`, `getTripByCalendarEventIdAction`); `EventCreationDialog` fires 2 Server Actions on edit open.
3. **`/settings` 12-call mount storm (`src/app/(app)/settings/page.tsx:83-95`):** 6 SSR queries + 5 mounted client components firing 6 additional Server Actions in `useEffect`.
4. **`/notes` redundant fetch, `DocumentLibrary` waterfall & Next.js `<Link>` Prefetch Storm:**
   - `NotesInboxClient` (`src/features/notes/components/NotesInboxClient.tsx:155-160`) re-fetches `fetchInboxNotesAction` (`1,036 ms` in HAR) 220ms after SSR.
   - `DocumentLibrary` (`src/features/notes/components/DocumentLibrary.tsx:140-170`) fires `/api/health/storage` (`1,651 ms`) + 3 sequential `POST /notes` Server Actions (`816 ms` -> `1,011 ms` -> `317 ms` in HAR) on `Files` tab switch; `WikilinkAutocomplete` fetches `/api/notes/graph?q=...` per query.
   - **Link Prefetch Storm (verified in HAR):** Next.js `<Link>` auto-prefetches every visible dynamic route link twice (layout + page `_rsc`): `/notes` fired **28** prefetch requests, `/semesters/[id]` fired **18**, and `/semesters` fired **10**, hammering Cloud Run and `OverdueBanner` / `proxy.ts` (~90–130 ms each) on every page load. Add `prefetch={false}` on list-item links (notes, courses, semesters) or make those routes static client shells.
5. **Global 4-second Focus polling (`src/features/focus/components/focus-provider.tsx:360-375`):** `setInterval(syncNow, 4000)` calls `getActiveFocusSessionAction()` globally whenever an active session has a `sessionId`.
6. **Redundant queries within the same request:**
   - `CourseDetailPage` (`src/app/(app)/courses/[id]/page.tsx:29-41`): `getCourseById` already fetches grading/attendance configs, then page calls `getAttendanceMarksConfig` and `getGradingConfig` again (and `getCourseById` re-fetches the whole `courseInclude` graph on attendance backfill).
   - `DsaDashboardPage` (`src/app/(app)/dsa/page.tsx:9-12`): `getDsaDashboardData` and `getDsaWeeklyTopicTrend` both query `dsaTopic` and `getUserTimezone`.
   - `SemesterDetailPage` (`src/app/(app)/semesters/[id]/page.tsx:30-34`): calls both `getSemesterById(id)` and `getSemesters()`.
   - `SettingsPage`: calls `getNotificationPreferences()` alongside 4 helpers calling `getUserPrefs()`.
   - `buildStateSnapshot` (`src/features/assistant/lib/runner.ts:28-36`): `getCurrentSemester` already includes `courses`, then queries `course.findMany` again; `stream/route.ts` calls `getUserTimezone` twice concurrently.
   - `scheduler.ts`: `generateClassStartCandidates` and `generateClassEndCandidates` run identical `classSchedule` + `academicCalendarEntry` queries; `dispatchNotifications` and `generateAndPersistBrief` re-query `notificationPreference`.
   - `applyWidgetFocusMutation` (`src/features/focus/lib/widget-sync.ts:370-371,162,168`): queries `getFocusSettings` and `getUserTimezone` twice.
   - `createNote` (`src/features/notes/lib/actions.ts:49-53`): runs `noteAttachment.aggregate` on a newly created note ID.

### Category D — Sequential Waterfalls & Heavy Un-Selected Blobs (`P1` / `P2`)
1. **Sequential waterfalls:**
   - `globalSearch` (`src/features/search/lib/queries.ts:30-137`): 4 sequential `findMany` calls instead of `Promise.all`.
   - `generateAndPersistBrief` (`src/features/briefs/lib/generate.ts:185-439`): 4+ sequential DB/API stages.
   - `detectTripConflicts` (`src/features/tickets/lib/conflicts.ts:73-136`): 4 sequential queries.
   - `assistant/tools/read-academic.ts`: sequential timezone $\rightarrow$ semester $\rightarrow$ calendar $\rightarrow$ courses/events chains.
   - `getFocusPageData` (`src/features/focus/lib/queries.ts:159-175`), `resolveTargetDetails` (`focus/lib/actions.ts:67-130`), `resolveWidgetUserId` (`widget-sync.ts:109-122`), `saveTripAction` (`trip-actions.ts:60-81`), `semesters/[id]/{calendar,timetable,setup}`, `getUploadContextOptions` / `createFileAttachment` (`files/lib/actions.ts:39-80`), `getDomains` (`domains/lib/queries.ts:15-25`), `appendAiMessage` (`persistence.ts:124-149`), `daily-diagnostics` cleanup (`route.ts:104-111`), `getRelatedNotes` (`semantic-links.ts:209-241`).
2. **Heavy un-selected / unbounded queries:**
   - `Note` fetched without `select` (pulls `extractedText`, `embedHtml`, `meta`, full `content`): `/api/sync/seed` (`seed/route.ts:39-48`), `getNotes`, `getDocumentLibraryNotes` (`notes/lib/queries.ts:13-63`), `getDocumentNotes`, `searchDocumentNotes` (`actions-documents.ts:41-50,568-635`), `getRelatedNotes`, `getNoteGraphData` (`semantic-links.ts:216-241,389-402`), `/api/notes/[id]/backlinks` (`route.ts:14-28`), `globalSearch` (`search/lib/queries.ts:30-42`), `getCourseById` (`courses/lib/queries.ts:26-27`), `knowledge-graph/lib/traversal.ts` (`84-117,424-432`).
   - `Review` fetched without `select` (pulls large `sections`, `actions`, `metrics` JSON): `getReviews` (`reviews/lib/actions.ts:33-41`), `generateReview` (`reviews/lib/generator.ts:226-241`).
   - `getDsaDueSummary` (`dsa/lib/summary.ts:76-88`), `getDsaRevisionQueue` (`revision-queries.ts:16-28`), and `getDsaReportSourceData` (`report-queries.ts:24-43`) load **all** `DsaProblem` rows and **all** `DsaAttempt` rows into memory.
   - Unbounded `findMany` in `getTasks` / `getOpenTasks` (`tasks/lib/queries.ts`), `getFocusPageData` (`courses`, `assessments`, `tasks`), `generateAndPersistBrief` (`rawTasks`), and `/api/widget/summary` (fetches 30 days of `routineCompletion` to filter `todayStr` in JS + 2 separate event queries).

### Category E — Connection Pool, Sync Protocol Gaps & Auth-Scoping Cleanups (`P0` / `P2`)
1. **`pg.Pool({ max: 5 })` (`src/lib/prisma.ts:78-85`):** Serializes parallel query bursts across cross-region RTT; also `globalForPrisma.prisma` / `pgPool` are only attached to `globalThis` when `NODE_ENV !== "production"`.
2. **Sync protocol gaps:**
   - `/api/sync/seed` (`seed/route.ts:9-12,20`) only applies `?since=` to `tasks` (ignores it for the other 8 tables) and lacks `userId` filtering on `courses`, `routines`, `routineCompletions`, `attendance`, `classSchedules`, `assessments`.
   - `SyncManager` (`sync-manager.ts`) never stores or sends a `lastSyncedAt` cursor, has no deletion tombstones (hard deletes on server stay in Dexie until a full clear), and lacks an `outbox` queue for non-entity writes (e.g. routine completions, attendance).
   - Write bypasses: `CreateTaskDialog`, `EditTaskDialog`, `CreateRoutineDialog`, `EditRoutineDialog`, `FabCluster`, and `TodayClassesCard` write online-only via Server Actions instead of Dexie.
3. **Missing `userId` scoping on reads:** `getCalendarEvents` (`calendar/lib/queries.ts:22-33`), `getUploadContextOptions` / `getFileAttachments` (`files/lib/actions.ts:39-47,198-201`), `getAllProjects` / `getAllProjectsForPicker` (`projects/lib/queries.ts:21-30,55-65`), and `getRoutines` (`routines/lib/queries.ts:4-8`). Also `getDsaSummaryTool` (`read-academic.ts:521-529`) caps `problems` at `take: 50` while comparing against `_count.problems`.

---

## 4. Phased Implementation Plan

### Phase 1: Immediate Unblocking & Critical Bug Fixes (Highest Impact, Low Risk)
- **1.1 Remove `AppLayout` SSR DB bottleneck (`src/app/(app)/layout.tsx`, `overdue-banner.tsx`, `accent-setter.tsx`, `page-transition.tsx`):**
  - Remove `export const dynamic = "force-dynamic"` from `AppLayout` (or keep layout DB-free) and convert `OverdueBanner` into a client component reading `useOpenTasks()` from Dexie (`0` DB queries per navigation).
  - Persist `accent_color` in `localStorage` + cookie on save so `AccentSetter` avoids `getDashboardLayout()` Server Action calls on mount.
  - Remove `key={pathname}` remount wrapper in `PageTransition` if not needed for animation.
- **1.2 Stop blocking UI on Dexie-backed routes & fix `SyncProvider` login lifecycle:**
  - Move `SyncProvider` initialization into `(app)` (or re-trigger on auth session change) so signing in from `/login` actually triggers initial sync instead of failing pre-login at `RootLayout` mount.
  - `SeedLoadingGate` / `SyncProvider` (`providers.tsx`, `provider.tsx`): Replace `taskCount === 0` check with a `syncMeta.initialSeedDone` flag in Dexie/localStorage; never block `{children}` behind a fullscreen spinner when local DB is initialized (or during first background seed—render app shell + subtle syncing pill).
  - `TodayPageClient` (`today-page-client.tsx`): Remove `if (loading && !serverData)` gate so Dexie tasks, routines, and deadlines render immediately on mount while `/api/sync/dashboard` hydrates classes/grades asynchronously.
  - `CalendarView` (`calendar-view.tsx`): Remove `if (loading) return <CalendarSkeleton />` when `hasExternalSource` is true so Dexie events/tasks render immediately while server/Google events merge in asynchronously.
  - `NotesInboxClient` (`NotesInboxClient.tsx`): Skip the mount `useEffect` fetch when `filter === "all" && search === ""` and `initialNotes` was provided.
  - Add `prefetch={false}` on dynamic list `<Link>` items (notes list, semesters list, courses list) so Next.js stops firing 10–28 `_rsc` prefetch requests per page view.
- **1.3 Fix Offline Ticket Cache Key Bug (`next-trip-card.tsx`, `trip-detail-client.tsx`, `fullscreen-ticket-viewer.tsx`):**
  - Pass `fileId` (not `/api/tickets/${fileId}/file`) to `isDocumentCached()` and `getCachedDocumentBlobUrl()`.
- **1.4 Raise `pg.Pool` limit & add instrumentation:**
  - Increase `pg.Pool` `max` from `5` to `15` (safe for Cloud Run `max-instances=2` $\times 15 = 30$ max connections against Supabase pooler) and attach `globalForPrisma.pgPool` / `prisma` unconditionally to prevent duplicate pools on module re-evaluation.
  - Wire `requestContextStorage` (`src/lib/instrumentation/request-context.ts`) in `/api/sync/*` and key routes to verify query counts before/after Phase 2.

### Phase 2: Eliminate All $O(n+1)$ Queries, Waterfalls & Heavy Payloads
- **2.1 Batch GPA / Grading / Attendance:**
  - Create a batch helper `computeCoursesGradesBatch(courses, { semesterIds })` in `src/features/assessments/lib/queries.ts` that fetches `assessment`, `attendanceRecord`, `gradingConfig`, `attendanceMarksConfig`, and `semester.gradingScale` in **5 parallel `findMany` queries total** (regardless of course count).
  - Use it in `SemestersPage`, `SemesterDetailPage`, and `/api/sync/dashboard`.
  - Refactor `bulkMarkAttendance` (`attendance/lib/actions.ts`) and `TodayClassesCard.handleMarkAllPresent` to batch-update in a single Server Action (`$transaction` + batch `upsert` / `updateMany` / `createMany`).
- **2.2 Fix DSA `/today` & Dashboard Over-Fetching:**
  - Rewrite `getDsaDueSummary` (`dsa/lib/summary.ts`) to query only problems due/overdue (`manualNextRevisionDate <= today` or `nextRevisionDate <= today`) with `select` (no `attempts` join needed for count + top 3 overdue!).
- **2.3 Fix Cron, Brief, Notification & Semantic-Link N+1s:**
  - `briefs/lib/generate.ts` (`getClassesForDate`): batch-fetch `attendanceRecord.findMany` for the date once before looping occurrences; merge `locPref` + `getBriefUserConfig` into one query; parallelize independent stages.
  - `notifications/lib/scheduler.ts` & `engine.ts`: batch `attendanceRecord.findMany` in `generateClassEndCandidates`, share `classSchedule` + `academicCalendarEntry` + `notificationPreference` fetches across candidate generators per user, replace `claimNotificationKeys` loop with `createMany({ skipDuplicates: true })`, and batch `resetToDefaultPreferences`.
  - `notifications/lib/actions.ts` (`getNotificationWeeklyStats`): replace per-type `count` loop with a single grouped query or `$queryRaw` conditional `COUNT(*) FILTER (WHERE opened_at IS NOT NULL)`.
  - `semantic-links.ts`: batch `regenerateAllLinks` into one `createMany`, batch `generateSemanticLinks` lookups/upserts, parallelize `getRelatedNotes` outgoing/incoming queries.
  - `actions-documents.ts`: replace `while` ancestor queries in `getFolderBreadcrumb` / `moveDocumentFolder` with a single `documentFolder.findMany({ where: { userId }, select: { id, name, parentId, type, color } })` and in-memory walk.
  - `traversal.ts`: batch entity/link queries per BFS depth level instead of recursive per-node awaits.
  - Wizards, imports, trips, DSA backup restore, GCal sync, focus session cleanup: convert sequential `create` loops to `createMany` / `createManyAndReturn` / `updateMany` inside `$transaction`.
- **2.4 Add `select` Projections, Parallelize Waterfalls, Stop 4s Focus Polling:**
  - Add strict `select` projections (excluding `extractedText`, `embedHtml`, `meta` on list/graph/search views; excluding `Review.sections`/`actions`/`metrics` in `getReviews` & `generateReview`).
  - Parallelize `globalSearch` (4 queries $\rightarrow$ `Promise.all`), `detectTripConflicts`, `getFocusPageData`, `buildStateSnapshot`, `assistant/tools/read-academic.ts`, `SettingsPage` (consolidate 6 mount actions into 1 batched settings payload or SSR props).
  - Deduplicate `CourseDetailPage` (reuse configs already loaded by `getCourseById`) and `DsaDashboardPage` (share `topics` + `timezone`).
  - Replace `FocusProvider` global 4-second `setInterval` polling with Supabase Realtime on `focus_sessions` + visibility/focus-only sync (or 30–60s fallback).
  - Add missing `ownerWhere(userId)` filters to `calendar/lib/queries.ts`, `files/lib/actions.ts`, `projects/lib/queries.ts`, and `routines/lib/queries.ts`.

### Phase 3: True Delta Sync & Batched Outbox Queue in Dexie
- **3.1 Upgrade `SyncDatabase` (`src/lib/sync/db.ts` -> Dexie `version(4)`):**
  - Add `syncMeta` table (`key`, `value` — storing `lastSyncedAt`, `initialSeedDone`, `schemaVersion`).
  - Add `outbox` table (`id`, `table`, `action`, `payload`, `createdAt`, `retries`) so mutations (including routine completions and offline attendance marks) queue reliably in order.
  - Replace `mergeTable` row-by-row `get`/`put` loop with `bulkGet` + `bulkPut` + `bulkDelete` inside `db.transaction("rw", ...)`.
  - Call `navigator.storage.persist()` on boot to protect IndexedDB from browser eviction on mobile/desktop.
- **3.2 Build Incremental `GET /api/sync/delta?since=<ISO>` & Batched `POST /api/sync/push`:**
  - Replace full-dump `/api/sync/seed` pulls with `since`-filtered incremental queries across **all** synced tables (enforcing `ownerWhere(userId)` on every table and stripping `extractedText` / `embedHtml` from bulk sync—load full note body/extracted text lazily only when opening `/notes/[id]`).
  - Add lightweight deletion tracking (additive `SyncTombstone` table or `deletedAt` nullable column per `AGENTS.md` additive-only rule) so server deletes propagate to other devices cleanly during delta sync.
  - Batch `pushDirtyRows` into a single `POST /api/sync/push` request (1 cross-region RTT for N mutations instead of N requests).
- **3.3 Unify All Write Paths Through Dexie:**
  - Switch `CreateTaskDialog`, `EditTaskDialog`, `CreateRoutineDialog`, `EditRoutineDialog`, `FabCluster`, `RoutineList` completions, and `TodayClassesCard` attendance marking to write to Dexie + `outbox` first (instant UI), then trigger background `syncManager.flushOutbox()`.

### Phase 4: Expand Dexie to Remaining Modules & Make `(app)` Shell Offline-Ready
- **4.1 Add Local Read-Model Tables in Dexie:**
  - `semesters`, `gradingConfigs`, `attendanceMarksConfigs`, `academicCalendarEntries`, `projects`, `milestones`, `dsaTopics`, `dsaProblems`, `dsaSettings`, `focusSessions`, `focusSettings`, `dailyBriefs`, `trips`, `tripSegments`, `userPrefs`, and cached Google Calendar events.
- **4.2 Local-First Page Rendering (Zero SSR DB Dependency on Core Tabs):**
  - Convert `/today`, `/tasks`, `/calendar`, `/notes`, `/routines`, `/semesters`, `/semesters/[id]`, `/courses/[id]`, `/dsa`, `/focus`, `/brief`, `/projects`, and `/trips` to read from Dexie via `useLiveQuery` immediately (`0ms`), computing SGPA/CGPA, class occurrences (`generateOccurrences`), DSA due counts, and calendar merges locally on the client, with async background delta sync updating UI reactively.
  - Remove `revalidate = 0` DB blocks on those pages so Next.js client navigation never stalls on cross-region Postgres.
- **4.3 Service Worker & App Shell Offline Completeness (`public/sw.js`):**
  - Ensure `/offline.html` and all main routes (`/today`, `/tasks`, `/calendar`, `/notes`, `/routines`, `/dsa`, `/focus`, `/semesters`, `/brief`, `/trips`, `/more`, `/settings`) are cached cleanly, and verify offline `<Link>` navigation works smoothly without hitting `RouteErrorState` when offline.

### Phase 5: Verification & Before/After Comparison
1. Run `npm run test:ci` (`tsc --noEmit && npm run lint && vitest run`) and `npx tsx scripts/bundle-budget.ts`, adding unit tests for:
   - Dexie `v3 -> v4` upgrade & data preservation (`dexie-migration.test.ts`).
   - Delta sync (`since` cursor + tombstones + dirty-row preservation).
   - Batched `computeCoursesGradesBatch`, `getDsaDueSummary`, and `outbox` flush.
   - Ticket offline cache keying (`fileId`).
2. Run `npm run build` and verify `.next/prerender-manifest.json` + bundle sizes stay under budget.
3. Re-measure live `/api/health/db`, Chrome DevTools network counts/load timings, and airplane-mode navigation, and fill in the **"Actual After"** column in **Section 2.3**.

---

## 5. Phase-by-Phase Progress & Measured Speed Delta

### Phase 1 Completed — Unblocking UI, `AppLayout`, Prefetch Storm & Pool Sizing

**Verification Gates:**
- `NODE_OPTIONS='--max-old-space-size=4096' npx tsc --noEmit`: **Passed** (`0` errors)
- `npm run lint`: **Passed** (`0` errors)
- `npm test`: **Passed** (`102` test files / `487` tests in `8.43s`)
- `npm run build` + `npx tsx scripts/bundle-budget.ts`: **Passed** (`556.7 kB` root main + polyfill JS, within `220 kB` tab budget)

**Measured Architectural & Speed Delta vs. Baseline (`0995775` / Live HAR):**

| Area / Metric | Baseline (Before Phase 1) | After Phase 1 |
| --- | --- | --- |
| **Prerendered `(app)` static routes (`.next/prerender-manifest.json`)** | `0 / 38` | **`2 / 38`** (`/more` [was `1,940 ms` SSR in HAR] & `/routines` now `○ (Static)`) |
| **`AppLayout` SSR DB queries per navigation** | `1` (`OverdueBanner` `task.count` + `cookies()`) + `936 ms` `AccentSetter` Server Action | **`0` DB queries** (client Dexie `OverdueBanner` + `localStorage`-cached `AccentSetter`, no `force-dynamic`, no `PageTransition` remount) |
| **`SyncProvider` post-login seed & loading gate** | Mounted pre-login on `/login` (never re-seeded after login); blocked whole UI when `taskCount === 0` | Initializes on entering `(app)` routes after login; non-blocking (`isReady: true`) with `acc_initial_seed_done_v1` flag |
| **`/today` client render gate (`TodayPageClient`)** | Blocked `<TodayDashboard>` behind skeleton until `/api/sync/dashboard` (`3,007 ms` in HAR) returned | Renders Dexie tasks, routines & events immediately while `/api/sync/dashboard` hydrates asynchronously |
| **`/calendar` client render gate (`CalendarView`)** | Blocked `<CalendarSkeleton />` until `/api/academic-calendar` (`1,578 ms`) + `POST /api/sync/calendar` (`2,497 ms`) finished | Renders Dexie tasks & events immediately (`hasExternalSource`) while server/Google events merge in background |
| **`/notes` mount re-fetch (`NotesInboxClient`)** | Re-fetched `fetchInboxNotesAction` (`1,036 ms` in HAR) 220ms after SSR | Skips redundant initial mount fetch when default SSR `initialNotes` are present |
| **Automatic `<Link>` prefetch storm** | `/notes`: `28` `_rsc`, `/semesters`: `10` `_rsc`, `/semesters/[id]`: `18` `_rsc` | **`0`** list-item prefetches (`prefetch={false}` on list rows) |
| **Offline ticket Cache Storage key** | Missed cache in `NextTripCard`, `TripDetailClient`, `FullscreenTicketViewer` (`fileUrl` vs `fileId`) | Keyed strictly by `fileId` (`/offline-doc/${fileId}`) |
| **Postgres pool & sync timing observability** | `pg.Pool({ max: 5 })` (dev-only global cache); no `Server-Timing` on `/api/sync/*` | `pg.Pool({ max: 15 })` cached globally; `Server-Timing` + stdout JSON logs on `/api/sync/{seed,dashboard,calendar}` |


### Phase 2 Completed — Eliminating $O(n+1)$ Queries, Multi-API Waterfalls, Payload Bloat & Scoping Gaps

**Verification Gates:**
- `NODE_OPTIONS='--max-old-space-size=4096' npx tsc --noEmit`: **Passed** (`0` errors)
- `npm run lint`: **Passed** (`0` errors)
- `npm test`: **Passed** (`105` test files / `495` tests in `7.68s`, including new unit tests in `batch-grades.test.ts`, `due-summary-query.test.ts`, and `batch-mark.test.ts`)
- `npm run build` + `npx tsx scripts/bundle-budget.ts`: **Passed** (compiled in `9.3s`, TS in `38.3s`, static pages `27/27`, bundle budget passed)

**Measured Architectural & Query Delta vs. Phase 1:**

| Area / Route | Before Phase 2 | After Phase 2 |
| --- | --- | --- |
| **CGPA / SGPA grade calculation** (`/semesters`, `/semesters/[id]`, `/api/sync/dashboard`, `/today`) | `computeCourseGrade` per-course loop (`~4-5 * C` queries; `16-30+` sequential round-trips) | `computeCoursesGradesBatch` (`<= 5` parallel queries total for all courses; skips prefetched assessments/attendance) |
| **DSA due summary on `/today`** (`getDsaDueSummary`) | Loaded full DSA problem bank + entire attempt history | Indexed date-bounded query (`manualNextRevisionDate <= today` OR `nextRevisionDate <= today`) + single `findFirst` active check |
| **"Mark All Present" on `/today`** (`TodayClassesCard` + `attendance/lib/actions.ts`) | `N` separate `markAttendance` Server Actions (`N * 3-4` queries) | `markTodayAttendanceBatch` (`1` action, `1` ownership query + `1` `prisma.$transaction`), and `bulkMarkAttendance` batched into `1` `$transaction` |
| **Daily Brief & Notification Scheduler** (`briefs/lib/generate.ts`, `notifications/lib/{scheduler,engine,actions}.ts`) | Per-class `attendanceRecord.findFirst` loops, sequential config lookups, sequential `sentNotification.create` & preference loops | Single batched `attendanceRecord.findMany`, parallel config/academic lookups, `createMany` notification claiming & `groupBy` weekly stats |
| **Settings mount waterfall (`/settings`)** | `5` client `useEffect` Server Action POSTs firing post-hydration (`AIProviderSettings`, `GoogleCalendarSettings`, `WidgetAccessSettings`, `NotificationWeeklyStats`) | Pre-loaded in `SettingsPage` `Promise.all(...)` via initial props (`0` redundant mount POSTs) |
| **Course detail deduplication (`/courses/[id]`)** | Re-queried `getAttendanceMarksConfig` & `getGradingConfig` despite `getCourseById` already loading both | Resolved directly from prefetched `course` & `course.semester` relations (`0` duplicate config queries) |
| **Document / Note / Review / Graph / Search payload trimming** | Full `Note` rows (`extractedText`, `embedHtml`), full `Review` JSON blobs (`sections`, `actions`, `metrics`), sequential search/folder-breadcrumb/graph-traversal loops | `omit: { extractedText: true, embedHtml: true }` on note lists (`notes/lib/queries.ts`, `actions-documents.ts`, `courses/lib/queries.ts`, `backlinks`, `semantic-links.ts`), `select` omitting JSON blobs in `getReviews`, `Promise.all` across `globalSearch`, single-query folder tree breadcrumb, parallelized `traversal.ts` & `semantic-links.ts` batching |
| **Other N+1 & loop batching** | Per-item loops in `wizard-actions.ts`, `timetable-actions.ts`, `timetable-import-actions.ts`, `capture-actions.ts`, `actions-import.ts`, `google-calendar.ts`, `travel.ts`, `trip-actions.ts`, `dsa/lib/backup-actions.ts`, `focus/lib/{actions,widget-sync}.ts`, `assistant/lib/persistence.ts`, `daily-diagnostics/route.ts`, `conflicts.ts` | Replaced with `createMany`, `createManyAndReturn`, `Promise.all`, pre-fetched Sets/Maps, and bounded cron concurrency (`BATCH_SIZE = 5`) |
| **Document Library `/api/health/storage` & Focus polling** | `/api/health/storage` S3 `HeadBucket` ping on every Files mount (`~3,795 ms` tab switch in HAR); Focus polling every `4s` (`setInterval(4000)`) | `sessionStorage` 5-min TTL cache + 300ms defer on storage health; Focus synced on visibility/focus regain + `30s` fallback |
| **Tenant isolation (`ownerWhere`) & widget summary** | Unscoped queries in `calendar/lib/queries.ts`, `files/lib/actions.ts`, `projects/lib/queries.ts`, `routines/lib/queries.ts`; 30-day completion scan + 2 event queries in `/api/widget/summary` | Added `ownerWhere(userId)` across all 4 query modules; exact-day `routineCompletion` query + single merged `event.findMany` in `/api/widget/summary` |

### Phase 3 Completed — Delta Sync, Transactional `bulkPut`, Durable Outbox & Unified Local-First Writes

**Verification Gates:**
- `npx prisma generate`: **Passed** (`SyncTombstone` generated locally without touching DB)
- `NODE_OPTIONS='--max-old-space-size=4096' npx tsc --noEmit`: **Passed** (`0` errors)
- `npm run lint`: **Passed** (`0` errors)
- `npm test`: **Passed** (`106` test files / `497` tests in `8.79s`, including updated `dexie-migration.test.ts` and new `delta-and-outbox.test.ts`)
- `npm run build` + `npx tsx scripts/bundle-budget.ts`: **Passed** (compiled in `10.3s`, TS in `34.9s`, static pages `29/29`, bundle budget passed)

**Measured Architectural & Sync Delta vs. Phase 2:**

| Area / Capability | Before Phase 3 | After Phase 3 |
| --- | --- | --- |
| **Dexie schema & persistence (`db.ts`, `provider.tsx`)** | `version(3)` (`9` tables, no cursor table, no durable outbox, no `storage.persist()`) | `version(4)` adding `syncMeta` + `outbox` stores (`&clientMutationId`, coalescing by `(table, recordId)`), plus `navigator.storage.persist()` |
| **Incremental delta pull (`SyncManager.pullAll`, `/api/sync/delta`)** | Re-downloaded full seed from `/api/sync/seed` without cursor or deletion tombstones | Queries `GET /api/sync/delta?since=<lastDeltaCursor>`, filters server tables by `updatedAt`/`createdAt`/`completedAt >= since`, adds additive `SyncTombstone` deletion tracking (`try/catch` safe pre-migration), scopes all synced tables with `ownerWhere(userId)`, omits `notes.{extractedText,embedHtml}` |
| **Dexie merge throughput (`SyncManager.mergeTable`)** | Sequential per-row `await table.get(id)` + `await table.put(row)` loop (`O(2N)` IDB transactions) | Single `db.transaction("rw", table, ...)` using `bulkGet(ids)` + `bulkPut(rowsToPut)` |
| **Batched outbox push (`/api/sync/push`, `flushOutbox`)** | Sequential per-row `POST /api/sync/write` loops (`1` HTTP request per dirty record) | Unified `outbox` flushed via single batched `POST /api/sync/push` (`up to 100` mutations/request across `tasks`, `courses`, `notes`, `routines`, `events`, `routineCompletions`, `attendance`) |
| **Bypassed UI write paths** | `CreateTaskDialog`, `EditTaskDialog`, `CreateRoutineDialog`, `EditRoutineDialog`, `FabCluster`, `RoutineList` completions, and `TodayClassesCard` attendance blocked offline or called Server Actions directly | Routed through Dexie + `enqueueOutboxMutation()` (`0 ms` local UI updates + offline durability; `TodayClassesCard` queues offline via `markAttendanceBatchOffline`) |

### Phase 4 Completed — Full Local-First Module Coverage, Client Read Models & Static App Shell

**Verification Gates:**
- `NODE_OPTIONS='--max-old-space-size=4096' npx tsc --noEmit`: **Passed** (`0` errors)
- `npm run lint`: **Passed** (`0` errors)
- `npm test`: **Passed** (`106` test files / `497` tests in `8.64s`, including updated `dexie-migration.test.ts` and `service-worker-routes.test.ts`)
- `npm run build` + `npx tsx scripts/bundle-budget.ts`: **Passed** (compiled in `9.7s`, TS in `38.7s`, static pages `40/40` in `853ms`, root JS bundle `556.7 kB` across `8` chunks, bundle budget passed)

**Measured Architectural & Build Delta vs. Phase 3:**

| Area / Metric | Before Phase 4 (Phase 3) | After Phase 4 |
| --- | --- | --- |
| **Prerendered static routes (`.next/prerender-manifest.json`)** | `2 / 38` `(app)` routes (`/more`, `/routines`) | **`12 / 38`** `(app)` routes (`15` prerendered total: `/`, `/_global-error`, `/_not-found`, `/brief`, `/calendar`, `/dsa`, `/focus`, `/more`, `/notes`, `/projects`, `/routines`, `/semesters`, `/tasks`, `/today`, `/trips`) + `0` blocking SSR DB queries on `/semesters/[id]` & `/courses/[id]` |
| **Dexie schema (`db.ts`, `server-sync.ts`, `sync-manager.ts`)** | `9` synced tables + `syncMeta` + `outbox` (`v4`) | `version(5)` adding **16 read-model tables** (`semesters`, `gradingConfigs`, `attendanceMarksConfigs`, `academicCalendarEntries`, `projects`, `milestones`, `dsaTopics`, `dsaProblems`, `dsaSettings`, `focusSessions`, `focusSettings`, `dailyBriefs`, `trips`, `tripSegments`, `userPrefs`, `googleCalendarEvents`) hydrated cleanly via `/api/sync/seed` & `/api/sync/delta` |
| **Client-side pure read hooks (`src/lib/sync/read-hooks.ts`)** | Only tasks/notes/routines/events/attendance read locally | Full Dexie `useLiveQuery` read hooks with client-side SGPA/CGPA (`grade-math.ts`), DSA dashboard (`dashboard-pure.ts`), Focus analytics (`analytics-pure.ts`), Daily Brief (`payload-v2.ts`), and Trips computations |
| **Core `(app)` routes offline-first (`0` SSR DB wait)** | Most routes blocked SSR on `prisma` queries | `/today`, `/tasks`, `/calendar`, `/notes`, `/semesters`, `/semesters/[id]`, `/courses/[id]`, `/projects`, `/focus`, `/brief`, `/trips`, and `/dsa` render immediately from Dexie while background endpoints (`/api/sync/dashboard`, `/api/sync/calendar`, `/api/dsa/dashboard`) refresh async |
| **Service Worker shell completeness (`public/sw.js`)** | `app-shell-v2` omitted `/dsa`, `/focus`, `/trips`, `/more`, `/offline.html` cache alignment | Bumped to `app-shell-v3`; precaches all core app routes + `/offline.html` + `/pdfjs/pdf.worker.min.mjs` |

---

### Phase 5 Final Verification & Before/After Summary

| Metric / Capability | Initial Baseline (`0995775`) | Final Verified Build (Post-Phase 4) |
| --- | --- | --- |
| **Vitest Suite** | `102` files / `486` tests (`8.11s`) | **`106` files / `497` tests (`8.64s`)** (`tsc`: `0` errors, `lint`: `0` errors) |
| **Prerendered `(app)` routes** | `0 / 38` | **`12 / 38`** static HTML shells (`15` prerendered routes total) |
| **Core `(app)` routes with `0` blocking SSR DB queries** | `0` | **`14` core routes** (`/today`, `/tasks`, `/calendar`, `/notes`, `/semesters`, `/semesters/[id]`, `/courses/[id]`, `/projects`, `/focus`, `/brief`, `/trips`, `/dsa`, `/routines`, `/more`) |
| **Root Main + Polyfill JS** | `556.7 kB` | **`556.7 kB`** (`0 kB` regression; bundle budget passed) |
| **Dexie Local Stores** | `9` tables (`v3`, per-row `get`/`put`) | **`27` tables** (`v5`: `9` core + `syncMeta` + `outbox` + `16` read models; transactional `bulkGet`/`bulkPut` + cursor delta sync) |
| **N+1 & Pool Bottlenecks** | `pg.Pool max: 5`, N+1 grade/attendance/notification/semantic-link/backup loops, `4s` Focus polling, `5` `/settings` mount waterfalls | **`pg.Pool max: 15`**, `<= 5`-query batched grades (`computeCoursesGradesBatch`), `markTodayAttendanceBatch`, parallelized queries, `omit` heavy note/review blobs, `30s` Focus fallback, `0` `/settings` mount waterfalls |
| **Live Production HAR Re-check** | Captured (`0995775`, `175` reqs, `1.4–3.6s` tab RSC waits + `5.0s` login + `2.3s` `POST /today`) | **Deployed (`0fd4922`, rev `dashboard-management-00051-qac`)**: `POST /login` `1,153 ms` (**4.4x faster**), `/today` `onContentLoad` **`188 ms`**, core tab RSCs **`64–124 ms`** (**4x–38x faster**, `0` SSR DB waits), `POST /today` & `AccentSetter` **eliminated** |
