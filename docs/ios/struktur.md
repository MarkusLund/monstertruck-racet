# Struktur for nettutgave og iPhone/iPad-app

Ett spill, to innganger. Simulering, tegning, lyd og meny er felles. Alt som skiller nett og app ligger bak ett objekt, `platform`, som inngangen lager og gir til `start(platform, params)`.

**Status 30. desember 2026:** P1–P8 er gjennomført, og feilene i del 6 er rettet, bortsett fra «Ulike JS-motorer», som må prøves på en enhet. Resten av teksten er planen slik den var, så del 6 beskriver koden før arbeidet.

Planen bygget på lesing av koden. Protokoll og bro mot Swift står i [flerspiller.md](flerspiller.md) (del 6), og grafikknivåer og krav til skallet i [rammeverk-og-ytelse.md](rammeverk-og-ytelse.md). Er noe ulikt, gjelder de for innhold og denne for hvor koden skal ligge.

## 1. Mapper

### Er flyttingen verdt det?
Delvis. En grensesjekk kunne fulgt importene fra `server/worker.js` uten å flytte noe. Vi flytter likevel to grupper: `src/` har over 60 filer på ett nivå, `biomes/` blander simulering og three.js, og reglene «ikke DOM her» og «three.js bare her» blir synlige i stien. Det er ren mekanikk: importstier i kilder, 89 linjer i `tests/` og 5 i workeren. Lyd, HUD, meny, inndata og nett blir liggende i `src/`. Mellom dem er det ingen grense å håndheve, så egne mapper ville bare gitt støy.

### Etter
```
index.html                 én side for begge utgavene (inngangen byttes av Vite, se del 3)
src/
  main.js                  felles oppstart og bildeløkke: start(platform, params)
  host.js client.js lobby.js screen.js prefs.js util.js testhooks.js     NYE, fra main.js (del 2)
  net.js interp.js                                   nett (felles klient mot WebSocket/WebRTC)
  input.js rumble.js                                 inndata
  sound.js engine-sound.js music.js                  lyd
  menu.js hud.js stats.js moves.js minimap.js racecenter.js records.js style.css    UI
  campaign.js campaignscreen.js campaignmap.js campaignicons.js figures.js progress.js campaign.css    kampanjen (kom senere, se docs/kampanje.md)
  sim/     ai biomes evlog fences game pads powerups setup surfaces terrain track tracknames truck trucks wrecks
           version (NY i P6)
  sim/biomes/     by fjord host mane orken sno strand vulkan
  render/  biome-visuals chasecam countdown fencemesh fx propmesh quality render roadmesh roadside scenery scenery-util
           skidmarks sky truckfigures truckgeo truckmesh truckpaint truckparts truckportrait wreckmesh
  render/biomes/  by-visual fjord-visual glow host-visual landscape-util mane-visual orken-visual sno-visual
                  strand-visual vulkan-visual
  web/     main.js platform.js (NYE)  joycon.js (flyttet)
  app/     main.js platform.js connect.js screen.js gfx.js app.css (NYE)  native.js nearby.js touch.js (flyttet)
           pad.js (NY i P7: iPhone som kontroller)
server/    relay.js joycon.js worker.js              uendret plass (relay og joycon: bare dev, worker: Cloudflare)
ios/       project.yml Sources/*.swift Assets.xcassets   www/ (bygget, ikke i git)
```
Før: alle filene over uten merket NY ligger flatt i `src/` og `src/biomes/`. `src/camera.js` slettes: ingen importerer den.

### Avhengighetsregler
| Mappe | Kan importere |
|---|---|
| `sim/` | bare `sim/`. Ingen DOM, ingen three |
| `render/` | `sim/`, `render/`, `three` |
| `src/*.js` | `sim/`, `render/`, `src/*.js`. Aldri `web/`, `app/` eller `three` |
| `web/` | alt unntatt `app/` |
| `app/` | alt unntatt `web/` |
| `server/worker.js` | bare `sim/` |

## 2. main.js deles

