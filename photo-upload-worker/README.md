# Intervention photo uploads

The [upload Worker](src/index.js) serves a widget behind Cloudflare Access and writes photos to the `PHOTOS` R2 bucket. The [public API](../interventions-api/README.md) serves the images. Both Workers use the same `INTERVENTIONS` KV namespace. See [ADR 3](../docs/adr/0003-interventions.md).

The widget opens at `/?intervention=<id>`. It reads `GET /:id`, submits a full image and thumbnail to `POST /:id/photos` and removes both through `DELETE /:id/photos/:photoId`. Images live under `photos/<id>/<photoId>-{full,thumb}.jpg`. The intervention’s `photos` array holds metadata. Keep uploader emails private.

Each intervention allows six photos. The widget re-encodes images as JPEG, stripping EXIF metadata and limiting dimensions to 1,600 pixels for full images and 320 for thumbnails. The Worker checks JPEG headers and the 3 MB limit.

## Local dev

From the repository root, start the two Workers in separate terminals with the same local storage directory.

```sh
cd interventions-api
npx wrangler dev --port 8787 --persist-to /tmp/wshared
```

```sh
cd photo-upload-worker
npx wrangler dev --port 8788 --var DEV:1 --var PUBLIC_PHOTO_BASE:http://localhost:8787 --persist-to /tmp/wshared
```

**Use `DEV:1` only for local testing.** It bypasses Access. Keep it out of [wrangler.toml](wrangler.toml) and production.

On [the local site](http://localhost:8090/), set both overrides in the browser console and reload.

```js
localStorage.interventionsApi = 'http://localhost:8787'
localStorage.photoWidget = 'http://localhost:8788'
```

Verify both destinations before testing. Save a local intervention, upload a sample photo and check the thumbnail, full image and gallery refresh. Remove the photo and confirm both versions disappear. Remove both overrides with `localStorage.removeItem` and reload when finished.

## Deploy

Keep the entire `photos.sfinterventionassets.org` hostname behind Cloudflare Access with a one-time PIN for `@sfgov.org` addresses. Keep the public `workers.dev` route disabled. Verify the Access audience, team domain, opener origin, email domain and shared storage bindings in [wrangler.toml](wrangler.toml).

From this directory, check `npx wrangler deploy --dry-run` before publishing with `npx wrangler deploy`. Verify that a signed-out visitor gets the Access prompt, that authorized staff can open the widget and that public images remain readable without exposing staff email addresses.
