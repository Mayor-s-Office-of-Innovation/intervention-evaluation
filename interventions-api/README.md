# Saved interventions API

This Cloudflare Worker stores interventions in KV and serves public photos from R2. [ADR 3](../docs/adr/0003-interventions.md) explains the split between the public API and the authenticated [photo upload Worker](../photo-upload-worker/README.md).

The [homepage](../js/app.js) lists, edits, archives and restores records. The [form](../hypothesis/js/app.js) posts to `/interventions/full`. A supplied pin must match the selected district on the [2026 map](../shared/data/police_districts.geojson). The [legacy dialog](../hypothesis/js/save.js) posts an evaluation URL and email to `/interventions`.

## Test the form locally

**The [browser client](../js/interventions-client.js) uses production by default, including from localhost.**

1. From the repository root run `cd interventions-api && npx wrangler dev`. This starts a Worker with simulated local storage.
2. In a second terminal run `npm run dev` from the root and open [localhost:8090](http://localhost:8090/).
3. In that page’s console set `localStorage.interventionsApi = 'http://localhost:8787'` and reload. Verify the list request goes to port 8787 before submitting anything.
4. Place a pin, save an evaluation and check that it appears on the homepage. Test edit, archive and restore.
5. Run `localStorage.removeItem('interventionsApi')` and reload to return to production.

For an optional example, run `npx wrangler kv bulk put seed.json --binding INTERVENTIONS --local` from this directory. This overwrites the example’s fixed key in local storage.

## Records and privacy

The [Worker](src/index.js) checks allowed origins and field lengths. A supplied email is unverified. Keep submitter and uploader emails out of public responses.

Archiving preserves the record under `intervention:<id>`. The legacy delete operation moves it to `deleted:<id>`. Inspect local keys with `npx wrangler kv key list --binding INTERVENTIONS --local`. Restarting the local Worker preserves its storage.

## Deploy

Deploy separately from Pages. If the form needs new API behavior, deploy the compatible Worker first. Preserve the `INTERVENTIONS` namespace, `PHOTOS` bucket and client URL. A routine code update needs no seeding.

Run from the repository root after `npm ci`.

```sh
node --test validation/interventions.test.mjs
cd interventions-api
npx wrangler whoami
npx wrangler deployments status
npx wrangler deploy --dry-run
```

If necessary, sign in with `npx wrangler login`. Verify the account and [bindings](wrangler.toml) and record the previous version ID for [rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).

To publish from this directory run `npx wrangler deploy`. Check `npx wrangler deployments status` and verify that the [public list](https://interventions-api.safestreetssf.workers.dev/interventions) returns HTTP 200 and an `items` array. This verifies reads only.
