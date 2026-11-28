# Ticket Wallet Audit (Phase 11)

## 1. Existing Travel, Brief & Offline Infrastructure

- **`Event` & `isTravel`** ([prisma/schema.prisma](file:///home/bhawesh/Projects/dashboard-management/prisma/schema.prisma)): `Event` has `isTravel: Boolean?`, `dateTime`, `endTime`, `location`, `notes`, `eventType`, and `eventDocuments: EventDocument[]`.
- **`src/features/briefs/lib/travel.ts`**: Provides `attachTravelMetadataToEventAction` and `getEventTravelMetadataAction`, linking DocumentLibrary `Note` rows to `Event` via `EventDocument`.
- **`src/features/briefs/lib/pin-tickets.ts`**: `selectTravelEventsWithin48Hours` surfaces `isTravel` events in the next 48 hours into Brief v2 (`travel` / `travel_tomorrow`), and `pinTravelDocuments` caches linked documents via `saveDocumentOffline`.
- **`src/lib/pdf/offline-cache.ts`**: Cache Storage helper using `PINNED_DOCUMENTS_CACHE = "pinned-documents-v1"` keyed strictly by `/offline-doc/${fileId}`. `isDocumentCached`, `saveDocumentOffline`, `removeDocumentOffline`, `getCachedDocumentBlobUrl`.

## 2. Dashboard, Manifest Shortcuts, Uploads & Share Handlers

- **`/today`** ([today-dashboard.tsx](file:///home/bhawesh/Projects/dashboard-management/src/features/dashboard/components/today-dashboard.tsx)): Renders top banners (`todayAcademicLines`, `BriefTodayCard`, upcoming semester notice) above `DashboardGrid`. Ideal top slot for the `"Next trip"` card (7 days before departure until last segment arrives).
- **Manifest** ([public/manifest.json](file:///home/bhawesh/Projects/dashboard-management/public/manifest.json)): Currently defines `shortcuts` (`Today`, `Daily Brief`, `Quick Capture`, `DSA Log`) and GET `share_target` at `/capture/share`.
- **Upload & PDF:** `pdfjs-dist` is already installed in `package.json` (`public/pdfjs/`). `UnifiedUploadDialog.tsx` handles S3 uploads for documents; for Ticket Wallet, `TripFile` bytes live directly in Postgres (`Bytes`) via `POST /api/tickets/upload` and `GET /api/tickets/[id]/file` so tickets never depend on external object storage.

## 3. Shared AI Client (Phase 10 V2)

- [src/lib/ai/openrouter.ts](file:///home/bhawesh/Projects/dashboard-management/src/lib/ai/openrouter.ts) already contains Phase 10 V2: `AbortController` timeouts, exponential backoff retries, `chatCompletionJson` with Zod validation + one repair retry, `getFastModel()`, and structured token usage logging. Phase 11 will reuse `chatCompletionJson` directly.

## 4. What We Will Reuse

- `chatCompletionJson` (`src/lib/ai/openrouter.ts`) with `45_000ms` timeout.
- `PINNED_DOCUMENTS_CACHE` helpers (`src/lib/pdf/offline-cache.ts`) keyed by `tripFileId`.
- `pdfjs-dist/legacy/build/pdf.mjs` for server-side PDF text extraction without native canvas.
- `generateOccurrences` (`occurrences.ts`) + `getAcademicEntriesForRange` + `computeAttendanceMetrics` (`calculations.ts`) for non-blocking class/exam/holiday conflict detection on `/trips/new`.
- `src/features/notifications/lib/scheduler.ts` & `engine.ts` for `travel_checkin` and `travel_leave` notifications with dedup keys `${type}:${segmentId}:${departDate}`.

## 5. Airport Dataset Source & License

- **Source & License:** Derived from the public-domain **OurAirports** (`airports.csv`, Public Domain / CC0) and IANA tzdb mapping (`timezones`). Bundled as a compact server-only static table (`src/features/tickets/lib/airports.ts`, < 100 KB) covering major international, Indian, and Nepal/South Asian airports with `{ iata, name, city, country, tz }`.

## 6. Optional Google Calendar Sync Design (Item 16)

- **Design (behind `googleCalendarTravelSync` flag, default off):** Request `https://www.googleapis.com/auth/calendar.events` scope during Google OAuth re-consent, store `googleEventId` on `TripSegment`, attach `extendedProperties.private = { codexdashTripSegmentId: segment.id }` when pushing, and filter out events carrying `extendedProperties.private.codexdashTripSegmentId` during read sync in `google-calendar.ts` so trips are never duplicated. Deferred behind flag unless enabled.
