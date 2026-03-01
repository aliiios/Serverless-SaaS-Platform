# Changelog

Full build log — every decision, bug, and lesson learned.

---

## Phase 1 — AWS Infrastructure Setup

### Resources Created

- **IAM Role** — `ssp-lambda-role` with DynamoDB, S3, SES, CloudWatch, and X-Ray permissions
- **DynamoDB** — 4 tables on on-demand capacity: `ssp-projects`, `ssp-tasks`, `ssp-organizations`, `ssp-users`
  - `ssp-tasks` has a GSI on `orgId + createdAt` for cross-project queries
- **Lambda** — 6 functions in Node.js 20.x sharing the same execution role
- **API Gateway** — REST API with Cognito Authorizer (token source: `Authorization` header)
- **Cognito** — User Pool with Hosted UI, OAuth2 authorization code grant, custom `orgId` attribute
- **S3** — 2 private buckets: one for frontend hosting, one for user uploads
- **CloudFront** — Distribution with OAC pointing to frontend S3 bucket
- **SES** — Verified sender email identity

### Design Decisions

- **On-demand DynamoDB** — no capacity planning needed at development scale
- **Shared Lambda IAM role** — simpler to manage; in production, scope per function
- **REST API over HTTP API** — REST supports the Cognito Authorizer and per-method auth
- **CloudFront OAC** — newer and more secure than the legacy Origin Access Identity (OAI)

---

## Phase 2 — Frontend Development

### Files Built

- `index.html` — Landing page with hero section, feature grid, architecture overview, pricing
- `app.html` — Protected SPA with 7 pages: Dashboard, Projects, Tasks, Team, Files, Notifications, Settings
- `callback.html` — Handles Cognito OAuth2 callback, exchanges code for tokens

### Design System

- **Fonts:** Syne (headings) + DM Sans (body)
- **Colors:** Dark ink base (`#0a0a0f`), blue accent (`#4f6ef7`), purple accent (`#7c4ff7`)
- **Effects:** Subtle noise texture overlay, glassmorphism cards, gradient meshes

### App Pages

| Page | Features |
|---|---|
| Dashboard | Stats grid, project table, task chart, activity feed, quick actions |
| Projects | Grid/list toggle, color-coded cards, progress bars, create modal |
| Tasks | Kanban board — drag-and-drop + quick action buttons per column |
| Team | Member cards with role badges and stats |
| Files | Upload zone, file grid with type icons, storage usage bar |
| Notifications | Filtered feed, unread indicators, mark all read |
| Settings | Profile, workspace config, notification preferences, security info |

---

## Phase 3 — Authentication Integration

### OAuth2 Flow

- `callback.html` exchanges the auth code with Cognito `/oauth2/token`
- All tokens stored in `localStorage` — not `sessionStorage` (persists across navigation)
- The `id_token` is stored and used for all API calls
- JWT payload decoded and stored as `ssp_user` object

### Auth Guard

- `app.html` checks `localStorage` on every page load
- If no token or expired → shows login overlay
- Does **not** auto-redirect on load (prevents redirect loops)
- Auto-redirects only on confirmed session expiry

---

## Phase 4 — Bugs Found and Fixed

### Bug 1 — Redirect Loop (app loads for ~3s then back to login)

**Root cause:** API Gateway returned 401 → `apiCall()` called `localStorage.clear()` → tokens deleted → auth guard triggered → back to login → repeat.

**Fix:** Changed 401 handler to return empty data instead of clearing storage and redirecting.

**Lesson:** Never auto-clear tokens on 401. Diagnose first.

---

### Bug 2 — API Always Returns 401

**Root cause:** Frontend was sending `access_token` but API Gateway Cognito Authorizer requires `id_token`.

**Fix:** Changed `initAuth()` to read `ssp_id_token` instead of `ssp_access_token`.

**Lesson:** `id_token` contains user claims (email, orgId). `access_token` is for AWS service calls, not your own API.

---

### Bug 3 — "Invalid request" on Cognito Login Page

**Root cause:** The `redirect_uri` in the login URL had `/callback` but the file was `callback.html`. Cognito requires byte-for-byte match.

**Fix:** Changed Cognito App Client callback URL to include `.html` extension. Updated all frontend login links.

**Lesson:** Cognito redirect_uri matching is case-sensitive and extension-sensitive.

---

### Bug 4 — S3 XML AccessDenied Error on /callback URL

**Root cause:** CloudFront served the S3 error page when the URL had no `.html` extension.

**Fix 1:** Use `.html` extension in the callback URL everywhere.  
**Fix 2:** Added CloudFront custom error pages (403 and 404 → `index.html` with 200 response).

**Lesson:** CloudFront custom error pages are essential for any SPA — without them, S3 serves raw XML errors for any URL that doesn't exactly match a file.

---

### Bug 5 — GET /tasks Fails With 400

**Root cause:** `ssp-get-tasks` Lambda requires `projectId` as a query parameter. Frontend was calling `/tasks` without it.

**Fix:** Changed `loadTasks()` to loop through all projects and call `/tasks?projectId=X` for each one.

**Lesson:** Design DynamoDB access patterns and required parameters before writing the Lambda code.

---

### Bug 6 — `custom:orgId` Always Null in Token

**Root cause:** The `custom:orgId` attribute was set on the Cognito user after their first sign-in. Cognito embeds attribute values into tokens at login time — changing them later has no effect on existing sessions.

**Fix:** Forced a fresh Cognito session via the `/logout` endpoint to destroy the server-side session, then cleared all browser storage and signed in again.

**Lesson:** Always set `custom:orgId` before or during the first sign-in. Or write a post-authentication Lambda trigger to set it automatically.

---

### Bug 7 — Tasks Stuck in To Do Column

**Root cause:** No UI mechanism existed to change task status.

**Fix:** Added two interaction methods:
1. **Quick action buttons** — appear on card hover (`▶ Start`, `✓ Done`, `↩ Reopen`)
2. **HTML5 drag and drop** — drag cards between columns with visual drop zone highlight

---

## Phase 5 — API Completion

| Route | Lambda | DynamoDB Operation |
|---|---|---|
| `GET /projects` | `ssp-get-projects` | Query by `orgId` |
| `POST /projects` | `ssp-create-project` | `PutItem` |
| `GET /tasks?projectId=X` | `ssp-get-tasks` | Query by `projectId` |
| `POST /tasks` | `ssp-create-task` | `PutItem` |
| `PATCH /tasks/{taskId}` | `ssp-patch-task` | `UpdateItem` with `ConditionExpression` |
| `GET /files/upload` | `ssp-get-upload-url` | S3 `getSignedUrl` |

---

## Top 10 Lessons Learned

1. **Always send `id_token` to API Gateway** — not `access_token`
2. **`sessionStorage` doesn't survive CloudFront redirects** — use `localStorage`
3. **Cognito `redirect_uri` must be exact** — even `.html` vs no extension breaks it
4. **Set Cognito custom attributes before first user login** — tokens cache at signin
5. **Never auto-redirect on 401** — diagnose first, only clear tokens on confirmed expiry
6. **DynamoDB requires `projectId` to query tasks** — design access patterns before Lambda
7. **Pre-signed S3 URLs beat Lambda for uploads** — no 6MB limit, no middleman
8. **CloudFront custom error pages are essential** — without them users see raw XML errors
9. **Always invalidate CloudFront after S3 upload** — cache doesn't auto-refresh
10. **`orgId` from JWT only** — never trust `orgId` sent in the request body
