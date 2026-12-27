# Icon service

[中文](README.md)

Serves EVE Online item icons by typeID. It is a backend module (add `icons` to `MODULES`). The server generates the icons from CCP's own data and keeps them in its local data directory, with no CI or object storage involved.

The API is under `https://<backend domain>/v1/icons/`; when a separate icon host name is configured, the same API is also served at the root of `https://<icon host>/`. For the host name, generation schedule, disk use and cache purging, see the [icons section of the deployment guide](../../../deploy/docker/README.md#图标modules-里加-icons) (Chinese).

The old icon service (the separate [eve-icons](https://github.com/steven-cmy/eve-icons) repository, Cloudflare Worker + R2) has moved to <https://eve-icons.itworks.cc/> and goes up to size 256. This project does not use it.

## URLs

| URL | Result |
|---|---|
| `/{typeID}_{size}.png` | Icon in the default style (`old`) |
| `/{style}/{typeID}_{size}.png` | Icon in a given style |
| `/{style}/{typeID}_{size}_bpo.png` | The type with the blueprint original look |
| `/{style}/{typeID}_{size}_bpc.png` | The type with the blueprint copy look |
| `/clean/{typeID}_{size}.png?overlays=…&add=…&badges=…` | Clean icon with the badges you choose |
| `/compose/{size}.png?icon=…&background=…&overlay=…&badges=…` | Any combination of layers |
| `/` or `/openapi.json` | The whole API as an OpenAPI 3 document |
| `/badges.json` | All badge names |
| `/badges/{old\|new}/{name}.png` | A single badge image (16×16) |
| `/types/{typeID}.json` | Which badges a type has, and whether it has a blueprint copy look |
| `/build.json` | Game build the icons were generated for |

**Styles**

| Style | Content |
|---|---|
| `old` (default) | Old glossy tech-tier badges |
| `new` | Tech-tier badges as the game shows them today |
| `bonus` | `new` plus module-slot and Alpha/Omega badges |
| `clean` | No badges |

**Sizes** are 32, 64, 128, 256, 512 and 1024; other sizes return 400. 32 and 64 use the 64 px icon. Items with larger artwork in the game client (ships, drones, structures and other types with a model, plus the few whose icon file is larger than 64 px) use the native 128 px image at 128 and the native 512 px image at 256 and 512 (256 is scaled down from it); 1024 is scaled up from it, and badges scale in proportion. Everything else only exists at 64 px, so larger sizes are upscaled. Blueprints, reaction formulas, relics and SKINs do not use the large artwork.

**Blueprint looks.** For a blueprint, `_bpo` is the same as the plain URL and `_bpc` is the copy. For any other item both suffixes draw the blueprint background and overlay around its icon. Reaction formulas have no copy look, and relics have neither.

**Custom badges** (`overlays` and `add` work on the `clean` style only):

- `overlays` draws badges that belong to the item: comma-separated families (`meta`, `module`, `clone`) or single badge names; `none` draws nothing.
- `add` draws the badges you name whether or not the item has them, in order; later ones cover earlier ones in the same corner.
- `badges` picks the artwork: `old` (default) or `new`.

Badge names are listed at `/badges.json`. The prefix decides the corner: `meta-*` top left, `clone-*` top right, `module-*` bottom right. `meta-t4` (both sets) and `meta-early-t1`, `meta-early-t2`, `meta-early-t3` (the earliest tech tier artwork, `old` only) ship with the client but no item uses them.

Examples:

- `/clean/2048_128.png?overlays=meta,module&badges=new`
- `/clean/648_64.png?add=meta-faction,clone-omega`
- `/clean/648_64_bpc.png?add=meta-t2`

**Free combinations** (`/compose/{size}.png`). Every layer is optional; they are drawn in the order background, icon, overlay, badges.

- `icon`: a type ID, drawn from the `clean` icon.
- `background`, `overlay`: the blueprint background and overlay, each `bpo` or `bpc`. The overlay only adds colour to what is below it, so it needs an icon or a background.
- `badges`: comma-separated `set:name`, where the set is `old` or `new` and both can be mixed; at most one badge per corner.
- Results are not kept in the server's memory cache, and at most 4 are drawn at once; the rest wait.

Example: `/compose/128.png?icon=587&background=bpc&badges=old:meta-t2,new:clone-omega`. The web app's icon builder page (`/icons`) builds these URLs in the UI.

## Responses

- Cross-origin use is allowed from anywhere (`Access-Control-Allow-Origin: *`); only GET and HEAD are accepted.
- Images are served from cache for 30 days and refreshed in the background once older than a day (`public, max-age=86400, stale-while-revalidate=2592000`); a missing icon returns 404, cached for 5 minutes.
- An `ETag` is sent only when the stored image is returned as is (64 px, no custom badges).

## Legal

The icons are CCP's assets, used under the [EVE Online Developer License Agreement](https://developers.eveonline.com/license-agreement). The generator is TurtleTools' `eveicongenerator`, see [server/vendor/turtletools](../../vendor/turtletools/VENDOR.md).
