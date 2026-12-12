# Banksia Learning · Certificate register

**English** · [简体中文](README.zh-CN.md) · [Product requirements (Chinese)](PRD.md) · [Browser checks (Chinese)](verification/browser.md)

Administrators can search certificates within their tenant, issue certificates to a course roster, revoke certificates and export filtered CSV files. **One command starts the frontend, API and database.** SQLite runs inside Node.js and needs no separate installation or service.

## Start the application

Use **Node.js 24.14.0 or later** and **npm**. The first install needs network access or a populated npm cache. The examples use a shell on macOS, Linux or WSL. If you are already in the repository root, run just the last line.

```sh
git clone https://github.com/Clarklevis1995/ocean-lab-interview-project.git
cd ocean-lab-interview-project
./scripts/start.sh
```

When the terminal prints `Server listening`, open **[http://127.0.0.1:3000](http://127.0.0.1:3000)**. In a fresh demo, Alice sees `E-001` in East. Switch to Bob in the top-right menu to see only `W-001` in West. Press `Ctrl+C` to stop the server.

If the terminal shows `EADDRINUSE`, choose another port and open [http://127.0.0.1:3200](http://127.0.0.1:3200).

```sh
PORT=3200 ./scripts/start.sh
```

| Component | What the startup script does |
| --- | --- |
| Frontend | `npm ci` installs the locked dependencies. `npm run build` checks TypeScript and builds the React app into `dist/` with Vite. |
| Database | Node's built-in SQLite creates `data/demo.sqlite`, its tables and initial records. Issuances, revocations and audit entries persist across restarts. |
| Backend | Fastify serves the built frontend and `/api` on the same port. Open a single URL in your browser. |

After the first build, use `npm start` for a quick restart. Pass the same environment variables again if you customised the port or database. Run `./scripts/start.sh` again after changing frontend code or dependencies.

## Generate sample data with one command

The default startup already seeds the demo. To generate a database independently, choose a command below from the repository root. The seed scripts use only built-in Node.js modules and can run before the server starts.

| Purpose | Command | Default file | Initial data |
| --- | --- | --- | --- |
| Basic demo | `npm run seed` | `data/demo.sqlite` | 2 tenants, 2 admins, 3 courses, 7 enrolments and 2 certificates |
| Pagination and revocation | `npm run seed:review` | `data/review.sqlite` | 21 East certificates including 1 revoked, plus 1 West certificate |
| Bulk export | `npm run seed:load` | `data/load.sqlite` | 100,000 East certificates and 1 West control record matching LOAD |

### Choose a dataset

Each command below starts its own server. Run `npm run seed:review` once before using the review database. The load database is generated automatically on first startup.

```sh
DB_PATH=data/review.sqlite PORT=3100 ./scripts/start.sh
```

```sh
DATASET=load PORT=3200 ./scripts/start.sh
```

Open the [review app](http://127.0.0.1:3100) or the [load dataset](http://127.0.0.1:3200). Searching for `LOAD` as Alice in the load dataset should return 100,000 records.

### Keep existing data

When reseeding a demo or load database, `created: false` means the script reused the existing records. The two modes cannot share a file. The review script refuses to overwrite an existing file. To start fresh without losing changes, choose an unused filename.

```sh
npm run seed -- --db data/fresh.sqlite
DB_PATH=data/fresh.sqlite ./scripts/start.sh
```

The load seed also accepts `-- --db`. For a custom review file, use `DB_PATH=data/review2.sqlite npm run seed:review` and pass the same `DB_PATH` at startup.

## Develop the frontend and backend separately

For hot reload, run the following in terminal one. Fastify uses port 3000 by default and opens the demo database automatically.

```sh
npm ci --no-fund --no-audit --ignore-scripts
npm start
```

Run `npm run dev` in terminal two and open the URL printed by Vite. Vite proxies `/api` to `http://127.0.0.1:3000`. Update the [Vite configuration](vite.config.js) if you change the API port. The interface follows the [Banksia Learning design](https://www.figma.com/design/knZkKMZzZFeK0WsjgEf2Qd/?node-id=0-1) with 20 records per page, an optional CSV status column and revocation confirmation as specified in the PRD.

## Run tests

```sh
./scripts/quick-test.sh
```

The script installs missing dependencies from the lockfile. Fast tests use temporary databases and Fastify request injection. They require no running server, open ports or pre-generated fixtures. A failed assertion produces a non-zero exit code.

```sh
./scripts/quick-test.sh --full
```

Full mode adds an HTTP load test using two independent Fastify instances, each with its own event loop and SQLite connection to the same temporary database. Allow two temporary loopback ports. The test generates its own data, shuts the instances down and removes its temporary files. It leaves `data/` untouched. With dependencies installed, you can also run `npm test`, `npm run test:load` or `npm run test:coverage`. Coverage measures the fast suite only.

## API examples

Keep the server running and use another terminal. Adjust `base` if you changed the port. The local demo accepts `alice@east.test` or `bob@west.test` in the `X-Actor` header. The issuance example writes to the database. Repeating the same request with the same key returns the original batch.

```sh
base=http://127.0.0.1:3000/api
actor='X-Actor: alice@east.test'
curl -sS -H "$actor" "$base/courses/E1/enrollments"
curl -sS -H "$actor" -H 'Idempotency-Key: demo-1' -H 'Content-Type: application/json' \
  -d '{"courseId":"E1"}' "$base/issuances"
curl -sS -H "$actor" "$base/certificates?sort=learnerName&dir=asc"
curl -sS -H "$actor" "$base/certificates.csv?q=Chen&includeStatus=true"
```

## Reproduce the acceptance checks

Run the full suite for all scenarios. To select a fast test, use a command such as `node --test --test-name-pattern=A4 test/*.test.js`.

| Case | Expected behaviour |
| --- | --- |
| A1 | Bob can read only West data even when specifying East. Cross-tenant certificate, roster, issuance and revocation requests return 404. Exports remain scoped and row counts stay unchanged. |
| A2 | Concurrent submissions with identical keys and bodies, including a replay after restart, return the same batch, serials and outcomes. Each new certificate has one ISSUE entry. |
| A3 | Reusing a key with a different course or changed fields returns 409. The original request still replays successfully. |
| A4 | E1 initially issues 1 and skips 2. Inject an audit failure for an extra eligible learner. Only that learner rolls back. Retry with a fresh key after recovery to issue only the missing certificate. A failure to persist the batch result rolls back the entire batch. |
| A5 | The instant `2026-01-10T13:30:00Z` displays as 11 Jan 00:30 in East and 10 Jan 21:30 in West. Tests cover seasonal offsets, repeated local hours, same-date ordering and CSV dates. |
| A6 | Run `npm run test:load`. Missing, duplicate, misordered or cross-tenant rows, timeouts and audit mismatches fail the test. |
| A7 | Ten concurrent revocations of the same ID produce one transition and one REVOKE entry. Reissuing skips revoked certificates. The default CSV has four columns. The optional fifth shows REVOKED. |

## Verify bulk exports and concurrent writes

1. As Alice, search for LOAD and export twice in ascending learner order. Each download must finish within 60 seconds. After the first chunk, request a list from the same instance and check its total and page before the download completes.
2. Generate expected rows independently. For each index i from 0 to 99,999, the name is User followed by i modulo 100 padded to three digits. The serial is LOAD- followed by i padded to six digits. Expect Safety 101 and local date 2026-01-11. Check all four fields in name and ID order and compare SHA-256 hashes. A descending User00 search must return 10,000 rows from User009 to User000, with ascending IDs for ties.
3. During another export with status, send 128 concurrent writes to both instances. Twelve requests share a key for 5,000 eligible E2 learners. Sixteen distinct keys compete for two eligible E1 learners. One hundred revocation requests target 25 certificates. In the load fixture, all initial East certificates belong to EL.
4. The open export snapshot must still show active certificates while new queries see revocations. Reconcile E2 results per learner. Expect 105,003 certificates, 105,003 ISSUE entries and 25 REVOKE entries across both tenants. Check SQLite integrity, foreign keys, uniqueness, eligibility, batch counts and audit links.
5. Send 32 more requests mixing identical replays, changed courses, changed fields and cross-tenant access. Expect original results, 409 conflicts or 404 responses as appropriate. No additional batches, certificates or audit entries may appear.

## Browser checks and recovery

See the [browser report](verification/browser.md). After building the frontend, run `node scripts/rehearse.js` and open the [recovery demo](http://127.0.0.1:3101). It uses a temporary database and removes it on `Ctrl+C`.

- The first list and CSV requests each fail once. Retry both. Searching for `slow` delays the response by three seconds so you can switch to an empty West tenant while the request is pending.
- The first issuance commits before the demo simulates a lost response. Refresh, reopen the panel and select **Retry original batch**. Verify the original serial and per-learner results. Retry keys are scoped to the current tab and administrator.
- The PRD records the original design. This README and the verification directory describe the implemented and tested behaviour.

## Limitations

The local demo trusts a client-selected identity header. Replace it with authenticated identity before deployment. SQLite serialises writes, so a long batch may block the serving instance's main thread. The tests cover the specified bursts and failure cases. Sustained traffic, disk exhaustion and sudden power loss remain untested. Browser checks cover desktop and narrow windows on the test machine.

## Local results on 12 December 2026

On macOS arm64 with Node.js 26.13.1 and SQLite 3.54.1, all 30 fast tests and the load test passed. Two 100,000-row exports took 266 ms and 191 ms with identical hashes. The concurrent list returned 157 ms after export began. The 128 concurrent writes took 194 ms, followed by 32 replay and conflict checks. Integrity, foreign key and business reconciliation checks passed. Timings vary by machine.

- [Test output, timings and hashes](verification/full-test.txt)
- [Fast test coverage](verification/coverage.txt)
