# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Monstertruck-racet: 3D-racing i nettleseren (three.js, Gamepad API) for 1–5 spillere på delt skjerm og/eller flere maskiner. Ren JavaScript (ES-moduler), ingen TypeScript, ingen linter og ingen byggetrinn utover Vite. UI-tekst, kodekommentarer, testnavn og commit-meldinger skrives på norsk (en test i `game.spec.js` sjekker at all synlig tekst er norsk).

## Kommandoer

```bash
npm start                 # Vite-utviklingsserver (port 5173) med flerspiller-relay; localhost blir vert
npm run build             # statisk bygg til dist/
npm test                  # alle Playwright-tester
npx playwright test tests/game.spec.js            # én fil
npx playwright test tests/game.spec.js -g "mynter"       # tester med navn som matcher
TEST_SEED=3 npx playwright test tests/terrain.spec.js    # annen bane (standard-frø er 7)
# hele pakken i parallelle deler (hver TEST_PORT får egen server, eget hurtiglager og egen resultatmappe):
TEST_PORT=5331 npx playwright test --shard=1/4 --workers=3
npm run cf:dev            # bygg + wrangler dev på :8787 (åpne med ?role=client, ellers blir localhost vert)
npm run deploy            # bygg + deploy til Cloudflare
npm run tunnel            # cloudflared-tunnel mot :5173 (adressen vises på startskjermen)
```

Playwright starter selv en egen Vite på port 5199 (`reuseExistingServer`) og bruker `channel: 'chrome'`, så Google Chrome må være installert. Headless Chromium rendrer med programvare og er tregt; derfor styrer testene tiden selv.

## Arkitektur

### Simuleringen er ren og delt
`src/game.js` (`Game`) og det den importerer (`truck.js`, `track.js`, `tracknames.js`, `setup.js`, `trucks.js`, `terrain.js`, `biomes.js` og `biomes/<navn>.js`, `surfaces.js`, `wrecks.js`, `fences.js`, `pads.js`, `powerups.js`), pluss `ai.js` og `evlog.js`, er ren spillogikk uten DOM eller three.js. Den samme koden kjøres både i nettleseren (`src/main.js`) og i Cloudflare-workeren (`server/worker.js`). Ikke importer three.js, `window` eller DOM i disse filene. Alt som er visuelt ligger i `render.js` (scene, skygger, ruter), `roadmesh.js`, `roadside.js`, `scenery*.js`, `biomes/<navn>-visual.js`, `sky.js`, `truckmesh.js` (aktør og bevegelse), `truckgeo.js`/`truckfigures.js`/`truckparts.js`/`truckpaint.js` (karosserier og lakk), `truckportrait.js` (bildene i menyen), `propmesh.js` (mynter, bokser, raketter, feller), `wreckmesh.js`, `fencemesh.js`, `fx.js`, `skidmarks.js`, `chasecam.js`, `quality.js` (senker oppløsningen når det går tregt) og `countdown.js`. HUD-en ligger i `hud.js`, `stats.js` (stilpoeng og rundetider, telles lokalt fra hendelsene), `moves.js` (figurene på hjelpesiden), `menu.js` (oppsettskjermen), `minimap.js` (banekart) og `racecenter.js` (f.eks. `fences.js` = kollisjonslogikk, `fencemesh.js` = geometri). Lyden ligger i `sound.js`, `engine-sound.js` og `music.js`.

- Fast tidssteg `DT = 1/60`. `game.step(inputs)` tar én input per truck (`{ throttle, steer, brake, jump }`).
- Tilstander: `menu` → `countdown` → `racing` → `finished`.
- Simuleringen legger hendelser i `game.events` (lyd/effekter). Kalleren tømmer listen etter hvert steg og sender dem videre i øyeblikksbildet (`s.ev`).

