# MakeMyMarriage

JavaScript npm workspaces. Run all commands from the repository root in VS Code. Tested locally with Node 22.18 and npm 10. Use npm.cmd in Windows PowerShell.

## Local development and testing

Use PowerShell in the nested Git checkout. The first two install commands are only needed on a new machine or after dependencies change.

```powershell
Set-Location D:\garv\makemymarriage\MakeMyMarriage
npm.cmd ci
npm.cmd install --prefix "$env:TEMP\mmm-auth-test-tools" firebase-tools@16.0.1 mongodb-memory-server-core@12.1.0
npm.cmd run dev
```

Open http://localhost:5173/login. Use only fictional identities. Choose Google and add a synthetic account in the emulator or sign in using the prefilled fictional number. Use the code printed by the Auth emulator in the local development terminal. Use separate browser profiles to test two organizers. Close the development process with Ctrl+C. Its replica set and accounts are disposable. A first run needs network access for the MongoDB binary download.

| Environment | Authentication | Database | App ports |
|---|---|---|---|
| npm.cmd run dev | demo-mmm-dev on loopback 9098 | disposable replica set 27185 | 5173 and 4000 |
| npm.cmd run test:isolated | demo-mmm on loopback 9099 | separate disposable replica set 27184 | 5188 and 4188 |
| npm.cmd run dev:configured | Firebase development project | explicit server/.env URI | 5173 and 4000 |
| Production | live Admin credentials and web project | production Atlas from runtime secrets | deployment configuration |

The isolated launchers do not load the workspace .env files. The API uses the real Firebase Admin verification path with the emulator project and synthetic tokens. The normal server refuses emulator authentication. Production skips dotenv, rejects demo projects and rejects alternate authentication providers. Vite rejects emulator builds. For live testing stop the isolated preview first. Use separate projects and designated test accounts. Never point acceptance tests at production.

Run npm.cmd test, npm.cmd run test:isolated, npm.cmd run lint, npm.cmd run format:check and npm.cmd run build. The Edge suite provisions its own local services and tests authorization over HTTP. The optional npm.cmd run test:browser starts the health preview separately, so first free ports 5173 and 4000.

## Structure

- client/src/features/home contains the development page. Add React feature folders here. Redux Toolkit and RTK Query live in client/src/app/store.js. Use api.injectEndpoints per feature. Tailwind and the shadcn alias configuration are prepared. Add individual UI components as needed.
- server/src/app.js configures Express. server/src/server.js starts it. Group each feature in server/src/modules with routes, validation, controller, service and repository as needed. Supertest checks live in server/test.
- server/src/worker.js is an optional BullMQ ping worker only. Set REDIS_URL in server/.env before npm.cmd run worker. No production queues are enabled.
- docs contains the PRD, architecture, database and API designs.

## Integration order

1. Configure Firebase Google and phone sign-in plus MongoDB Atlas for the master user directory. Implement PUT and GET /api/v1/me with verified identity and tests. Use verified phone claims to gate wedding creation.
2. Add wedding drafts, creation, membership and authorization before database resolution. Test cross-wedding access denial and concurrent creation.
3. Build events, parties, invitation links and RSVP as end-to-end slices. Add budget and planning features after the first invitation flow works.
4. Connect private S3 uploads, then Redis/BullMQ jobs and exports. Configure Vercel and Render after local verification.

Copy .env.example into .env inside each workspace only when needed. Never expose server credentials through VITE_ variables. Keep service account files outside Git. Production requires a public VITE_API_BASE_URL ending in /api/v1 and CLIENT_ORIGIN set to the frontend origin. No deployment or external accounts are provisioned.

## Phase 1 backend setup

Use Node 22.18 and npm 10. After installing dependencies, run `npm.cmd start` from the root for the API alone. Check it with `Invoke-RestMethod http://localhost:4000/api/v1/health`. Expect the service name MakeMyMarriage and status ok.

For local overrides, run `Copy-Item server/.env.example server/.env` if the destination does not exist. Restart after editing. Process variables take precedence. Zod validates the active server settings at startup.

| Variable | Setup |
| --- | --- |
| NODE_ENV | development (default), test or production |
| PORT | 4000 by default, between 1 and 65535 |
| CLIENT_ORIGIN | Exact frontend origin without a trailing slash, defaults to http://localhost:5173 |
| LOG_LEVEL | Pino level, defaults to info. Use silent to disable logging. |
| MONGODB_URI | Blank enables credential-free HTTP startup. Supply a MongoDB connection string to enable database access. |
| REDIS_URL | redis:// or rediss:// URL required only to run the optional worker |

For Atlas, allow the API host in network access, create a database user with access to the intended databases and paste the driver URI into server/.env. Percent-encode special characters in credentials. With a URI configured, the API waits for MongoDB before listening and exits on initial connection failure. Startup does not seed collections or create wedding records.

The manager opens mmm_master and shares its pool through Mongoose useDb. Call app.locals.database.master() for directory access. Future services must authorize the wedding ID before calling await app.locals.database.resolveWedding(id) with a 24-character hexadecimal ObjectId string. The directory repository reads weddings.dbName for non-deleted records on each lookup. Use unique names such as mmm_001 with lowercase letters, digits and underscores after mmm_. The master name is reserved. Bind models to the returned connection. No HTTP route exposes the resolver.

Express 5 forwards rejected async controllers to centralized error handling. Responses use data or error envelopes. Match X-Request-Id to requestId in Pino logs. SIGINT and SIGTERM stop new requests, allow up to ten seconds for active HTTP connections, then close MongoDB.

