# Ticket Wallet (Phase 11)

## Overview

The Ticket Wallet lets the owner upload a flight, train, or bus ticket PDF (or image), parse it via redacted text + AI, review and confirm every field before saving, add it to the calendar, receive check-in and leave reminders, and view the ticket offline in a bright fullscreen viewer.

## Architecture & Data Flow

1. **Upload & Validation (`POST /api/tickets/upload`, `src/features/tickets/lib/file-validation.ts`):**
   - Validates magic bytes (`PDF`, `PNG`, `JPEG`, `WEBP`), enforces `10 MB` max size, and enforces a DB-backed rate limit (20 uploads per 10 minutes per user).
   - Stores bytes in `TripFile` with `status = "pending"`. Unattached pending files older than 24 hours are purged by `/api/cron/daily-diagnostics`.
2. **PDF Text Extraction & Redaction (`pdf-text.ts`, `redact.ts`):**
   - Extracts text locally using `pdfjs-dist`, reconstructs lines by Y-coordinate, skips terms-and-conditions boilerplate, and caps at 12,000 characters. PDFs with `< 80` readable characters fall back cleanly to manual entry.
   - Redacts emails, query-string URLs, card numbers, phone numbers, and 10+ digit runs (e.g. e-ticket numbers) while preserving 6-char PNRs, flight/train numbers, dates, times, IATA codes, and passenger names.
3. **Consent & AI Parsing (`POST /api/tickets/parse`, `extract.ts`, `consent-actions.ts`):**
   - Requires explicit one-time user consent (`UserDashboardPreference.ticketAiConsentAt` + `ticketAiEnabled`).
   - Uses `chatCompletionJson` with a 45s timeout and untrusted-data prompt framing, followed by deterministic grounding checks against the source text and airport enrichment from `airports.ts` (OurAirports CC0 data).
4. **Review, Conflicts & Transactional Save (`/trips/new`, `conflicts.ts`, `trip-actions.ts`):**
   - Nothing is persisted as a `Trip` until the user confirms on `/trips/new`.
   - Non-blocking conflict detection checks overlapping calendar `Event`s, `exam_period` entries, class occurrences, and attendance impact.
   - `saveTripAction` is idempotent via `(userId, clientRequestId)` and atomically creates `Trip`, `TripSegment`, travel `Event` (without `bookingRef` in title/notes), and attaches `TripFile`.
5. **Offline Viewer & Reminders (`/trips/[id]/ticket`, `scheduler.ts`):**
   - Upcoming trips within 7 days appear on `/today` (`NextTripCard`) and auto-cache `/api/tickets/[id]/file` in Cache Storage (`pinned-documents-v1`).
   - `/trips/[id]/ticket` hides the mobile bottom nav, requests Screen Wake Lock, and renders on a high-contrast white surface with zoom controls.
   - `travel_checkin` and `travel_leave` notifications use `${type}:${segmentId}:${departDate}` dedup keys and respect `ignoreQuietHoursForTravel`.
6. **Deferred Google Calendar Sync:**
   - Outbound travel event sync to Google Calendar is deferred behind `ENABLE_GOOGLE_CALENDAR_TRAVEL_SYNC` (off by default); `TripSegment.calendarEventId` links to the local `Event` for future integration.