### Determinisme fra ett frø
Bane, terreng, gjerder og mynter genereres fra `game.seed` med `mulberry(seed)`. Klienter mottar bare frøet og bygger identisk bane selv (`applySnapshot` kaller `newRace(sn.seed)` når frøet endres). Ny tilfeldighet i banegenereringen må bruke den seedede generatoren som sendes inn, aldri `Math.random`. `terrain.js` har modulnivå-tilstand (`active`) som settes av `setTerrain`; `groundHeight` m.fl. leser fra den. Flere rom deler modulen i Cloudflare-workeren, så hvert `Game` har sitt eget `game.terrain`, og `useTerrain(game.terrain)` kalles før det regnes (`step`, `applySnapshot`, `giveItem`, `tick` i workeren). Biomene i `biomes/<navn>.js` skal ikke ha egen modultilstand: bruk `water` og `mem` som `shape()` får.

### Baner og biomer
- `biomeForSeed(seed)` = `BIOMES[(seed + 1) % 8]`: fjord (7), ørken (8), snø (9), strand (10), vulkan (11), høst (12), måne (13, `gravity` 0,55), by (14). Tallene er frø som gir biomet.
- `STYLES` i `track.js` har seks karakterer (`fart`, `teknisk`, `atter`, `motocross`, `fjellpass`, `rundbane`). Veibredden varierer: bruk `track.pts[i].hw` eller `halfWidthAt(track, s)`, ikke `track.halfWidth` (bare nominell).
- Ramper kan dekke bare en del av bredden (`lat0`/`lat1`). `heightAt` = rampe + brodekke, `deckAt` = bare brodekket. Høyde over underlaget er `t.y - t.floor`; `clearance(t)` måler fra bakken og er feil på broer.
- Feller og raketter har `deck` (brodekkets høyde), så de bare treffer på sin egen vei der banen krysser seg selv.

### Kjøreregler (truck.js)
Drift i tre nivåer (`DRIFT_TIERS`) gir turbo når den slippes, og hopp-drift lader raskere. Hopp i lufta gir triks (`trick`, `trickKind`), ren landing gir turbo. Rakettstart krever at gassen trykkes inn de siste `START_WINDOW` sekundene (AI-en får derfor også input under nedtellingen). Vrak (`game.wrecks`) knuses og kommer tilbake hver runde. Den som er truffet er immun en liten stund (`immune`).

### Nettverk: to servermodi, samme protokoll
1. **Vite-relay** (`server/relay.js`, Vite-plugin): «dum» videresending per rom. Én nettleser er vert (localhost, eller `?role=host`), kjører simuleringen i `main.js` (`simStep`, `hostMessage`) og sender øyeblikksbilder. Serveren har også `/api/info` (LAN- og tunneladresser).
2. **Cloudflare** (`server/worker.js`): ett Durable Object (`GameRoom`) per rom kjører simuleringen selv. Alle nettlesere er klienter. Spillere identifiseres med en fast `pid` fra localStorage, så en ny innlasting gir tilbake samme truck.

Klientsiden (`clientMessage`/`clientStep` i `main.js`) er den samme i begge modi. Meldingstypene (`hello`, `host`, `hostgone`, `peer`, `lobby`, `assign`, `full`, `snap`, `in`, `watch`, `start`, `restart`, `rtc`, `ai`, `set`, `truck`, `ready`, `go`, `menu`) må holdes i synk mellom `main.js`, `relay.js` og `worker.js` når protokollen endres.

`src/net.js`: WebSocket for lobby og signalering, pluss forsøk på direkte WebRTC-datakanal (uordnet, uten gjensending) for `snap` og `in`. Faller tilbake til WebSocket. Øyeblikksbilder har løpenummer `q`, og gamle bilder kastes.

Cloudflare-lobbyen (kun `worker.js`; mangler `lobby` feltet `rdy`, er det verten som starter løpet): `ready` (klient → server) veksler spillerens klar-markering (Enter/kontroller-bekreft), og løpet starter når alle ikke-tilskuere er klare (alene: umiddelbart). `go` («start nå», tasten `S`) tvinger start. `lobby` har feltet `rdy` (0/1 per spiller, samme rekkefølge som `you`). `start` brukes fortsatt for «finished → nytt løp». En spiller med `pid` som kobler til mens et løp pågår overtar den første AI-trucken, så botene fortsatt ligger sist (`assign` + `lobby`); finnes ingen, ser hen på som før.