Run `npm.cmd test` for offline Node and Supertest checks. Database tests substitute the directory and network connection and exercise Mongoose handle caching locally. They do not verify live Atlas credentials or permissions.

## Phase 1 verification on Windows

Use the folder containing both workspaces and the lockfile. On this machine it is the nested checkout.

```powershell
Set-Location D:\garv\makemymarriage\MakeMyMarriage
npm.cmd ci
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
```

Use Node 22.18 and npm 10. Run installation on a fresh checkout or after dependency changes. Edit server/.env locally. Use the Atlas Drivers connection string with the database user and URL-encoded password. Leave the database path as supplied by Atlas. Mongoose selects mmm_master. Never paste secrets into a command, issue or browser configuration.

```powershell
npm.cmd run db:check
npm.cmd run dev:configured
```

The first command opens a connection, pings mmm_master and closes it without creating application data. If Atlas rejects authentication, verify the database user, cluster and password in the local URI. Check Atlas network access for the current client if the connection times out. The API stops on a failed configured connection.

For HTTP-only development with an unavailable Atlas account, run this in a new PowerShell terminal from the same folder. The override lasts for the command and leaves the local file intact.

```powershell
npm.cmd run dev:http
```

Visit http://localhost:5173 and click Check again. In another terminal verify the direct API and Vite proxy. Both should report status ok.

```powershell
(Invoke-RestMethod http://localhost:4000/api/v1/health).data
(Invoke-RestMethod http://localhost:5173/api/v1/health).data
```

Stop local servers with Ctrl+C before running the checks below. The browser test starts and stops its own servers on ports 4000 and 5173 with MongoDB disabled. It uses Microsoft Edge by default. Set BROWSER_CHANNEL to chrome if using installed Chrome.

```powershell
npm.cmd run lint
npm.cmd run format:check
npm.cmd test
npm.cmd run test:browser
npm.cmd run build
```

Use npm.cmd run format to apply Prettier. The client uses local Manrope and Cormorant Garamond fonts. Shared UI lives in client/src/components/ui. Add each business module only when its phase is approved.

## Phase 2 setup

Use one Firebase development project for the web app and Admin SDK. In Firebase Console, register a Web app. Enable Google and Phone under Authentication, set the Google support email, authorize the testing domain for sign-in, and add a fictional Indian test phone with a test code in the Phone provider settings. Use an authorized hosted domain for live phone verification. The local emulator suite requires no real SMS.

1. Fill in client/.env using the names from client/.env.example. Copy apiKey, projectId, authDomain and appId from the Firebase web config to the matching VITE_FIREBASE_ variables. Set VITE_FIREBASE_TEST_PHONE to the fictional number including +91. Enter just the ten national digits on screen. Keep the test code out of the repository. Development restricts phone submissions to that number and uses Firebase test verification mode.
2. In server/.env keep MONGODB_URI intact. Add FIREBASE_PROJECT_ID for the same project and set GOOGLE_APPLICATION_CREDENTIALS to the absolute path of its Admin service account JSON outside the repository. Use forward slashes on Windows. Never put this file or its contents in the client. Leave FIREBASE_AUTH_EMULATOR_HOST unset for the normal API.
3. Restart with npm.cmd run dev:configured. Open http://localhost:5173/login or /register. A new Google user must verify a phone before organizer access. Existing phone users should sign in by phone first, then select Link Google Account from /profile. Use the original provider if a credential is already linked. Accounts are never silently merged.
4. Confirm that /profile saves a name, a refresh keeps the session, and signing out blocks /profile. Use a disposable account when testing permanent deletion. A recent login within five minutes is required. Transfer or explicitly delete all owned weddings first.

The API verifies Firebase ID tokens and checks revocation. PUT /api/v1/me reconciles the account, GET reads it, PATCH edits it and DELETE removes it. Supply the quoted ETag in If-Match for edits and deletion. A pending deletion prevents further access until cleanup completes. If interrupted, restore service connectivity and restart the configured API to retry. The organizer routes load real membership and wedding information.

## Onboarding and team management

Open /create for an autosaved setup form. A wedding date is optional. The server provisions the database in two steps. First it reserves the owner's active slot and assigns a private name. Then it initializes collections and atomically publishes the membership, settings, usage and optional budget. Reuse the same Idempotency-Key and unchanged details if setup was interrupted. PATCH and DELETE require the quoted revision via If-Match.

At /weddings select a wedding, open Organizers, create a link and share it privately with the invited user. No email or WhatsApp message is sent automatically. Copy the link at creation. The API stores a digest and the browser clears the fragment. Reopen the original link if the page reloads during sign-in. The recipient needs the matching verified email and verified phone.

Owners manage settings, assignments, access levels, exports, expiry and ownership. A permanent co-owner with all-event access can invite lower roles on their own side within their permissions. Owner and co-owner delegates may release only their own family's records, and only with Manage access. Joint members receive shared information. Event scope and module access remain mandatory. Disabling a module retains its data. Acceptance of ownership makes the previous owner a co-owner. The UI polls the dashboard every 15 seconds and the server rechecks permissions on each request.

The modules beyond Phase 4 are empty navigation destinations. Export and download checks are policy tests only. Private S3 cover upload requires a configured AWS environment, signed upload CORS and verification before launch. The isolated environment never contacts S3. See docs/progress-tracker.md for launch gates.