### Felles kontekst
`start()` lager `ctx` og gir den til fabrikkene. Det er ett vanlig objekt, ingen klasse:
```js
ctx = { platform, params, manual, room, role, watch, base, game, input, renderer, sound, stats,
        net: null, menu: null, emit: null }   // de tre siste settes av start() før løkka går
```
`emit(events, seed, n, time)` er dagens `raceEvents`. Funksjonskroppene flyttes ordrett, og bare fribrukte navn blir `ctx.x`.

### Moduler
| Fil | Eksporterer | Eier (tilstand) | Fra dagens main.js |
|---|---|---|---|
| `util.js` | `$ esc clamp setText setClass IDLE` | ingenting | hjelperne |
| `prefs.js` | `saved`, `save(changes)`, `savedInt(v, max, fallback)`, `playerId()` | `monstertruck.setup.v1`, `monstertruck-pid` | `SAVE_KEY`…`savedInt`, `playerId` |
| `lobby.js` | `menuKeys(ctx, pads)`, `turnKeys(input, layout)`, `keysText(layout, pad, keyboard)`, `padMenus(input)` | ingenting | samme navn |
| `host.js` | `createHost(ctx)` | dagens `host` (uten `info`), `hadPads`, `lastInputs` | `keyboardSeatFree`…`hostMessage`, vertens `act`, `hostMenu`, `simStep`, `hostView` |
| `client.js` | `createClient(ctx)` | dagens `client`, `snapDelay`, `delayAt`, `lastInputs`, `restart` | `clientMessage`, `wishTruck`, `lobbySetup`, klientens `act`, `sendAi`, `clientMenu`, `clientInput`, `updateSnapDelay`, `clientStep`, `clientView`, `inLobby`, `spectating` |
| `screen.js` | `createScreen(ctx, side, client)` → `{ update(views, now, force), truckName(i), note(note), toast(text) }` | `huds viewsKey lastKey menuAt centerAt joinText raceCenter toastTimer` | HUD-delen, `renderResults`, `renderClientPanel`, `toast` |
| `testhooks.js` | `installHooks({ ctx, host, client, interp, screen, side, draw })` | setter `window.__game` | nederste del, ordrett |
| `main.js` | `start(platform, params)` | `acc last clock`, `interp`, forhåndsvisning av bane, lyd, feilsøkingsvisning | resten (`resize`, `emit`, `feel`, `previewTrack`, `updateAudio`, `updateDebug`, `frame`) |

Både `createHost` og `createClient` kalles alltid, uansett rolle: `state()` og `advance()` i krokene leser og kjører vertsdelen også på en klientside. `side = role === 'host' ? host : client`.

### Det `host` og `client` har felles
| Medlem | host | client |
|---|---|---|
| `state` | dagens `host`-objekt (`__game.host`) | dagens `client`-objekt (`__game.client`) |
| `handlers` | `{ message }` | `{ open, close, message }` |
| `act` | dagens vertsvariant | dagens klientvariant |
| `menuView()` | `hostView`, eller `null` utenfor menyen | `clientView`, eller `null` utenfor lobbyen |
| `setup` (getter) | `state.setup`, eller banen i kampanjen når den er åpen | `state.setup` i lobbyen, ellers `null` |
| `campaign` (getter) | kampanjeløpet som kjøres, ellers `null` | `{ boss }` når verten kjører et kampanjeløp, ellers `null` |
| `bots()` | `countAi(state.slots)` | `state.ai` |
| `views()` | alle truckene. Med `platform.ownViews` og i kampanjen: se under | dagens `currentViews` for klienten |
| `listeners()`, `throttles()` | de lokale plassene, gass for alle | egen truck |
| `firstTruck()` | trucken til lokal plass `k === 0`, ellers -1 | `slot` når `status === 'playing'`, ellers -1 |
| `padsFor(truck)` (`null` = alle) | dagens `own` i `feel` | `[0, 1]` for egen truck eller `null`, ellers `[]` |
| `again()`, `toMenu()` | `startRace`, `goMenu` | `send({ t: 'start' })`, `send({ t: 'menu' })` |
| bare her | `step()` (= `simStep`), `setAi(n, lvl)` | `frame(now, dt)` (= `clientStep`), `inLobby()`, `spectating()`, `debugText()` |