### Oppsettskjermen (menu.js og setup.js)
`#menu` er den samme for verten og for klienter i en lobby. `Menu` eier bare visningen og markøren: `main.js` gir den alt i `menu.render(hostView() | clientView())` og får valgene tilbake gjennom `act`. Piltaster, d-pad og stikke endrer valget med en gang, og Enter/✕ starter alltid løpet uansett hvor markøren står. Hver kontroller styrer sin egen spiller: □/L1/R1 bytter truck, ○ går ut eller blir med. På tastaturet bytter `Q`/`E` truck (`,`/`.` for spiller 2). `R`/△ = nye forslag, `H` = hjelp.
- `setup.js` er ren og brukes også av workeren. Oppsettet er `{ biome, seed, deal, laps }` (`null` = tilfeldig). Alt fra nettet og `localStorage` går gjennom `mergeSetup`. Baneforslagene regnes ut fra `biome` og `deal`, så alle i lobbyen ser de samme kortene.
- To kan ikke ha samme truck: `assignTrucks` fordeler dem i plassrekkefølge (botene tar resten) og `nextTruck` hopper over opptatte. Modellen (`truck.model`, indeks i `TRUCKS`) er bare utseende, og fargen følger plassen. Rendereren bygger aktøren på nytt når modellen endres.
- Rundetallet er `game.laps` (1, 3 eller 5). `LAPS` er bare standarden. Rekorder lagres per rundetall (`records.js`).
- Valgene huskes i `localStorage` (`monstertruck.setup.v1`). `lobby` har feltene `set`, `trucks` og (Cloudflare) `fresh`: er rommet urørt, legger den første spilleren inn valgene sine. `menu` (etter målgang) tar rommet tilbake til oppsettet.

### Fem spillere (fire kontrollere + tastatur)
`MAX_PLAYERS = 5`. Er alle fire kontroller-plassene (`input.pads`) fylt, blir tastaturet en egen spiller 5 (`KEYBOARD_SEAT`, `keyboardSeatFree` i `main.js`) og spiller 1–2 har ingen taster.

Tastene følger hvem som er med (`keyboardLayout` i `input.js`, settes i `input.keys` ved løpsstart): er bare én av spiller 1–2 med, eller er tastaturet spiller 5, gjelder `SOLO_KEYS` (piltaster eller WASD, mellomrom = hopp). Er begge med, har spiller 1 `LEFT_KEYS` (WASD, mellomrom) og spiller 2 `RIGHT_KEYS` (piltaster, høyre ⇧; også mellomrom når bare spiller 1 har kontroller). En klient har alltid `SOLO_KEYS`. Ikke bruk ⌘ eller ⌥ som spilltaster (⌘W lukker fanen). Etter målgang starter ikke mellomrom et nytt løp, siden det er hoppknappen.

Fem ruter bruker 3×2-oppsett (`layoutViews`) der den sjette ruta har tilskuerpanelet (`#racecenter.n5`). Arrayer per truck i `render.js`/`fx.js` må ha fem elementer.

Lobbyen hos verten (`main.js`): `seats()` lister alle som kan være med (lokale plasser og fjernspillere), og `host.off` holder dem som er tatt ut (× på plassen, ○ på spillerens egen kontroller, eller `P` for spiller 2, eller spiller 5 når tastaturet har egen plass). `lobbySlots()` = de som er med + boter. `host.ai` er antallet boter som faktisk er med: `fitAi()` senker det når en spiller tar en plass, og en plass som blir ledig fylles ikke av en bot av seg selv. Klikk på en ledig plass legger til en bot, × på en bot fjerner den.

