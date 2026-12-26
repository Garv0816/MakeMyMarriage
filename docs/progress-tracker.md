# Development progress

## Latest acceptance run

Phases 2–4 passed the isolated development gate. The backend runner passed 20 tests. The Edge health suite passed one test, including a refresh through the proxy. The combined isolated suite completed all 17 scenario groups in order (7 authentication, 3 onboarding and 7 team/dashboard groups). The production bundle, lint and formatting checks passed. A deliberate emulator build was rejected. Live provider validation is still required.

Run `npm.cmd run test:isolated` from the nested project after installing the temporary test tools described in README.md. The runner starts dedicated local services, uses synthetic data and tears them down. Phase 5 has not started.

## Phase 1 — Foundation

- [x] Inspect Git, npm workspaces and installed software
- [x] Configure React, Vite, Tailwind, shadcn/ui, Redux and RTK Query
- [x] Verify Express, middleware, health endpoint and Mongoose configuration
- [x] Verify lint, formatting, build, 12 backend tests and one browser test
- [x] Verify the local server environment loads and both Git checkouts ignore server/.env
- [x] Verify HTTP-only health on ports 4000 and 5173 and refresh in Edge (HTTP 200)
- [x] Verify the live Atlas ping on mmm_master, restart with MongoDB enabled, confirm both HTTP 200 responses and Edge refresh
- [x] Receive approval for Phase 2

## Phase 2 — Authentication and profiles

- [x] Implement Google and phone sign-in, both directions of account linking, verified organizer access, persistent sessions and logout
- [x] Implement the four /api/v1/me operations, revision checks, profile editing, ownership checks and deletion recovery
- [x] Apply the supplied organizer artwork and sign-in design to login and registration
- [x] Test protected routes and zero, one and multiple active membership destinations with disposable records
- [x] Pass 20 backend tests and the Edge authentication suite with the Firebase Auth emulator and a local MongoDB replica set
- [x] Accept emulator verification for development using isolated MongoDB and synthetic identities. Complete Phase 3 tests before starting Phase 4.

## Required before launch

- [ ] Use separate Firebase and Atlas projects for staging and production. Configure environment secrets outside Git. Check authorized domains, provider setup, Admin credentials and real token rejection, revocation and expiry.
- [ ] Test live Google sign-in, phone OTP delivery and reCAPTCHA, invalid and expired OTP, both linking directions, duplicate conflicts, session refresh, logout and account removal with designated test identities.
- [ ] Verify production Atlas connectivity, permissions, profile sync, unique indexes, transactions, tenant provisioning, retry and isolation using approved disposable data. Rehearse backups and restoration.
- [ ] Verify production build and deployment reject emulator settings. Recheck role, family and event boundaries with live identities before launch.

## Phase 3 — Wedding onboarding

- [x] Create and Join entry screens, autosaved drafts, profile-based routing and My Weddings
- [x] Verify draft isolation, owner assignment, date-free creation, separate logical databases and usage initialization
- [x] Verify interrupted setup recovery, retry keys, revision conflicts and concurrent ownership
- [ ] Live private S3 cover upload and cleanup verification before launch

## Phase 4 — Dashboard, team and permissions

- [x] Responsive dashboard with real scoped information, disabled-module handling and empty states
- [x] Verified email link matching, seven-day expiry, decline, revocation and concurrent final team slot
- [x] Owner, co-owner, organizer, finance manager and photographer restrictions, event scope and independent export permissions
- [x] Private family grants, aggregate counts, activity and notification filtering, direct URL denial
- [x] Recipient acceptance, ownership limits, owner-only archive, reopening and soft deletion
- [ ] Exercise export and download endpoints when the corresponding modules exist. The current coverage is the reusable access policy.
- [ ] Obtain explicit approval before starting Phase 5

## Decision log

- Retain the intact nested repository and leave the outer checkout untouched.
- Keep GET /api/v1/health as an HTTP process check. Use npm run db:check to verify MongoDB independently.
- Use npm run dev:http for an explicit local preview without MongoDB. Normal startup still stops on a failed configured connection.
- Use the existing health screen and the supplied design tokens. Add business screens in their approved phases.

- Use a shared Google and phone flow for registration and login. Require explicit linking and reject conflicting verified contact details.
- Keep profile access available for verification. Require a matching Firebase phone for organizer access. Check active membership before opening a wedding database.
- Require authentication within five minutes for deletion. Block owners even when their wedding is archived. Resume interrupted deletions on a configured API restart, scoped to the same Firebase project. Retain the historical user ID.
- Phase 3 writes enforce active account status in ownership writes and coordinate those writes with account deletion. Reuse the organizer guard and enforce membership separately.

- The launcher separates development and acceptance data. No live Firebase authentication has been verified. The earlier Atlas result was a connection check.
- Owners manage role assignments. Co-owners with permanent all-event access may issue same-side, lower-role invitations. Owners and co-owners with Manage access act as family delegates for their own side. Joint membership alone never authorizes either private side.
- Invitation links expire in seven days. Team request replay records expire after seven days. The former owner becomes a co-owner after transfer. Settings default to owner-only budget visibility.
- The default zone is Asia/Kolkata. Cover images are optional with a provisional 10 MB limit. Confirm image limits, retention, S3 lifecycle cleanup, exports, recovery and production backups before launch.
