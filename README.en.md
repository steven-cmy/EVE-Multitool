# EVE-Multitool

A multilingual toolbox for EVE Online players: a Vue 3 + Vite web front end with an optional Rust backend and a local log helper. Unofficial.

[简体中文](README.md)

## Features

Listed in the order of the site navigation.

### Items and market

- **Item browser**: categories, groups and item details from the EVE SDE, with item search; detail tabs (loaded only when opened): Used by (skill → items that need it, material → products, ammo → weapons, restricted modules → ships), Used with (weapon → ammo, ship → items restricted to it), Industry (materials with ME and skills, import into the Industry tool) and Process (every blueprint or reaction formula activity: inputs, outputs, skills, time), plus Planetary Industry and Mining tabs on relevant items
- **Market**: browse market groups; item pages show order stats and price analysis for a trade hub or region:
  - price history (range bars, SMA/EMA, Bollinger bands, high/low channel, volume or turnover, volatility, volume spikes, log scale, fullscreen, CSV and PNG export), with adjustable settings saved in the browser
  - liquidity score, order depth chart and slippage calculator
  - comparison of the five trade hubs and hauling opportunities (loaded when the tab is opened; on demand when the backend is unavailable)
  - charts use [TradingView](https://www.tradingview.com/) Lightweight Charts™
  - order list: public single-item contracts (needs the backend), structure markets and markers for your own orders (after sign-in and authorization), a few trade hubs or all regions (all regions needs the backend)

### Appraisal

- **Appraisal**: paste an item list and value it at market (best price or 5% price) or CCP reference prices. Understands inventory, cargo scan, contract items, EFT fits, killmails (dropped / destroyed) and loot history; item names match in every UI language. Totals contain only prices taken from the market; blueprint copies (no market orders) get a separate estimated range shown beside them: low = cost to make the copy again (T1: copy fee; T2: expected invention cost, treating T2 originals as nonexistent; T3: expected reverse-engineering cost; faction and other special blueprints 0), high = what a builder could pay (product revenue − materials at the contract's ME − job fee − profit), priced at CCP reference averages. Unpublished items are not valued. Blueprints with no stated version are assumed to be copies; a toggle switches one or all blueprints between copy and original (originals are valued at market; only T1 blueprints have an original, the rest are always copies and show no toggle). Abyssal modules are not priced from the market. With the backend, abyssal modules and contract-only items get a range from public single-item contract asking prices (EVE Ref snapshots; asking prices, not sales); otherwise they are flagged as not priced. A fill mode walks the order book up to the pasted quantity

### Industry and resources

- **Mining and gas harvesting** (`/mining`; the old `/harvest` path redirects to the gas tab): ore, ice, moon ore and gas cloud prices, plus m³ and ISK per hour by ship, mining or harvesting module, crystal, upgrade, skills, implant and command burst; compares selling raw, selling compressed and refining, with hold fill time, round trips and hauler trips (crystal, stacking and bonus numbers are estimates until checked in game)
- **Reprocessing**: ore refine value versus direct sale, based on facility, rig, security, skills, implant and tax
- **Planetary Industry** (`/pi`): plan P0–P4 production chains (quantities, factories, buy or produce, customs tax, ISK per hour); see what your planet types can make; read your colonies (sign-in and authorization required); extractor decay model. Extractor and colony rates are not yet checked against in-game data and are labelled estimates
- **Industry**: manufacturing materials, job cost and profit (with sales tax / broker fee and ISK per slot-hour), NPC / Raitaru / Azbel / Sotiyo with up to 3 engineering rigs (values read from the SDE, scaled by system security), skill source (ESI skills when signed in, all V otherwise, editable with presets), T2 blueprint copies (BPC) and one-click hand-off from the Invention tool, job-split hint and one-click shopping list, manufacturing tree, blueprints from ESI. Research (ME / TE), copying, invention, reverse engineering and reactions are activities of the same page: switch them with the activity tabs (or the activity bar under the schematic), which carry the current blueprint along; the old `/research`, `/copying`, `/invention`, `/reverse-engineering` and `/reaction` paths redirect to `/industry?activity=…`. The schematic's job counter uses your slots (1 + Mass Production + Advanced Mass Production), the control range shows the system, the input / output location, payer and facility boxes open the facility and price settings, the blueprint slot opens the blueprint picker, nodes pin their material tooltip on click, and Start became "To plan" (adds the product and quantity to the production plan); below 720 px wide the schematic is hidden because the cards under it carry the same numbers
- **Reactions**: reaction formulas in an Athanor or Tatara (the Reactions activity of the Industry page, `/industry?activity=reaction`): materials, time, job fee, profit and ISK per hour with reactor rigs (SDE attributes 2713 / 2714, low-sec ×1.0, null-sec ×1.1, not in high-sec), Reactions skills and multi-step chains; opened from the formula or product item page. Material rounding and the formula-group → rig-type mapping are estimates until checked in game
- **Production plan** (`/industry/plan`): pick products and quantities, expand the whole chain (T1 → T2, reaction → component → raw material), merge demand per item and round once per merged demand with each tool's own rules, choose buy / build / auto per item with a side-by-side comparison on a left-to-right flow chart (raw materials on the left, products on the right; click a card to highlight its chain, fold upstream with ◂, or switch back to the indented list), job list with time and fee, copyable shopping list, self-supplied materials, separate material / product price profiles, sales tax and broker fee, profit, ISK per job-hour and per critical-path hour, per-activity facility profiles. Without a blueprint library T1 blueprints are assumed ME 10 / TE 20 and T2 ones come from invention; both are labelled assumptions. The blueprints & stock tab merges ESI blueprints (several characters, incremental `esi-characters.read_blueprints.v1` authorization, manual refresh) with manual / pasted / JSON blueprints, so real ME / TE and BPC runs replace the assumptions (an owned T2 blueprint skips invention), and deducts ESI assets (optionally per location) or pasted stock before deciding what to build or buy; without authorization everything can be entered by hand. Opened from an item page (Industry tab). Per-item recommendation (bottom-up DP over buy / build with pinned items as constants and demand re-expanded until stable) for lowest cost / highest profit / highest ISK per hour / shortest time, a current-vs-optimum bar with adopt / reset, T2 BPC buy-or-invent, T1 BPC buy-or-copy and decryptor none / auto / specific with a comparison table (BPC and decryptor prices are entered or taken from the market). Multi-character: the top panel picks which character profiles take part (each with its own skills, from ESI, manual entry or presets), computes manufacturing / science / reaction slots (1 + Mass Production / Advanced Mass Production, Laboratory Operation / Advanced Laboratory Operation, Mass Reactions / Advanced Mass Reactions; skill typeIDs are looked up in the SDE by name, the slot formula is the usual in-game rule and is labelled an estimate), re-times and re-prices every job per character, and assigns jobs automatically within slot limits (a character lacking a blueprint's required skills never gets that job; you can also pin a character per job) with per-character load, rounds and an over-capacity warning. Jobs are split by blueprint runs and an optional max-hours-per-job cap, each job rounding its own materials; invention (by attempts) and copying (by copies) are split by the same cap and the 30-day limit, with time multiplied then rounded once per job, and take science slots. Hand-editing an ESI character keeps its ESI source: edited skills are an override layer over the ESI skills. Running ESI industry jobs (`esi-industry.read_character_jobs.v1`, read-only, manual refresh only) occupy their character's slots and warn about duplicate starts, and can optionally count as stock. A batches tab shows surplus products and previews several rounds with or without carrying surplus into the next round, and with "highest ISK per hour" and a planning window the optimum keeps only the builds with the best saving per task hour when slot-hours run out. Pure calculation lives in `src/modules/industry/domain/plan/`

### Fitting and combat

- **Fitting**:
  - up to 8 tabs, ring and list views, drag and drop, undo/redo, simulation history and snapshots
  - live stats, skill presets or skills imported from ESI, reactive armor toggle, per-effect booster side effects
  - cargo, drone bay, fighter bay, implants and boosters; price estimate with Multibuy copy and appraisal
  - after login, the left list shows the fittings your characters saved in game, by character and ship; open one to edit it, and Save syncs it to ESI. You can also save it to another character or locally, or delete it (ESI has no corporation fittings)
  - slot order optimizer: rearranges high, mid and low slots by which modules overheat and their priority, so neighbors take less heat damage; shows a before / after comparison first and can be undone; overheated modules show how much sooner they burn out than in the optimized order
  - fits saved in the browser, share links, import (EFT, DNA, XML, ESI JSON, ESF link) and export (EFT, DNA, XML, ESF, ESF link, ESI JSON)
- **Starbase (POS)** (`/starbase`): pick a control tower and structures to get CPU, powergrid and shield resistances (stacking penalised), theoretical battery DPS and range with every ammo type, plus use and duration of fuel blocks, faction charters and strontium for reinforcement; the plan lives in the URL, so it can be shared. Separate from ship fitting
- **RDF calculator**: Rampancy site loot, EHP and ISK per hour estimates
- **Battle report**: find the engagements around a killmail or a system and time, with ISK, points and ships per side, group similar battles and merge or split them by hand ; or list all battles of an alliance or corporation over a period (zKillboard and ESI data)
- **Log analysis** (`/log-analysis`): merge several pilots' combat logs offline (parsed in the browser, never uploaded) with damage, repairs, neutralising and control per player; live statistics from your own game logs (Chrome / Edge read the folder directly, other browsers use the local helper); team rooms share per-second totals only (needs the backend)
- **Intel** (`/intel`): public profile, employment history and combat picture (favourite ships, usual places, common fits) of a character, corporation or alliance by name or ID, using public data only (ESI, zKillboard, EveWho)
- **Overview editor** (`/overview`): import the overview YAML exported by the game (read in the browser only), edit tabs, the groups and states each preset shows, colortag and background colours, columns, ship labels and the smaller switches such as target lines and damage indications, with a live preview drawn like the game, for a small gang or a fleet battle, where you can drag to rotate the view, lock targets and switch your modules on and off, then export it for the game; Chrome and Edge can save straight back to the opened file. It can also keep the “always show ship text” line of a `prefs.ini` you choose in sync, with manual steps when the browser cannot open the file; it can list item groups no preset covers yet, and groups new in the current expansion carry a NEW badge

### Navigation and time

- **Star map** (`/map`): 2D and 3D map of New Eden coloured by security, region, sovereignty or kills (last hour from ESI; 24 hours and 7 days need the backend), system details with recent kills, local marks, stargate route planning and jump planning (swap any midpoint, see NPC stations and the structures where the ship can dock or only tether, isotopes, cooldown and fatigue), and sending a route to the game as autopilot waypoints
- **System map** (`/map/system/<system ID>`): one solar system drawn from the in-game coordinates and orbits: star, planets, moons, asteroid belts, stargates and NPC stations, wormhole systems included. Select an object for details, measure distances, follow a stargate to the next system; also shows jumps, NPC kills and kills of the last hour and planets by type, linked both ways with the star map and to planetary industry. Player structures are not in the static data, so they are not drawn
- **Wormholes** (`/wormhole`): filter all wormhole systems by class, static destination, effect, planets and shattered state; system pages list statics, possible wandering wormholes, effect values, celestials and zKillboard kill activity; plus a wormhole type reference (origin × destination, mass, lifetime). Data comes from the SDE, except statics and wormhole origins, which are community data from Tripwire (updated by hand with `node scripts/build-wormhole-statics.mjs`)
- **Time**: EVE (UTC), local and world time zones, time lock, add/subtract calculator, Discord timestamps, shareable `/time/<timestamp>` links

### Account and other

- **Sign-in and character data**: EVE SSO login (several characters); the character data page imports skills, blueprints, assets, industry jobs and planetary colonies on demand for the tools; data stays in this browser
- **Home and search**: site-wide item search, recently used tools, and a link to the external [Fitdle](https://fitdle.itworks.cc/) guessing game

The fitting tool's ESI skill import still takes an access token and character ID that you paste in; everything else uses SSO login.

## Languages

The UI is available in English, 简体中文, Deutsch, Español, Français, 日本語, 한국어 and Русский. Item and solar system names follow the UI language, using the names in the EVE SDE.

## Architecture

- **Frontend** (this repository's `src/`): a static Vue 3 site. The main site is self-hosted with Docker Compose; GitHub Pages only hosts a development preview of the `develop` branch. It works on its own: ESI, SDE files, zKillboard, EveWho and the icon service are reachable directly from the browser. Public contract prices, all-region orders, the 24 h / 7 d kill colouring and team rooms need the backend.
- **Backend** (optional, `server/`): a Rust service that caches and aggregates the same public data (market orders, kills, icons, SDE files, live-room relay). The frontend probes it and uses it as an accelerator; when it is unavailable the frontend falls back to the direct sources automatically. Deployment: [deploy/docker/README.md](deploy/docker/README.md). API description: `contracts/openapi.json`.
- **Log helper** (optional, `helper/`): a small local program that reads EVE game logs on the player's machine and feeds the log-analysis tool. See [helper/README.md](helper/README.md).

## Requirements

Node.js 26 (see `.nvmrc`).

## Deployment

### Build locally

```sh
npm install
npm run sde:index
npm run build
```

### Run locally without Docker

```sh
npm run preview
```

### Deploy with Docker

This project includes a multi-stage Docker build and serves the production build with Nginx.

1. Build the Docker image:

```sh
docker build -t eve-multitool .
```

2. Run a container:

```sh
docker run --rm -p 8080:80 eve-multitool
```

3. Open your browser at `http://localhost:8080`.

If you want to rebuild after changing source files, run the build command again before rebuilding the Docker image.

The Docker build generates the SDE index itself, so it needs network access.

### Runtime configuration (one image, any domain)

The image does not have to be rebuilt to point it at your own domain or SSO application. On start, the container writes `/config.js` from these environment variables; the front end prefers them and falls back to the build-time `VITE_*` defaults for anything not set. With none set, behaviour is exactly the same as before.

| Variable | Meaning | Build-time default |
| --- | --- | --- |
| `EVE_SSO_CLIENT_ID` | EVE SSO `client_id` (public; the callback URL is always `https://<your domain>/sso/callback`) | `VITE_EVE_ESI_CLIENT_ID` |
| `EVE_STATUS_URL` | Footer status page link | `VITE_STATUS_URL` |
| `EVE_BACKEND_BASE` | Backend address, no trailing slash | `VITE_BACKEND_BASE` |
| `EVE_ICON_SERVICE_BASE` / `EVE_ICON_SERVICE_FALLBACK_BASE` | Item icon services | `VITE_ICON_SERVICE_BASE` / `VITE_ICON_SERVICE_FALLBACK_BASE` |

```bash
docker run --rm -p 8080:80 -e EVE_SSO_CLIENT_ID=<your client id> eve-multitool
```

Address variables accept `none` to turn the feature off at runtime. Values are checked against a whitelist of characters (invalid ones are ignored with a log line naming the variable), so they cannot inject script. The backend and icon service origins are added to the Content-Security-Policy (`connect-src` / `img-src`) automatically. Static hosting such as GitHub Pages ships an empty `config.js` and keeps using the build-time values.

### Custom Nginx configuration

The Docker image uses `nginx.conf` from the repository to configure static file serving.

### GitHub Pages

`.github/workflows/pages-develop.yml` deploys on every push to `develop`, and deploys `develop` once a day to refresh the SDE index. Pages is a development preview, not a backup of the main site: it talks to the released backend, so features on `develop` that need new backend endpoints may not work until the backend is released. The version in the footer and on the About page carries a `+dev.<short commit>` suffix; the released images do not.

GitHub runs scheduled and manual triggers only from the workflow file on the default branch (`master`). Under Settings → Environments → `github-pages`, the deployment branches must allow both `develop` (push) and `master` (schedule; the content built is still `develop`).

It is the only workflow that reads a repository variable: `VITE_STATUS_URL` (Settings → Secrets and variables → Actions → Variables, optional, the footer status link; unset hides it). Image builds, deployment, the backend and the helper use no repository variables or secrets (image pushes use the built-in `GITHUB_TOKEN`); their settings live in the deployment environment.

### EVE SSO login and privacy

Login is a pure front-end OAuth2 authorization-code + PKCE flow: only the public `client_id` and a `code_verifier` are sent; there is **no client secret** and none must ever be added to the repository or the bundle.

- Set `VITE_EVE_ESI_CLIENT_ID` in `.env.development` / `.env.production` (a `client_id` is public information).
- Register the callback URL exactly as `<site origin><base path>sso/callback` at <https://developers.eveonline.com/applications>, e.g. `http://localhost:5173/sso/callback` for local development, `https://<user>.github.io/<repo>/sso/callback` for GitHub Pages. Each environment needs its own registered URL.
- Read scopes are requested incrementally: login asks for skills only; blueprints, assets, industry jobs, planetary colonies, structure names, structure search, structure markets, your own orders, character location, ship type and in-game fittings are requested when the matching feature is used. The only write scopes are `esi-ui.write_waypoint.v1`, requested when you send a route from the star map to the game, `esi-ui.open_window.v1`, requested when you open a contract in the game from the market order list, and `esi-fittings.write_fittings.v1`, requested when you save or delete a character's in-game fitting in the fitting tool (all three, plus `esi-fittings.read_fittings.v1`, must be enabled on your EVE developer application); no corporation scopes.
- Tokens: the access token lives in memory only; the refresh token is kept in `localStorage` and expires after 30 days without use. Logging out wipes local data and revokes the token at CCP.
- A strict Content-Security-Policy is applied (meta tag in the built `index.html` for GitHub Pages, response header in `nginx-security.conf` for Docker); the two are kept identical by a test. Tokens and codes are redacted from logs.
- Dependencies are pinned by the lockfile (`npm ci`) and updated through Dependabot pull requests.
- Verification status (2026-12-02): a real login round trip with an EVE character works. Still **to be verified** (not yet observed, do not assume): whether refreshing with only `client_id` succeeds, whether the refresh token rotates (the code always stores a new one if returned), and whether the revoke endpoint can be called from the browser (CORS; a failure is logged and does not block local sign-out).
- A browser-only app cannot be fully safe against XSS, so the design limits the damage instead: read-only scopes, short-lived tokens, easy revocation. You can revoke access at any time on CCP's [authorized applications page](https://developers.eveonline.com/authorized-apps).

## Development

### Recommended IDE setup

- Visual Studio Code
- Volar extension for Vue 3 support
- Disable Vetur if installed

### Install dependencies

```sh
npm install
```

### Generate the SDE index

Item browsing, item and solar system search, harvesting and fitting read the JSON files in
`public/sde/`, which are generated from the EVE SDE (they are not committed). Run this once
before the first build or dev session, and re-run it when the SDE is updated or after pulling
changes to `scripts/build-sde-index.mjs`:

```sh
npm run sde:index
```

`npm run dev` and `npm run build` generate any missing index file automatically, and regenerate the index when its SDE release is older than the latest one or the generator scripts have changed; if the code is updated while the dev server is running, the index is regenerated and the page reloads (this needs network access; offline you only get a stale-index warning; set `SDE_INDEX_NO_REFRESH=1` to skip the freshness check). If an item page shows a JSON parse error or a tab is missing, an old index is the usual cause: run `npm run sde:index` again. `public/sde/lists.json` holds the SDE-derived item lists the tools pick from (mining and gas ships, mining implants, reaction rigs, ore / ice / moon group kinds); the hard-coded lists in the code are only fallbacks for when it is missing.

The NEW badge in the overview editor counts from the current expansion; its baseline is committed (`src/modules/overview/domain/knownGroups.json`). After a new expansion, refresh it with the last SDE build before launch: `node scripts/update-overview-known-groups.mjs <build> "<expansion name>" <launch date>`. The old SDE is read from the EVE Ref archive.

### Start development server

```sh
npm run dev
```

`npm run dev` and `npm run build` first copy the fitting engine data into `public/esf/` (`npm run esf:data`).

### Build for production

```sh
npm run build
```

### Type checking

Use the Vue TypeScript checker for `.vue` imports (`npm run build` also runs it):

```sh
npm run type-check
```

### Linting

```sh
npm run lint
```

`npm run lint:fix` fixes what it can, and `npm run format` runs Prettier on `src/`.

### Run tests

#### Unit tests

```sh
npm run test:unit
```

This starts Vitest in watch mode; use `npx vitest run` for a single run.

#### End-to-end tests

```sh
npx playwright install
npm run build
npm run test:e2e
```

For browser-specific or debug options, use the same flags supported by Playwright.

## Icons

UI icons (market groups, categories, groups, attributes) are game icons extracted by [TurtleTools](https://github.com/SentientTurtle/EVE-TurtleTools) (SentientTurtle/EVE-TurtleTools). Only the subset the site uses is bundled, as `public/ui-icons/{iconID}.png` (about 3.6 MB, 506 icons), together with the index `src/core/sde/uiIconIds.json`. Entries without an icon there fall back to the icon of a representative item. Item icons are not bundled; see "Item icon service" below.

To update them, download `Utility.Icons.zip` from the [icons release](https://github.com/SentientTurtle/EVE-TurtleTools/releases) manually (about 49 MB, keep it outside the repo) and run:

```sh
npm run icons:ui -- path/to/Utility.Icons.zip
```

Licensing: the icons are © CCP hf. All rights reserved, and are used under the [EVE Developer License Agreement](https://developers.eveonline.com/license-agreement). They are not covered by this project's license.

## Item icon service

By default item icons come from the backend's icon route `https://api.itworks.cc/v1/icons` (`VITE_ICON_SERVICE_BASE`), then the separate icon host `https://icons.itworks.cc` (`VITE_ICON_SERVICE_FALLBACK_BASE`), and finally the official image service (set in `.env.production`; `.env.development` may differ). Both addresses are now served by the same backend; see the [icon service docs](server/crates/mod-icons/README.en.md) for the API. To use another service, or disable it (empty value):

- Environment variable (build time): `VITE_ICON_SERVICE_BASE`, the service address without a trailing slash. Unset or empty means disabled.
- Path format: item icons `{base}/{typeID}_{size}.png`, blueprint copies `{base}/{typeID}_{size}_bpc.png`; blueprint originals use the same path as ordinary items. The icon service supports 32, 64, 128, 256, 512 and 1024 (the same maximum as the official service); the frontend currently asks it for 32 to 256 only (default 64), and 512 and 1024 go to the official service. Renders, characters, corporations and alliances still use the official service.
- Fallback: if an icon fails to load, the `<img>` is switched once to the official image service (same typeID and size). For the rest of the page session an address that failed is replaced by the backup service (`VITE_ICON_SERVICE_FALLBACK_BASE`), or by the official one if there is no backup or it failed too; after 8 failures in a row the primary service is paused for 5 minutes.
- CSP: add the service's origin to `img-src` in the CSP. It is defined in `vite.config.ts` (the meta tag) and must match `nginx-security.conf`; `src/__tests__/csp.spec.ts` checks that they agree.

## Project structure

```text
src/
  app/          shell: entry, router, tool registry, layout, settings menu; reaches modules only through manifest.ts
  modules/      one folder per tool (appraisal, battle-report, character, epoch, fitting, industry, items,
                intel, log-analysis, map, market, mining, overview, pi, rdf, reprocess, starbase, wormhole), each with manifest.ts, routes.ts, index.ts (public API),
                domain/, ui/, i18n/ and __tests__/
  shared/       cross-module UI and helpers (price display, type labels, EVE HTML, flow routes)
  core/         no UI of its own: ESI/SDE/HTTP/backend clients, db, i18n, settings, SSO, events, module manifest types, capabilities (prices, kills)
scripts/        SDE index and fitting data scripts
e2e/            Playwright tests
contracts/      OpenAPI description of the backend API
server/         optional Rust backend (workspace: core, api and one crate per module)
helper/         optional local log helper (Rust)
deploy/         deployment files (deploy/docker: compose, monitoring, README)
```

## Adding a tool

1. Create `src/modules/<tool>/` with `domain/` (logic), `ui/` (pages and components) and `i18n/<locale>.json` (strings). Other modules may only import it through its `index.ts`.
2. Describe the tool in `src/modules/<tool>/manifest.ts` (`defineModule`: routes, nav entry, optional item-page tabs, optional `setup`) and add it to `src/app/modules.ts`. Add the module to `MODULE_RANK` in `src/__tests__/architecture.spec.ts`; that test fails on upward or cross-module imports.
3. The navigation bar and the home page are built from the manifests' `nav` entries (`src/app/registry.ts`). `icon` is an iconID from `public/ui-icons/` and must not repeat another tool's; when data sources change, update the About page too (`src/app/ui/AboutView.vue`).
4. Add the strings to every language file: shared ones in `src/core/i18n/<locale>.json`, tool ones in `src/modules/<tool>/i18n/<locale>.json`. Languages load on demand; unit tests check that all languages have the same keys.
   Copy rules (all languages):
   - Clear first, short second. State the result and what to do; no chatty phrasing, filler or implementation details, and nothing the interface already shows.
   - Always state data sources and freshness, assumptions and what is left out, irreversible actions, permissions and privacy. Keep copyright notices verbatim.
   - Terms: official fields (SDE, game client) first, then official articles, then what that language's player community commonly says; if still unsure, ask the maintainer. Without an official translation, keep the original name.
   - Use one word for one thing across the whole site.
5. Every item name shown in a table, list or tooltip must use `TypeLabel` (`src/shared/type/TypeLabel.vue`), which links to the item detail page (`/type/:typeid`, route `types-showinfo`). Props: `typeId`, `name` (use the existing localized name), `icon` (default on), `link` (default on), `newTab`. Entries without a detail page (typeId <= 0, e.g. some NPC entries) fall back to plain text automatically. Skip the link only inside elements that are already clickable (buttons, selectable rows). Tests that mount such components need a router with the `types-showinfo` route.
6. Any tool that uses market prices must use the shared price basis (buy/sell orders × best price/5% price): keep it in a ref from `usePriceBasis(storageKey, default)` (`src/shared/market/usePriceBasis.ts`, one storage key per tool), let the user change it with `PriceBasisPicker` (`src/shared/market/PriceBasisPicker.vue`, `sides` limits the choice), and read prices with `basisPrice(stats, basis)` (`src/shared/market/priceBasis.ts`). Do not write your own price lookup. The 5% price is computed only in `src/core/capabilities/prices/stats.ts`, and requests keep going through the existing rate-limit and cache layers. Show the basis in the UI next to the numbers; when two prices are involved (e.g. market analysis hub comparison: buy at the origin, sell at the destination) use one basis for each. Old stored values `buyPercentile` / `sellPercentile` are still understood.
7. Tabs on the item detail page are registered through each module manifest's `typeTabs` (`src/core/modules/typeTabs.ts`): one component file per tab plus one entry with a cheap `supported` check (only in-memory data or small indexes; unsupported items must not show the tab). Tab content is mounted only when opened, so fetch data inside the tab component. Item relations (skill users, ammo, tab flags) come from `public/sde/type-relations.json` and `type-flags.json` (decides which tabs show), generated by `npm run sde:index`.
8. To let another page open the Industry tool with an item, use `industryImportLocation` (`src/modules/industry/domain/importLink.ts`): `/industry?type=<product typeID>&activity=manufacturing|invention[&me=0-10][&te=0-20][&runs=N][&bpc=1]` (`bpc=1` means a blueprint copy: the run limit is the passed `runs`; the Invention tool's hand-off uses it). `type` is always the product, not the blueprint. Only manufacturing is imported through `type`; for the other activities link with the entry functions above. The other activities are opened by the entry functions in `src/modules/industry/domain/jobs/<activity>/entry.ts` (`researchLocation`, `copyingLocation`, `inventionLocation`, `reverseLocation`, `reactionLocation`), which now return `/industry?activity=research|copying|invention|reverse|reaction&blueprint=…` (activity parsing and tab switching live in `src/modules/industry/domain/activities.ts`; the panels are in `src/modules/industry/ui/Activities/`). A new calculator for another activity should read the same query through `parseIndustryImport` and extend `importableActivity`.
9. Every ISK amount must be shown in accounting format with `PriceText` (`src/shared/price/PriceText.vue`): `<PriceText :value="price" />` in templates, `h(PriceText, { value })` in table `render` functions (add `align: 'right'` to the column). The `ISK` prefix is left-aligned and the number right-aligned in the cell, always with two decimals; thousands and decimal separators follow the interface language (`Intl.NumberFormat`, grouping forced on so Spanish also groups four digits); empty / non-finite values show `—`; negatives keep a leading minus. The prefix and the separators are drawn with CSS (`user-select: none`, not in the DOM text), so copying a price gives a plain number such as `1234567.89`. Props: `compact` (M/B notation, only where space is very tight, e.g. the fitting window price button), `inline` (inside a sentence), `currency` (empty string hides the prefix). Give the price column enough width (about 170px) for the prefix. For plain text that cannot hold a component (`title`, chart labels, concatenated strings) use `formatPrice(value, locale)` from `src/shared/price/format.ts`, and `formatQuantity` for non-price counts or volumes. Do not call `toLocaleString` or `toFixed` on prices yourself.
10. Numbers and tables that are recalculated use one shared display (`src/shared/settled/`): the previous result stays in place, dimmed, with a spinner on top and no "calculating" text. Work done within 0.2 s shows no spinner, and the page must not move when it appears or goes away. For single numbers, put `busy-values` (plus `is-busy` while working) on the container and `busy-num` on each number's element, with the number itself in a child element. Wrap tables, charts and lists in `<BusyArea :busy="…">`. When one calculation takes more than about 0.1 s, run it in slices with `useSettled` so the page stays responsive; see `src/modules/industry/store/usePlan.ts`.

## Documentation

| Document | Content |
|---|---|
| [Backend deployment](deploy/docker/README.md) (Chinese) | Deploying the backend and web page with Docker Compose; configuring and running the backend modules |
| [Icon service](server/crates/mod-icons/README.en.md) ([中文](server/crates/mod-icons/README.md)) | URLs, styles, sizes and badges of the backend icon API |
| [Log helper](helper/README.md) | The small local program that passes game logs to the browser |
| [Industry fixtures](src/modules/industry/domain/__tests__/fixtures/industry/README.md) (Chinese) | Test data for industry calculations, checked against game screenshots |
| [Hand-computed manufacturing fixtures](src/modules/industry/domain/__tests__/fixtures/manufacturing-hand/README.md) (Chinese) | Hand-computed test data for rigs and T2 manufacturing |
| [Icon generator origin](server/vendor/turtletools/VENDOR.md) | The bundled third-party generator: version and how to update |

## Special thanks

Data and services:

- **CCP Games / Fenris Creations**: [ESI](https://developers.eveonline.com/), the Static Data Export (SDE) and the official image service
- [zKillboard](https://zkillboard.com/): killmails (battle report, intel, star map, wormholes)
- [EVE Ref](https://everef.net/): historical killmail archives, public contract and market history snapshots (used by the backend), public structure list (read directly by the star map)
- [EveWho](https://evewho.com/): corporation join and leave records (intel)
- [EVE University Wiki](https://wiki.eveuniversity.org/): a reference for checking some formulas and figures (CC BY-SA; only formulas and numbers are cited)

Code and assets:

- [EVEShipFit](https://github.com/EVEShipFit): the fitting engine `@eveshipfit/dogma-engine`, the fitting data `@eveshipfit/sde` and the [eveship.fit](https://eveship.fit/) link format
- [EVE-TurtleTools](https://github.com/SentientTurtle/EVE-TurtleTools) (SentientTurtle): UI icons, and the generator the backend uses for item icons (vendored; see `server/vendor/turtletools/LICENSE.md`)
- [go-evepraisal](https://github.com/evepraisal/go-evepraisal): some paste-format parsing rules and test samples are ported from it (MIT License, Copyright (c) 2017 Kevin McDonald)
- [Tripwire](https://bitbucket.org/daimian/tripwire): statics and wormhole origins for the wormhole tool (MIT License)
- [pyfa](https://github.com/pyfa-org/Pyfa): reference for comparing fitting results
- [TradingView Lightweight Charts™](https://www.tradingview.com/): price charts (Apache 2.0; Copyright (c) 2025 TradingView, Inc.)
- [Vue](https://vuejs.org/), [Vite](https://vite.dev/), [Naive UI](https://www.naiveui.com/), [Pinia](https://pinia.vuejs.org/), [Vue I18n](https://vue-i18n.intlify.dev/), [Dexie](https://dexie.org/), [three.js](https://threejs.org/), [Tabler Icons](https://tabler.io/icons); the backend and helper use [Tokio](https://tokio.rs/), [axum](https://github.com/tokio-rs/axum) and other Rust crates

## Copyright notice

This is a fan project. It is not affiliated with or endorsed by CCP hf. (branded Fenris Creations since 2026). EVE Online trademarks, images, icons, fonts and game data belong to CCP, are used under the [EVE Developer License Agreement](https://developers.eveonline.com/license-agreement), and are not covered by this project's license.

> © 2014 CCP hf. All rights reserved. "EVE", "EVE Online", "CCP", and all related logos and images are trademarks or registered trademarks of CCP hf.

The project's own code (including `server/` and `helper/`) is released under [GPL-3.0-only](LICENSE). The CCP materials above (including the embedded fonts), `server/vendor/` and ported code are excluded; see [NOTICE](NOTICE). Builds ship the third-party libraries' license notices.