`host.views()` med `ownViews` gir truckene med `kind: 'local'` (og fra P7 `peer.pad`). Er det ingen slike, gir den alle. I menyen er det alltid bare truck 0.

### Plattformobjektet
Felles kode spør aldri «er dette appen?». Den kaller disse, og alt etter streken er valgfritt (`platform.x?.()`):
| Felt | web | app |
|---|---|---|
| `role` | `?role=`, ellers vert på localhost, ellers klient | `?role=client`, ellers vert |
| `keyboard` | `true` | `false`: spiller 2 finnes bare med kontroller, tastaturet får aldri plass 5, teksten er «Styrer på skjermen» |
| `bridge` → `input.bridge` | `JoyconBridge` på localhost uten `?manual`, ellers `null` | `NativePads` |
| `connect(role, handlers, pid)` → nett eller `null` | `Net` når `!manual || room`. Vert: henter også `/api/info` hvert 5. s | `NativeNet`, eller `Net` mot Cloudflare |
| `hostJoin({ peers })` → `{ menu, bar }` (HTML og ren tekst) | dagens tekster («Andre blir med ved å åpne …», `bar` = «Bli med: …») | knappen «Spill sammen», `bar: ''` |
| `clientJoin({ cloud, room })` → HTML | lenken når `cloud`, ellers `''` | knappen «Forlat spillet» |
| — | — | — |
| `solo` | `true` med `?kampanje`: vert uten nett, og kampanjen åpnes med en gang | mangler |
| `savedGame()`, `saveGame(text)` | mangler: fremgangen i kampanjen ligger bare i `localStorage` | kopien Swift har, som tekst eller `null`, og lagring av en ny |
| `loadCampaign()`, `leaveCampaign()` | laster siden med og uten `?kampanje`. Den første er for klienter, den andre er `null` uten `solo` | mangler: klienter har ikke knappen |
| `touch` → `input.touch` | mangler | `TouchControls` |
| `ownViews` | mangler | `true` |
| `gfx` | mangler (= dagens grafikk) | fra `gfx.js` |
| `overlay` `{ open, nav(dir, confirm, back) }` | mangler | `NearbyPanel`. Er den åpen, får den tastene først i `hostMenu` |
| `mount({ role, net, input, again, toMenu })` | mangler | kobler knappene, kalles én gang etter `connect` |
| `update({ live, truck, peers, menu })` | mangler | berøringskontroller, «Avslutt» og nærpanelet. Kalles fra `updatePanels` med `truck: side.firstTruck()` |
| `stage(live)` | mangler | holder skjermen våken. Kalles når `#stage` skifter klasse |
| `haptic(strong, weak)` | mangler | vibrasjon i telefonen. Kalles fra `feel` når hendelsen gjelder `side.firstTruck()` eller alle |

`pid` er `null` når `watch` er satt. Et nett-objekt har `role`, `room`, `connected`, `direct` og `send(msg)`, og leverer til `handlers.message`. Game Center kan senere bli enda et slikt objekt i `app/connect.js`.

Rekorder og valg har ingen egen krok: `localStorage` virker i begge når appen bruker en fast adresse (se 6.2).

### Må ikke endre seg
- `base = Math.floor(Math.random() * 2 ** 31)` er det første `Math.random`-kallet. Plattformen kan ikke bruke `Math.random` før det.
- `Input` registrerer sine lyttere før `main.js` registrerer sine. `requestAnimationFrame(frame)` kommer før første `screen.update()`.
- `updateHud()` uten argumenter tegner alt på nytt (`force = true`). Testene bygger på det.
- `__game` har de samme feltene, og `host`/`client` er selve tilstandsobjektene, ikke det fabrikken returnerer.
- `host.step()` tømmer `game.events` etter hvert steg, og `emit` kalles før.

## 3. Bygg

