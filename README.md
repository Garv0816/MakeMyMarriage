# MakeMyMarriage

JavaScript npm workspaces. Run all commands from the repository root in VS Code. Tested locally with Node 22.18 and npm 10. Use npm.cmd in Windows PowerShell.

## Local start

1. On a fresh clone run **npm.cmd ci**. Skip this when dependencies are installed.
2. Run **npm.cmd run dev**. Browse to http://localhost:5173 and look for "Express API connected". The API alone is at http://localhost:4000/api/v1/health.
3. Stop both processes with Ctrl+C. Run **npm.cmd test** and **npm.cmd run build** before committing.

Neither a database nor credentials are needed for this health screen. The health endpoint checks the HTTP process only. If a port is busy, close the previous dev task first. Keep the Vite proxy in client/vite.config.js aligned with the API port.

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