### Joy-Con 2 via UDP-bro
`server/joycon.js` (Vite-plugin, bare dev) leser UDP fra switch2mac («Finally the Controller Works») på 127.0.0.1:24800–24803 og sender tilstanden over WebSocket `/joycon` (kun loopback). `src/joycon.js` (`JoyconBridge`, kun på localhost uten `?manual`) gjør hver kontroller om til et Gamepad-lignende objekt (indeks 100+plass, `mapping: 'standard'`) som `Input.poll` blander inn med `navigator.getGamepads()`. Brukes når appen ikke kan lage virtuelle gamepader (mangler Apples HID-entitlement, se issue #3 hos switch2mac). Enkelt Joy-Con holdt sidelengs: stikken styrer (som Mario Kart), knappen til høyre = gass, SL eller knappen nedenfor = brems/rygg, SR, knappene oppe og til venstre eller L/ZL/R/ZR = hopp, +/− = bekreft (venstre Joy-Con er rotert mot klokka, høyre med klokka; se `FACE_DIRS`). `?jcflip=1` snur oppsettet (skinnen ned). Appen sender bare tilstand når noe endres og melder ikke frakobling, så en kontroller regnes som tilkoblet til siden lastes på nytt.

### Lyd
Alt er syntetisert med Web Audio (ingen lydfiler) og startes av første tastetrykk/klikk (`sound.unlock`). `main.js` kaller `sound.event(e)` for hver hendelse og `sound.update(dt, game, { listeners, pans, throttle })` hver frame. Lytterne er de lokale spillernes trucker; andre truckers motorer og effekter dempes og panoreres etter avstand og retning.
- `engine-sound.js`: `EngineModel` (turtall, automatgir, last; ren logikk) og `EngineVoice` (lydgrafen: en løkke med V8-tenninger spilt av med fart etter turtallet, gjennom faste eksosresonanser).
- `music.js`: lookahead-sequencer på lydklokka. `makeSong(seed)` lager låten fra banens frø.
- Lydkoden må aldri bruke `Math.random` (testene seeder den for å få like baner), men den seedede `rng` fra `engine-sound.js`.
- Feil i lydkoden fanges i `Sound.update`/`Sound.event` og i sequenceren, så de aldri stopper spill-løkka eller gjentar et steg.

### Øyeblikksbilder
30 per sekund (hvert andre steg). `Game.snapshot()`/`applySnapshot()` i `game.js` serialiserer kompakt. Truck-felt som klienter trenger må stå i `TRUCK_FIELDS`. Hendelsene (`s.ev`) sendes som `[[løpenummer, hendelser], …]` og gjentas i åtte bilder (`EventLog`), og klienten tar hver bunke én gang (`EventReader`), så tapte bilder ikke gir tapte hendelser. `lerpSnapshot` (net.js) interpolerer feltene i `SMOOTH`. Klienten spiller av fra en jitterbuffer der forsinkelsen tilpasses p95 av gapene mellom bildene (`updateSnapDelay` i main.js).

### URL-parametre (main.js)
`?manual=1` (ingen sanntidsløkke, testene styrer tiden), `?room=navn`, `?role=host|client`, `?watch` (ren tilskuerskjerm), `?restart` (nullstiller rommet på Cloudflare), `?debug` (fps/nettverks-overlay). Uten `manual` (eller med `room`) kobler siden til `/ws`.

## Tester

Testene driver spillet via `window.__game` (definert nederst i `main.js`): `advance(s)` (simuler og tegn), `simulate(s)` (uten tegning, raskt), `state()`, `teleport`, `quiet`, `addBarricade`, `addCoin`, `addWreck(s, lat, color)`, `addSurface(kind, s0, s1, lat0, lat1)`. Utvid disse krokene når en ny test trenger tilgang til intern tilstand.

`tests/helpers.js`:
- `open(page)` erstatter `Math.random` med en seedet generator (`TEST_SEED`) og åpner `?manual=1`, så banene er like hver gang.
- `mockGamepads(page)` mocker to DualSense-kontrollere (`window.__pads`, knappeindekser i `BTN`).
- `startRace(page)` trykker Enter, hopper over nedtellingen og fjerner som standard item-bokser, boost-pads og ramper (`quiet: false` beholder dem).
- `driveAll(page)` kjører et helt løp med en enkel autopilot.

Flerspillertestene åpner vert og klienter i egne nettleserkontekster med et unikt `?room=` per test, så de kan kjøre parallelt.