Én `index.html`, tilbakestilt til slik den er i `HEAD`, med inngangen `/src/web/main.js`. All app-markup lages av `app/screen.js`. `vite.config.js` blir en funksjon, resten av innholdet beholdes:
```js
// Appen bruker samme side som nettet, men en annen inngang. ?app viser den i en vanlig nettleser under utvikling.
const appEntry = (always) => ({ name: 'app-inngang', transformIndexHtml: { order: 'pre', handler: (html, ctx) =>
  (always || /[?&]app\b/.test(ctx.originalUrl || '')
    ? html.replace('/src/web/main.js', '/src/app/main.js').replace('initial-scale=1', 'initial-scale=1, viewport-fit=cover') : html) } });
export default ({ mode }) => ({
  plugins: [relayPlugin(), appEntry(mode === 'app')],
  optimizeDeps: { entries: ['index.html'] },
  ...(mode === 'app' ? { base: './', build: { outDir: 'ios/www' } } : {}),
  /* cacheDir, server og preview som i dag, pluss server.watch.ignored: ['**\/ios/**', '**\/.claude/**'] */
});
```
Uten `optimizeDeps.entries` leter Vite etter alle `*.html` under prosjektet, også i `ios/www` og `.claude/worktrees`.

| Kommando | Gjør | Ut |
|---|---|---|
| `npm run build`, `npm run deploy` | som i dag, bare nett | `dist/` |
| `npm run build:app` | `vite build --mode app` | `ios/www/` |
| `npm run ios` | `npm run build:app && xcodegen -s ios/project.yml && open ios/Monstertruck.xcodeproj` | Xcode |

`wrangler.jsonc` endres ikke: den publiserer `./dist`, og der havner aldri appen.

**Xcode.** `ios/project.yml` tar med `www` som mappereferanse (`type: folder`, `buildPhase: resources`). Node kjøres ikke fra Xcode, fordi node ofte ligger i en skallspesifikk sti (fnm). I stedet stopper et lite `preBuildScript` bygget når spillet er eldre enn kilden. `ENABLE_USER_SCRIPT_SANDBOXING: NO` og `basedOnDependencyAnalysis: false`.
```sh
cd "$SRCROOT/.." && [ -z "$(find src index.html -newer ios/www/index.html | head -1)" ] || { echo "error: Kjør npm run build:app"; exit 1; }
```
`.gitignore` får `ios/www/`, `ios/*.xcodeproj/`, `ios/build/` og `.claude/worktrees/`.

### Kontrakten mellom JS og Swift
Tabellen «Bro-API» i `flerspiller.md` gjelder. JS sender `webkit.messageHandlers.monstertruck.postMessage({ c, … })`, og Swift kaller `window.__native(type, …verdier)`. Denne planen legger til:
- `ready` (JS → Swift): første melding ved hver innlasting. Swift stopper da vertskap, leting, tilkobling og vibrasjon fra forrige side.
- `v` i `host`, `browse` og `join` er `SIM_VERSION` (P6). `ok` i `rooms` betyr samme `v`.
- `pads` (Swift → JS): `[{ slot, id, a: [4 akser], b: [17 verdier 0–1] }]` i standard rekkefølge. `rumble` kommer hvert 150. ms, og 0/0 stopper.
- `window.__device`: Swift setter grafikknivå, varme og strømsparing før siden lastes. Endringer kommer som `device`.

## 4. Grensesjekk

`tests/grenser.spec.js`, uten nettleser (tar ikke imot `page`):
1. Les alle `.js` i `src/` og `server/worker.js`. Finn `from '…'`, `import '…'` og `import('…')`.
2. Løs relative stier og sjekk at filen finnes. Slå opp i tabellen fra del 1. Feilmeldingen er `src/menu.js importerer src/app/native.js: felles kode kan ikke bruke plattformkode`.
3. I `sim/`: fjern kommentarer og avvis `/\b(window|document|navigator|localStorage|location)\s*(\.|\?\.|\[)/`. Bare ordet er ikke nok, `track.js` har en parameter som heter `window`.
4. I `src/*.js`: avvis `webkit.messageHandlers` og `__native`.

Punkt 2 dekker også at nettutgaven ikke laster app-kode og omvendt, fordi alt den laster nås gjennom importer.

