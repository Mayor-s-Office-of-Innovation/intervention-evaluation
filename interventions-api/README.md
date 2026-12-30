# interventions-api

Cloudflare Worker + KV backing the homepage's "Saved intervention evaluations" list.
See [`../docs/plan-saved-interventions.md`](../docs/plan-saved-interventions.md) for the design + decisions.

**Front-end pieces** (the API base URL is set once in [`../js/interventions-client.js`](../js/interventions-client.js)):
- [Homepage](../js/app.js) lists, edits, archives and restores interventions.
- [Intervention form](../hypothesis/js/app.js) submits new records to `/interventions/full`. A supplied pin must match its district on the [2026 map](../shared/data/police_districts.geojson).
- [Legacy save dialog](../hypothesis/js/save.js) submits a URL and email to `/interventions`.

## Where the front-end points

`js/interventions-client.js` targets the **deployed Worker by default — everywhere, including local
dev** — so the homepage list and Save button work without running `wrangler dev`. (Saves from a local
site therefore go to **production** KV.) To point the site at a **local** Worker instead, in the
browser console:

```js
localStorage.interventionsApi = 'http://localhost:8787'   // clear it (removeItem) to go back to prod
```

## Test the form locally

1. From the repository root, run `cd interventions-api && npx wrangler dev` for local storage.
2. In another terminal at the repository root, run `npm run dev` and open `http://localhost:8090/`.
3. Set the browser override above on that origin and reload. Confirm that the list request goes to port 8787 before submitting a test record.
4. Open the intervention form, place a pin and submit. Check that the homepage lists the record. Archive and restore it from the editor.
5. When finished, run `localStorage.removeItem('interventionsApi')` in the same browser console and reload to return to production.

## Run locally (no Cloudflare account needed)

```bash
cd interventions-api
npx wrangler dev          # serves on http://localhost:8787 with a simulated local KV
```

The configured bindings use simulated storage with `wrangler dev`. To test the legacy URL endpoint locally, run these commands in a separate terminal.

```bash
# save (valid: a hypothesis URL from an allowlisted origin + a what param + an email)
curl -i -X POST http://localhost:8787/interventions \
  -H 'Content-Type: application/json' \
  -d '{"url":"http://localhost:8090/hypothesis/?dp=drug&date=2026-05-11&what=plain+clothes+officers","email":"someone@sfgov.org"}'

# list (active only; note: no email field is ever returned)
curl -s http://localhost:8787/interventions | jq

# soft-delete (use an id from the list)
curl -i -X DELETE "http://localhost:8787/interventions/<id>"

# rejected: not a hypothesis URL / wrong origin
curl -i -X POST http://localhost:8787/interventions \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://evil.example.com/spam","email":"a@b.com"}'
```

## Optional local example

`seed.json` contains the original “Plain clothes officers” example. Loading it overwrites its fixed key. From `interventions-api/`, load it only into local test storage.

```bash
npx wrangler kv bulk put seed.json --binding INTERVENTIONS --local
```

## Deploy

The [December 24 release](../docs/dashboard-handoff-2026-12-24.md) is complete. For a future update, deploy the Worker separately from Pages. If a form needs new API behavior, deploy the compatible Worker first. Keep the existing `INTERVENTIONS` namespace, `PHOTOS` bucket and [client URL](../js/interventions-client.js). A code update requires no seeding or migration.

From the repository root with dependencies installed, run these checks. The tests use in-memory storage.

```bash
node --test validation/interventions.test.mjs
cd interventions-api
npx wrangler whoami
npx wrangler deployments status
npx wrangler deploy --dry-run
```

If authentication has expired, run `npx wrangler login` and repeat the checks. Confirm the account and bindings in [wrangler.toml](wrangler.toml). Record the previous version ID for rollback.

**Production change.** From `interventions-api/`, run `npx wrangler deploy`. Check `npx wrangler deployments status` and verify the [public list](https://interventions-api.safestreetssf.workers.dev/interventions) returns HTTP 200 and an `items` array. This checks reads only. If rollback is necessary, use [Wrangler rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) with the recorded version ID and check form compatibility before reverting.

## Operations & data lifecycle

How records come and go. **wrangler v4 KV commands default to local** — add `--remote` to operate on
production KV. (Commands below show local; append `--remote` for prod.)

| Operation | Command / action | Effect |
|-----------|------------------|--------|
| **Seed the example** | `npx wrangler kv bulk put seed.json --binding INTERVENTIONS --local` | Writes the fixed-key record `intervention:seed-plain-clothes-hayes` (active). Idempotent. |
| **Archive or restore** | Homepage editor | Closes or reopens the intervention and keeps its record. |
| **Soft-delete** | `DELETE /interventions/<id>` | Moves the record from `intervention:<id>` to `deleted:<id>` and removes the row. |
| **Restore the seed** | re-run the seed `kv bulk put` | The fixed key is rewritten as active → the item reappears. (The old `deleted:<id>` tombstone lingers, harmless.) |
| **Restore any item** | `npx wrangler kv key get "deleted:<id>" --binding INTERVENTIONS --local` then `kv key put "intervention:<id>" '<json with deleted:false>'` | Promotes a tombstone back to active. |
| **Inspect** | `npx wrangler kv key list --binding INTERVENTIONS --local` · `kv key get "intervention:<id>" …` | See all keys / one record (the only place `email` is visible). |
| **Full reset (local)** | delete the `.wrangler/state` dir, then re-seed | Wipes local KV back to empty. |
| **Hard-delete (rare)** | `npx wrangler kv key delete "deleted:<id>" --binding INTERVENTIONS` | Permanently removes a tombstone (the soft-delete archive). |

Restarting `wrangler dev` alone never changes data — only the commands above do. **Production behaves
identically** (drop `--local`; deletes persist in real KV; re-seeding likewise restores).

## Notes

- **Spam defense is the origin allowlist** (`ALLOWED_ORIGINS` in `wrangler.toml`) + length caps — not
  auth (no per-IP rate limit). The **city email is recorded, not enforced** (`cityEmailGuess` flag) so
  you can crack down later. Email is **PII: stored server-side only, never in the public list.**
- `GET /interventions` does one KV read per item (N+1) — fine for a small curated list; revisit only
  if it grows into the thousands.
- Soft-deleted records live under `deleted:<id>` (recoverable), never hard-removed.
