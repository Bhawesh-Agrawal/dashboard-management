# PWA & Web Share Target Guide

## Installing the App

- **Android (Chrome):** Open CodexDash in Chrome and tap **Install** in the browser menu or the one-time install banner.
- **iPhone / iPad (Safari):** Tap the Share button and choose **Add to Home Screen**.

## Sharing Links from Other Apps (Web Share Target)

### Android (Chrome Installed PWA)

`public/manifest.json` registers a W3C Web App Manifest `share_target`:

```json
"share_target": {
  "action": "/capture/share",
  "method": "GET",
  "enctype": "application/x-www-form-urlencoded",
  "params": {
    "title": "title",
    "text": "text",
    "url": "url"
  }
}
```

Once CodexDash is installed from Chrome on Android, sharing a YouTube video, Spotify playlist, or article from any app shows **CodexDash** in the Android share sheet:
- Android apps frequently put the URL inside `text` instead of `url`; `/capture/share` scans `url`, `text`, and `title` to extract the first `http(s)` URL and strips safe tracking query parameters (`utm_*`, `fbclid`, `gclid`, `si` on YouTube/Spotify).
- If your session expired, `/login?returnUrl=...` preserves the full `/capture/share?...` query string after signing in.
- Enable **Auto-save shared items immediately** on `/capture/share` if you want one-tap instant saves with an Undo toast.

### iOS / iPadOS (Safari)

iOS PWAs do not support the Web Share Target API (`share_target`). On iPhone/iPad:
1. Copy the link or text in YouTube, Spotify, or Safari.
2. Open CodexDash -> tap **+** (FAB) or **Capture** on `/notes`.
3. Tap **Paste** (or paste into the text box) — CodexDash automatically detects the URL and switches to **Link**.

## Sharing Ticket PDFs & Images (Android + iPhone)

### Android (Chrome Installed PWA)

`public/manifest.json` uses `method: "POST"` and `enctype: "multipart/form-data"` on `/capture/share` with `params.files` accepting PDFs and images (`application/pdf`, `.pdf`, `image/png`, `image/jpeg`, `image/webp`).

When you share a ticket PDF or screenshot to **CodexDash** from Gmail, WhatsApp, or Files:
1. `public/sw.js` intercepts `POST /capture/share` and inspects `formData.getAll("files")`.
2. If a file is present, the service worker uploads it to `POST /api/tickets/upload` and redirects (`303 See Other`) to `/trips/new?fileId=...` for review.
3. If your session expired (`401`), it redirects to `/login?returnUrl=%2Ftrips%2Fnew`.
4. If no file is attached (a text or URL share), it redirects (`303`) to `/capture/share?title=...&text=...&url=...` so link sharing continues to work.

### iPhone / iPad (Safari)

iOS PWAs do not support Web Share Target. On iPhone/iPad:
1. Save the ticket PDF to the **Files** app (or Photos for screenshots).
2. Open CodexDash -> tap **More → Trips & Tickets → Add ticket** (or the **Add ticket** button on `/today`).
3. Tap **Choose file** and pick the PDF or image from Files / Photo Library.