## 5. Arbeidspakker

```
P0 → P1 → P2 → P3, P4, P5, P6 (parallelt) → P7 → P8
```
Hver agent har egen worktree og egen `TEST_PORT`, `--workers=2`. P3–P7 endrer bare filene de eier. Trenger noen mer, melder de fra i stedet for å endre.

**P0 Rydding (hovedagenten).** Avgjør om `tests/zz-err.spec.js` og `playwright.gpu.tmp.config.js` kan slettes (de ser ut som feilsøkingsrester). Legg `.claude/worktrees/` i `.gitignore` og commit det påbegynte arbeidet på `ios-app`, så worktrees har noe å starte fra. Kjør hele testpakken én gang og noter resultatet som fasit.

**P1 Flytting (én agent, ren flytting).** Eier alt i denne fasen.
- Flytt `sim/`, `render/`, `web/joycon.js` og `app/{native,nearby,touch}.js` etter del 1 med `git mv`. Slett `camera.js`.
- Skriv et engangsskript (ikke i git) som regner om alle relative importer ut fra gammel og ny plass, og bytter `/src/navn.js` og `src/navn.js` i `src/`, `server/`, `tests/`, `CLAUDE.md` og `README.md`. Husk `host-visual.js` → `../../sim/biomes/host.js`. Ingen andre linjer endres.
- Alle `import('/src/…')` i testene må peke på samme sti som spillet laster. Ellers får `terrain.js` to utgaver med hver sin `active`-tilstand.
- Lag `tests/grenser.spec.js` med reglene for `sim/`, `render/`, `three` og workeren.
- Verifiser: `grenser`, `worker-lobby`, `bro-og-nett`, `kjorefolelse`, `banevariasjon`, `joycon`, så hele pakken. `npm run build`, og `npx wrangler deploy --dry-run`.

**P2 Oppdeling og plattform (én agent, omskriving, den vanskeligste: bruk den sterkeste modellen).** Eier `src/*.js`, `web/`, `app/`, `index.html`, `vite.config.js`, `package.json`, `.gitignore`, `tests/grenser.spec.js`. To commiter:
- a) Plattformobjektet, de to inngangene og Vite. `index.html` og `menu.js` settes tilbake til `HEAD` (knappene i appen bruker `data-tap`, så menyen trenger ikke kjenne dem). I `native.js` blir `port` en tom mottaker når `webkit` mangler, så `app` aldri er `null`. `app/main.js` laster `../main.js` med `import()`, så P7 kan velge en annen side. `app/platform.js` setter bare sammen delene og skal ikke trenge endring senere: `connect.js` (`connect`), `screen.js` (`touch overlay mount update stage haptic hostJoin clientJoin`), `gfx.js` (`gfxFor(device)`, gir foreløpig `undefined`). `render.js` får `constructor(canvas, gfx = {})` uten å bruke `gfx`.
- b) Oppdelingen i tabellen i del 2. Ordrett flytting av funksjoner. Ingen forbedringer underveis.
- Utvid grensesjekken med reglene for `web/` og `app/`. Lag `tests/app-helpers.js` med `mockApp(page)`: falsk `webkit.messageHandlers`, sendte meldinger i `window.__posts`, og `openApp(page, query)` som åpner `/?app&manual=1&…`. Én røyktest i `tests/app.spec.js`: appen starter alene uten delt skjerm og uten JS-feil.
- Verifiser: etter a) `game`, `oppsett`, `multiplayer`, `spectate`, `joycon`, `rumble`, `tastatur`, `velg-spillere`, `fem-spillere`, `ai-menu`. Etter b) hele pakken, resultatet skal være likt P0. `grep -c messageHandlers dist/assets/*.js` skal gi 0.

