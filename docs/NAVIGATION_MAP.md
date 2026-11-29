# Navigation Map

Generated for Phase 12 (B5). Every page in `src/app/(app)` with its entry points, back target, primary action, secondary actions, and mobile FAB contents.

## Global Mobile FAB (`FabCluster`)
Available on all main pages (hidden in fullscreen flows like `/trips/[id]/ticket`):
- **Add Task** (natural-language parse or manual form)
- **Quick Note** (capture sheet)

## Page Inventory

| Page | Entry Points | Back Target | Primary Action | Secondary Actions |
|---|---|---|---|---|
| `/today` | Bottom Tab 1, Sidebar, Palette | — | Complete top tasks / view today | Ask about today (`/ask`), Add ticket (`/trips/new`), Open Brief (`/brief`), Setup semester (`/semesters/setup`) |
| `/tasks` | Bottom Tab 2, Sidebar, Palette | — | Create task | Filter by status/course/project, toggle task status |
| `/calendar` | Bottom Tab 3, Sidebar, Palette | — | Add event | Switch month/week/day, sync Google Calendar |
| `/notes` | Bottom Tab 4, Sidebar, Palette | — | Quick capture note | Open Graph (`/notes/graph`), filter notes |
| `/notes/[id]` | `/notes` list, Search, Graph | `/notes` (`backHref`) | Edit note | View backlinks, related notes, delete |
| `/notes/graph` | `/notes`, More, Sidebar, Palette | `/notes` | Explore linked notes | Click node to open `/notes/[id]` |
| `/more` | Bottom Tab 5 | — | Navigate to secondary sections | Sign out |
| `/brief` | `/today` BriefTodayCard, More, Sidebar, Palette | — | Generate/read today's brief | Switch morning/midday/evening |
| `/ask` | `/today` Ask button, Mobile top bar, More, Sidebar, Palette | — | Send prompt to assistant | Switch/new conversation |
| `/semesters` | More, Sidebar, Palette | — | Create semester | Open semester, Setup wizard (`/semesters/setup`) |
| `/semesters/setup` | `/semesters`, `/today` card | `/semesters` (`backHref`) | Complete semester wizard | Cancel |
| `/semesters/[id]` | `/semesters` | `/semesters` (`backHref`) | Add course | Set active, Timetable, Academic Calendar |
| `/semesters/[id]/calendar` | `/semesters/[id]`, `/today` card | `/semesters/[id]` (`backHref`) | Import/edit academic calendar | — |
| `/semesters/[id]/timetable` | `/semesters/[id]`, `/today` card | `/semesters/[id]` (`backHref`) | Import/edit timetable | — |
| `/courses/[id]` | `/semesters/[id]` | `/semesters/[course.semesterId]` (`backHref`) | Log attendance / add assessment | Edit course |
| `/dsa` | More, Sidebar, Palette | — | Log DSA session / solve | Problems, Revision, Contests, Topics, Report, Settings |
| `/dsa/problems` | `/dsa` sub-nav | `/dsa` | Add single problem / import CSV | Filter, open `/dsa/problems/[id]` |
| `/dsa/problems/[id]` | `/dsa/problems` | `/dsa/problems` (`backHref`) | Log attempt | Update status/notes |
| `/dsa/revision` | `/dsa` sub-nav | `/dsa` | Review due problems | — |
| `/dsa/contests` | `/dsa` sub-nav | `/dsa` | Log contest | — |
| `/dsa/topics` | `/dsa` sub-nav | `/dsa` | Inspect topic mastery | — |
| `/dsa/log` | `/dsa` sub-nav | `/dsa` | View session log | — |
| `/dsa/report` | `/dsa` sub-nav | `/dsa` | View analytics report | — |
| `/dsa/settings` | `/dsa` sub-nav | `/dsa` | Update DSA targets | — |
| `/reviews` | More, Sidebar, Palette | — | Generate/open review | Open `/reviews/[id]` |
| `/reviews/[id]` | `/reviews` | `/reviews` (`backHref`) | Read review | — |
| `/projects` | More, Sidebar, Palette | — | Create project | Open `/projects/[id]` |
| `/projects/[id]` | `/projects` | `/projects` (`backHref`) | Add task / edit project | — |
| `/routines` | More, Sidebar, Palette | — | Create/complete routine | Edit routine |
| `/trips` | `/today` NextTripCard, More, Sidebar, Palette | — | Add ticket (`/trips/new`) | Open `/trips/[id]`, Open fullscreen ticket |
| `/trips/new` | `/trips`, `/today`, Web Share Target | `/trips` (`backHref`) | Confirm & Save Trip | Upload PDF/image, Discard (`/trips`) |
| `/trips/[id]` | `/trips`, `/today` NextTripCard | `/trips` (`backHref`) | Open fullscreen ticket (`/trips/[id]/ticket`) | Cancel/delete trip |
| `/trips/[id]/ticket` | `/trips/[id]`, `/today` NextTripCard | `/trips/[id]` (fullscreen close) | View offline ticket / wake lock | — |
| `/trips/next` | PWA manifest shortcut | Redirects to `/trips/[id]/ticket` or `/trips` | — | — |
| `/capture/share` | Web Share Target | `/notes` | Save shared capture | — |
| `/search` | More, Sidebar, Palette | — | Search across workspace | Open matched item |
| `/settings` | More, Sidebar, Palette | — | Save settings | Timezone, Weather, AI provider, Sync |