**P3 Skjermen i appen.** Eier `app/{screen,touch,nearby}.js`, `app/app.css`, `tests/app-skjerm.spec.js`.
- All CSS mangler (6.1). `#touch` med `touch-action: none`, safe-area på alle kanter, oppsettskjerm for liggende iPhone (844×390 og 932×430) og iPad (1180×820). Treffpunkter minst 44 px. Skjul `kbd`-hint uten kontroller.
- `mount` låser opp lyden på `pointerup` (6.2). Rett markøren og kontrollerinngangen i nærpanelet (6.3).
- Test: finger på gass og hopp samtidig, «Avslutt» krever to trykk, nærpanelet med kontroller, skjermbilder i tre størrelser.

**P4 Swift-skallet.** Eier hele `ios/`. Avhenger bare av kontrakten i del 3. iOS 26+. `WKURLSchemeHandler` for `monstertruck://app/`, nettverk, kontrollere, vibrasjon. Verifiser med `xcodebuild` mot simulator og to enheter.

**P5 Grafikknivåer.** Eier `render/`, `main.js`, `app/gfx.js`, `tests/gfx.spec.js`.
- Tabellen i `rammeverk-og-ytelse.md` del 6 blir feltene i `gfx`. Standardverdiene i `render.js` er dagens tall, så nettutgaven er lik uten `gfx`. `preserveDrawingBuffer` er `true` på nett og `false` i appen. `AdaptiveQuality` beholdes oppå og får målet for bildetid inn. `main.js` får bildetaket i menyen (`gfx.menuFps`).
- Omlegging av skyggepassene er en egen prototype etterpå. Den endrer også nettet og trenger eierens ja.
- Verifiser: `render`, `fx`, `truckmesh`, `trucks`, `gfx`.

**P6 Nett i appen.** Eier `net.js`, `app/{connect,native}.js`, `sim/version.js`, `server/worker.js`, `client.js`, `tests/app-helpers.js`, `tests/{app-nett,versjon}.spec.js`.
- `Net` får `server = null` som siste parameter (`wss://vert`), satt før `open()`. Appen velger Cloudflare med `?role=client&net=1&room=KODE`. Serveradressen er en konstant i `connect.js`.
- `SIM_VERSION` og `SIM_PRINT` i `version.js`. Workeren legger `v` i `hello`. Er den ulik, viser klienten «Oppdater appen» (nett: «Last siden på nytt») og blir ikke med. Mangler `v`, godtas alt. `versjon.spec.js` regner et avtrykk av banene for frø 7–14 (avrundet), `TRUCK_FIELDS` og nøklene i `snapshot()`, og krever ny versjon når det endres.
- `ready` først i `native.js`. `FakeNet`: `mockApp` kobler to sider med `BroadcastChannel`. Avvis meldinger som ikke er på lista over klientmeldinger (6.3).
- P2 lager tomme `joinCloud(kode)` og `newCode()` i `connect.js`. P6 fyller dem (minst 6 tilfeldige tegn), P3 lager feltet som kaller dem.
- `in` får løpenummer og hopptelling (`k`, `jn`) og høyst 30 per sekund, bare når klienten er i appen. Workeren og verten godtar begge former.
- Verifiser: `multiplayer`, `spectate`, `bro-og-nett`, `worker-lobby`, `app-nett`, `versjon`.

**P7 iPhone som kontroller (etter P3 og P6).** Eier `app/{pad,main,native}.js`, `host.js`, `tests/app-kontroller.spec.js`.
- `?role=pad&join=ID` laster bare `pad.js`: berøringskontroller, truckvalg og vibrasjon, uten three.js og simulering.
- Meldingene `pad`, `nav`, `padst`, `buzz` og `bye` etter `flerspiller.md`. `peer.pad` gir trucken egen rute på iPaden, og `listeners()` og `views()` regner den som lokal. Øyeblikksbilder går i én sending med `not: [kontrollerne]`. Ikke send bildet én gang per spiller: løpenummeret `q` må øke med 1 per bilde, ellers går klientens buffer feil.
- Rett i `host.js`: `IDLE` etter 500 ms uten `in` (gjelder bare apper), `l0` tas ut når første `pad` kobler til, og `truck` med ønsket modell (`m`) lagres også midt i et løp.
- Verifiser: `app-kontroller`, `multiplayer`, `velg-spillere`, `hud`.

**P8 Dokumentasjon og sluttsjekk.** Eier `CLAUDE.md`, `README.md`. Fillisten i CLAUDE.md erstattes av mappereglene i del 1, og `main.js`-omtalen av tabellene i del 2. Nytt avsnitt om appen (bygg, kontrakt, `?app`). README: strukturen og `npm run ios`. Så hele pakken i fire deler, og en runde mot `npm run cf:dev`.

## 6. Feil og løse ender i dagens app-kode

### 6.1 Synlig nå, også på nett
- **All CSS mangler.** `style.css` er urørt. `.hidden` er ikke en generell klasse (bare `.overlay`, `.setup` med flere har den), så `#touch`, `#quit` og `#after` skjules aldri. De to første ligger bak lerretet, men «Avslutt» kan få fokus med Tab.
- **Nettutgaven er endret.** Alle klienter ser «Forlat spillet», og den går til adressen uten `?room=`, altså rommet `main`. Resultatskjermen viser «Kjør igjen» og «Bytt bane» også til gjester, og hjelpen omtaler tommelstyring. P2a fjerner alt dette.
- `nearby.js`, `native.js` og `touch.js` lastes på nett, og `NearbyPanel` lages der selv om den aldri vises.
- `viewport-fit=cover` uten safe-area-CSS legger nettutgaven under hakket på iPhone.

### 6.2 Vil ryke i appen
- **Delt skjerm mot boter.** Verten tegner én rute per truck, også boter og spillere med egen skjerm. En iPhone alene mot én bot får to ruter, og en vert med tre venner får fire. Løses med `ownViews`.
- **Baneversjon.** Klientene bygger banen selv fra frøet. Deployes en endret bane, ser eldre apper feil bane mot Cloudflare. `SIM_VERSION` gir en tydelig beskjed, men App Store-kø betyr at slike endringer stenger ute eldre apper til de er oppdatert. Det bør eieren vite før hver deploy.
- **Ulike JS-motorer.** `Math.sin` o.l. kan avvike i siste siffer mellom Safari og Cloudflare. Sammenlign avrundet avtrykk av banene for frø 1–500 i begge før nettspill slippes.
- **Lyd.** `unlock` henger på `pointerdown`, som ikke regnes som brukerhandling ved berøring. Bruk også `pointerup`, og sett `mediaTypesRequiringUserActionForPlayback = []` i Swift. Ikke sett lydkategorien der, WebKit gjør det selv.
- **Adressen.** `type="module"` virker ikke fra `file://`. Skjemaet må svare med riktig MIME-type og se bort fra `?role=…`. Navnet må aldri endres, ellers mister spillerne rekordene. `clientView` viser en lenke med `location.origin`: appen skal vise romkoden i stedet.
- **Minne.** Ingen håndterer at WebGL-konteksten forsvinner. Se `rammeverk-og-ytelse.md` del 2.
- **Bakgrunn.** Går vertens app i bakgrunnen, stopper løpet for alle. Klientene bør få `hostgone`.

### 6.3 Mindre
- Rollebytte laster siden på nytt, men ingen melding ber Swift rydde. Den gamle verten ville fortsatt vært synlig (`ready` løser det).
- Nærpanelet kan ikke åpnes med kontroller. Markøren starter usynlig på «Tilbake», så første ✕ lukker panelet. Start på «Åpne for andre», og åpne med L2 fra menyen.
- `NativeNet` lar en klient sende `{ t: 'peer', open: false }` og koble ut andre. Det samme gjelder WebRTC-kanalen i `net.js` i dag. Godta bare `in watch ai set truck start menu` fra klienter (P7 legger til `pad nav bye`).
- En spiller som kommer tilbake til et løp i appen får trucken igjen, men `peer.truck` og `peer.watch` er borte. `watch` sendes på nytt ved `hello`, men `hostMessage` ser bort fra `truck` utenfor menyen, så valget av truck går tapt til neste lobby (P7).
- Verten på relayen starter løpet. «Kjør igjen» hos en gjest i appen skal derfor være skjult, som på nett.
- `.claude/worktrees/` er ikke ignorert og kan bli med i en `git add -A`.
