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
npm run build:app         # spillet til appen (ios/www/). Må kjøres på nytt før Xcode bygger når src/ er endret
npm run ios               # build:app, lag Xcode-prosjektet og åpne det
npm run tv               # Apple TV: bygg ios/TV/spill.js, lag Xcode-prosjektet og åpne det (build:tv må kjøres på nytt når src/ er endret)
npm run tunnel            # cloudflared-tunnel mot :5173 (adressen vises på startskjermen)
```

Playwright starter selv en egen Vite på port 5199 (`reuseExistingServer`) og bruker `channel: 'chrome'`, så Google Chrome må være installert. Headless Chromium rendrer med programvare og er tregt; derfor styrer testene tiden selv.

## Arkitektur

### Mapper og grenser
Ett spill, tre utgaver: nettet, appen for iPhone/iPad og appen for Apple TV. `tests/grenser.spec.js` sjekker importene.

| Mappe | Innhold | Kan importere |
|---|---|---|
| `src/sim/` | ren spillogikk (`game.js` er `Game`), også brukt av `server/worker.js`. Ikke DOM, `window` eller three.js | bare `sim/` |
| `src/render/` | alt som tegnes, eneste sted med three.js (`render.js`: scene, skygger, ruter) | `sim/`, `render/`, `three` |
| `src/*.js` | felles: oppstart, vert og klient, nett, inndata, lyd, HUD og meny | alt unntatt `web/`, `app/`, `tv/` og `three` |
| `src/web/` | inngangen til nettutgaven og `joycon.js` | alt unntatt `app/` |
| `src/app/` | inngangen til appen: bro til Swift, berøring, «Spill sammen», grafikknivåer, telefon som kontroller | alt unntatt `web/` |
| `src/tv/` | inngangen til Apple TV: erstatningen for nettleseren, skjermene som data og Siri Remote | alt unntatt `web/` |
| `ios/TV/` | Apple TV-appen: C++-motoren (`Motor/`) og SwiftUI (`UI/`) | |
| `ios/` | Swift-skallet (XcodeGen). `ios/www/` bygges av `npm run build:app` og er ikke i git | |

I `sim/` og `render/` hører filene sammen parvis, f.eks. `fences.js` (kollisjon) og `fencemesh.js` (geometri), `biomes/<navn>.js` og `biomes/<navn>-visual.js`.

`main.js` er `start(platform, params)`: den lager `ctx`, som deles av `host.js` (verten: plasser, meny, simulering), `client.js` (fjernspilleren), `screen.js` (HUD og paneler) og `testhooks.js` (`window.__game`). Begge rollene lages alltid, og `side` er den som gjelder. Felles kode spør aldri «er dette appen?», men kaller `platform` (`web/platform.js`, `app/platform.js`). Tabellene over ansvar og felter står i `docs/ios/struktur.md` del 2.

### Simuleringen
- Fast tidssteg `DT = 1/60`. `game.step(inputs)` tar én input per truck (`{ throttle, steer, brake, jump }`).
- Tilstander: `menu` → `countdown` → `racing` → `finished`.
- **Målgang:** verten setter `game.waitFor` til plassene løpet venter på, og løpet varer til de er i mål (`game.waiting` når den første er framme) eller en som er i mål avslutter med ☰/Enter (`game.conclude`). `truck.finished` er plassen i mål, eller `false`. Kampanjen og Cloudflare-workeren setter den ikke, så der er det slutt når den første er framme. Hopp er □ eller ✕, og ✕ teller som «Kjør igjen» først `CROSS_AFTER` sekunder etter målgang.
- Simuleringen legger hendelser i `game.events` (lyd/effekter). Kalleren tømmer listen etter hvert steg og sender dem videre i øyeblikksbildet (`s.ev`).

### Determinisme fra ett frø
Bane, terreng, gjerder og mynter genereres fra `game.seed` med `mulberry(seed)`. Klienter mottar bare frøet og bygger identisk bane selv (`applySnapshot` kaller `newRace(sn.seed)` når frøet endres). Ny tilfeldighet i banegenereringen må bruke den seedede generatoren som sendes inn, aldri `Math.random`. `terrain.js` har modulnivå-tilstand (`active`) som settes av `setTerrain`; `groundHeight` m.fl. leser fra den. Flere rom deler modulen i Cloudflare-workeren, så hvert `Game` har sitt eget `game.terrain`, og `useTerrain(game.terrain)` kalles før det regnes (`step`, `applySnapshot`, `giveItem`, `tick` i workeren). Biomene i `biomes/<navn>.js` skal ikke ha egen modultilstand: bruk `water` og `mem` som `shape()` får. Bruk også `M.sin`, `M.atan2`, `M.pow` osv. fra `sim/math.js` i hele `src/sim/`, aldri `Math.sin` eller `x ** 1.7`: nettleserne gir ulikt siste siffer, og da kan samme frø gi en annen bane i Safari enn i Chrome. `ios/TV/Motor/SimMath.h` er den samme koden i C++. `matte.spec.js` bygger baner i Node, Chrome og Safari-motoren og sammenligner dem.

### Baner og biomer
- `biomeForSeed(seed)` = `BIOMES[(seed + 1) % 8]`: fjord (7), ørken (8), snø (9), strand (10), vulkan (11), høst (12), måne (13, `gravity` 0,55), by (14). Tallene er frø som gir biomet.
- `STYLES` i `track.js` har åtte karakterer (`fart`, `teknisk`, `atter`, `motocross`, `fjellpass`, `rundbane`, `knute` med to eller tre kryssinger og `sloyfe` der veien går over seg selv i en løkke). Veibredden varierer: bruk `track.pts[i].hw` eller `halfWidthAt(track, s)`, ikke `track.halfWidth` (bare nominell).
- **Over og under:** `track.crossings` er stedene veien krysser seg selv, `track.bridges` alle broene (`under` = punktet under broen, −1 over en kløft), `track.gorges` kløftene og `track.tunnels` tunnelene. Flere av hver er vanlig, så gå alltid gjennom lista. `rise` i `STYLES` velger høydeprofilen (`RISE` i `terrain.js`).
- **Høyder:** `roadHeight(s)` er veien, og bakken under en bro ligger lavere. `deckOver(track, s, x, z)` er brodekket over bakken, `liftAt(track, s, lat, x, z)` er brodekke + rampe, `rampAt(track, s, lat)` er bare rampen, `roadY` er bakke + brodekke, og `deckAt(track, s)` er omtrent hvor høyt veien går over dalbunnen. Høyde over underlaget er `t.y - t.floor`; `clearance(t)` måler fra bakken og er feil på broer. Ramper kan dekke bare en del av bredden (`lat0`/`lat1`).
- **Tunneler:** i simuleringen er de en dyp skjæring med vegger (`TUNNEL` i `fences.js`) og tak (`roomAt`), for bakken er et høydefelt. Åsen over, hvelvet og portalene tegnes bare (`render/tunnelmesh.js`), og `ChaseCam` holder seg under taket. I tunneler og på broer går gjerdet helt inntil asfalten, så ting som stenger veien må ikke stå der (`barricadeSpot`).
- Feller og raketter har `deck` (brodekkets høyde), så de bare treffer på sin egen vei der banen krysser seg selv.

### Kjøreregler (truck.js)
Drift i tre nivåer (`DRIFT_TIERS`) gir turbo når den slippes, og hopp-drift lader raskere. Hopp i lufta gir triks (`trick`, `trickKind`), ren landing gir turbo. Rakettstart krever at gassen trykkes inn de siste `START_WINDOW` sekundene (AI-en får derfor også input under nedtellingen), og de siste `PERFECT_WINDOW` gir en perfekt start med ekstra kraft (`perfect: true` i hendelsen `startboost`). Botene sikter alltid utenfor det vinduet, så styrkeforholdet er som før. Vrak (`game.wrecks`) knuses og kommer tilbake hver runde. Den som er truffet er immun en liten stund (`immune`).

### Nettverk: to servermodi, samme protokoll
1. **Vite-relay** (`server/relay.js`, Vite-plugin): «dum» videresending per rom. Én nettleser er vert (localhost, eller `?role=host`), kjører simuleringen i `main.js` (`simStep`, `hostMessage`) og sender øyeblikksbilder. Serveren har også `/api/info` (LAN- og tunneladresser).
2. **Cloudflare** (`server/worker.js`): ett Durable Object (`GameRoom`) per rom kjører simuleringen selv. Alle nettlesere er klienter. Spillere identifiseres med en fast `pid` fra localStorage, så en ny innlasting gir tilbake samme truck.

Klientsiden (`clientMessage`/`clientStep` i `main.js`) er den samme i begge modi. Meldingstypene (`hello`, `host`, `hostgone`, `peer`, `lobby`, `assign`, `full`, `snap`, `in`, `watch`, `start`, `restart`, `rtc`, `ai`, `set`, `truck`, `ready`, `go`, `menu`) må holdes i synk mellom `main.js`, `relay.js` og `worker.js` når protokollen endres.

`src/net.js`: WebSocket for lobby og signalering, pluss forsøk på direkte WebRTC-datakanal (uordnet, uten gjensending) for `snap` og `in`. Faller tilbake til WebSocket. Øyeblikksbilder har løpenummer `q`, og gamle bilder kastes.

Cloudflare-lobbyen (kun `worker.js`; mangler `lobby` feltet `rdy`, er det verten som starter løpet): `ready` (klient → server) veksler spillerens klar-markering (Enter/kontroller-bekreft), og løpet starter når alle ikke-tilskuere er klare (alene: umiddelbart). `go` («start nå», tasten `S`) tvinger start. `lobby` har feltet `rdy` (0/1 per spiller, samme rekkefølge som `you`). `start` brukes fortsatt for «finished → nytt løp». En spiller med `pid` som kobler til mens et løp pågår overtar den første AI-trucken, så botene fortsatt ligger sist (`assign` + `lobby`); finnes ingen, ser hen på som før.

### Hovedmenyen og oppsettet (home.js, menu.js og setup.js)
Tanken, kartet over skjermene og styringen står i `docs/hovedmeny.md`: spillmodus velges først, hver skjerm spør om én ting, og alternativene vises først når man trykker på det valgte. Nye valg skal inn på siden der de hører hjemme, ikke på hub eller hovedmenyen.
- **Hovedmenyen** (`#home`, bare hos verten) åpner «Raskt løp», kampanjen, «Spill sammen», innstillingene (`soundpanel.js`) og hjelpen (`help.js`). `home.on` sier om den er slått på, og `home.open` om den vises: den som åpner kampanjen herfra, kommer tilbake hit. Den er av med `?manual`, og `?hjem` slår den på.
- **Inndata** går til det øverste panelet i `openPanel` (`lobby.js`). Alle panelene har `nav(retning, bekreft, tilbake)`, og kontrollere, taster og telefoner bruker den samme.
- **Oppsettet** (`#menu`) er det samme for verten og for klienter i en lobby, med sidene `hub`, `track` og `rules` (`menu.page`). `Menu` eier bare visningen og markøren: `screen.js` gir den alt i `menu.render(hostView() | clientView())` og den gir valgene tilbake gjennom `act`. På hub står markøren på START, og Enter/✕ trykker på det markøren står på. På en underside endrer sidelengs valget med en gang, og Enter eller tilbake går til hub.
- **Knapper:** ○/Esc = tilbake, □/L1/R1 bytter egen truck, L2 = ut av løpet eller med igjen. Kontrollerne fra UDP-broen har ikke ○, så der er bremseknappen tilbake. `Q`/`E` bytter truck (`,`/`.` for spiller 2), `R`/△ = nye forslag, `C` = kampanjen, `H` = hjelp.
- **3D-trucken:** `renderer.setShowroom(rute)` (`render/showroom.js`) viser den første trucken skrått forfra i ruta til elementet med `data-hero`, og `null` gir det vanlige kameraet. Hub har `data-hero` bare med én spiller. Truckbyttet går framover når det tegnes, så skjermbilder i `?manual` må tegne rundt 60 bilder først.
- `setup.js` er ren og brukes også av workeren. Oppsettet er `{ biome, seed, deal, laps }` (`null` = tilfeldig). Alt fra nettet og `localStorage` går gjennom `mergeSetup`. Baneforslagene regnes ut fra `biome` og `deal`, så alle i lobbyen ser de samme kortene.
- To kan ikke ha samme truck eller farger som ligner: `assignTrucks` og `assignLooks` fordeler dem i plassrekkefølge (botene tar resten), og `nextTruck` hopper over opptatte. Modellen (`truck.model`, indeks i `TRUCKS`) er bare utseende, og fargen følger plassen når spilleren ikke har valgt en (`truck.look`). Rendereren bygger aktøren på nytt når noe av det endres.
- De ti første (`FREE_TRUCKS`) er frie. På vertens skjerm blar man også i bosstruckene noen på maskinen har vunnet og hver figurs «Min truck» (`choicesFor` i `host.js`, lagret som `min:<figur-id>`). Fjernspillere med egen skjerm og Cloudflare har bare de frie.
- Rundetallet er `game.laps` (1, 3 eller 5). `LAPS` er bare standarden. Rekorder lagres per rundetall (`records.js`).
- Valgene huskes i `localStorage` (`monstertruck.setup.v1`). `lobby` har feltene `set`, `trucks` og (Cloudflare) `fresh`: er rommet urørt, legger den første spilleren inn valgene sine. `menu` (etter målgang) tar rommet tilbake til oppsettet.

### Kampanjen (én eller to på samme skjerm)
Etappe 1–5 og 7 er bygget: åtte verdener med fire løp hver, kartet, oppdrag, bosser med premietruck, finalen, figurer, garasje, kjørehjelp og medspiller. Planen og avvikene står i `docs/kampanje.md`. Den kjøres alltid av verten på egen maskin, aldri av workeren.
- `sim/campaign.js` = data og rene regler (mål, stjerner, poeng, styrke, premier, `shop`/`buy`/`wear`), `sim/boss.js` = bossens evne og `sim/assist.js` = kjørehjelpen (begge brukes i `simStep`), `sim/looks.js` = farger, mønstre og flammer, `progress.js` = lagringen (`monstertruck.kampanje.v1`), `campaignscreen.js` = visningen (`#campaign`), `campaignmap.js` = tegningene på kartet, `campaignicons.js` = ikonene (også i HUD-en), `figures.js` = dyrene, `campaign.js` = flyten mellom dem (`ctx.campaign`, bare hos verten).
- `host.startPlan(plan)` starter løpet ved siden av `startRace`, og felleskoden er `begin`. `host.plan` er satt til kampanjeskjermen forlater løpet. Oppsettet (`setup`, `ai`, `lvl`, `off`) og de vanlige rekordene røres aldri. Spilleren er alltid truck 0 (`soloSeat`), og medspilleren truck 1 (`mateSeat`, `plan.riders`). Alle kontrollerne styrer spilleren, utenom den medspilleren har (`soloPads`). `holdSolo` holder på spilleren til kampanjen lukkes.
- Fremgangen lagres i det steget løpet går i mål. Resultatet vises etter 1,2 s og tar imot trykk 0,4 s senere, så gass og hopp ikke trykker på det. `save` slår sammen med lagringen: les `progress.profile` på nytt etterpå, og lagre alt med id, aldri plassnummer. Appen har en kopi i Swift (`platform.savedGame`/`saveGame`).
- Vunne trucker og kapittelmønstre regnes ut fra stjernene, og saldoen er `balance(profile)`. Premiene vises én gang hver: `unseenPrizes` er det som er vunnet og ikke står i `profile.seen`. Alle veier til kapitlet går gjennom `toChapter`, som viser dem først, og så finalen (`finaleDue`: alle åtte bossene er slått, én gang).
- **Garasjen:** kanten under hver flis sier hva tingen er: gul = i bruk, hake = min, gul pris = har råd til, grå pris = for dyr, hengelås = låst, grønn = neste trykk kjøper. Farger er malingsspann (`paintCan`) og mønstre er nærbilder, så bare trucker og det store bildet trenger hele portretter. «Kjøp» ved trucken er en `<label>` for flisa. `bought` er tingen som nettopp ble kjøpt, og gir stempelet og myntene (`cheer`) til markøren flyttes.
- **Verdenene:** `enter()` åpner på kartet når verden 2 er åpen (`chapterOpen`: bossen slått eller tre forsøk), ellers rett i Fjorden. Hovedknappen skal alltid føre videre, også når bossen ikke er slått (`main: 'world'` i resultatet). `backdrop` velger banen bak skjermene (`ctx.campaign.seed`) og bygger ingen ny når man bare er på kartet.
- **Oppdragene:** verten kaller `campaign.racing()` i hvert steg av et kampanjeløp. Den holder `ctx.campaign.mission` (stjerner, mål og tallet til hver spiller), som `Mission` i `hud.js` viser, og sender lyden `star` når en stjerne er sikret. Regn alltid stjerner med `starsFor` og `teamResult`, så HUD-en og resultatet er enige.
- **Så nær:** `nearMiss` i `sim/campaign.js` regner ut hvor langt det var igjen til neste stjerne, og resultatet viser det som en strek (`view.near`). Tallet er alltid det ekte. Det lengste forsøket uten full seier står som `top` i rekorden til løpet.
- **Ny start:** hold `R` eller ☰ i `RESTART_HOLD` sekunder i et kampanjeløp (`wantsRestart` i `host.js`), eller trykk to ganger på `#restart` i appen. `campaign.restart()` starter samme løp på nytt, og det avbrutte forsøket teller ikke. Da og ved «Prøv igjen» er nedtellingen `AGAIN` sekunder (`plan.countdown`).
- **Farger:** alt som viser en truck bruker `colorOf(truck.look, plass).ui`, som blir `--c` i HUD, resultat, stilling og oppsett. Uten `look` er det plassens farge. `look` sendes ikke over nett, så andre skjermer ser plassens farger.
- Åpnes fra hovedmenyen eller med `C`. På nettadressen laster knappen siden på nytt med `?kampanje`, som gir vertsrollen uten nett.
- Fjernspillere får `lobby` med tilstanden `campaign` mens verten står i skjermene, og feltet `camp: { boss }` når de ser på et kampanjeløp. Endringer fra dem ignoreres så lenge.

### Fem spillere (fire kontrollere + tastatur)
`MAX_PLAYERS = 5`. Er alle fire kontroller-plassene (`input.pads`) fylt, blir tastaturet en egen spiller 5 (`KEYBOARD_SEAT`, `keyboardSeatFree` i `main.js`) og spiller 1–2 har ingen taster.

Tastene følger hvem som er med (`keyboardLayout` i `input.js`, settes i `input.keys` ved løpsstart): er bare én av spiller 1–2 med, eller er tastaturet spiller 5, gjelder `SOLO_KEYS` (piltaster eller WASD, mellomrom = hopp). Er begge med, har spiller 1 `LEFT_KEYS` (WASD, mellomrom) og spiller 2 `RIGHT_KEYS` (piltaster, høyre ⇧; også mellomrom når bare spiller 1 har kontroller). En klient har alltid `SOLO_KEYS`. Ikke bruk ⌘ eller ⌥ som spilltaster (⌘W lukker fanen). Etter målgang starter ikke mellomrom et nytt løp, siden det er hoppknappen.

Fem ruter bruker 3×2-oppsett (`layoutViews`) der den sjette ruta har tilskuerpanelet (`#racecenter.n5`). Arrayer per truck i `render.js`/`fx.js` må ha fem elementer.

Lobbyen hos verten (`main.js`): `seats()` lister alle som kan være med (lokale plasser og fjernspillere), og `host.off` holder dem som er tatt ut (× på plassen, L2 på spillerens egen kontroller, eller `P` for spiller 2, eller spiller 5 når tastaturet har egen plass). `lobbySlots()` = de som er med + boter. `host.ai` er antallet boter som faktisk er med: `fitAi()` senker det når en spiller tar en plass, og en plass som blir ledig fylles ikke av en bot av seg selv. Antallet boter velges på siden med regler.

### Joy-Con 2 via UDP-bro
`server/joycon.js` (Vite-plugin, bare dev) leser UDP fra switch2mac («Finally the Controller Works») på 127.0.0.1:24800–24803 og sender tilstanden over WebSocket `/joycon` (kun loopback). `src/web/joycon.js` (`JoyconBridge`, kun på localhost uten `?manual`) gjør hver kontroller om til et Gamepad-lignende objekt (indeks 100+plass, `mapping: 'standard'`) som `Input.poll` blander inn med `navigator.getGamepads()`. Brukes når appen ikke kan lage virtuelle gamepader (mangler Apples HID-entitlement, se issue #3 hos switch2mac). Enkelt Joy-Con holdt sidelengs: stikken styrer (som Mario Kart), knappen til høyre = gass, SL eller knappen nedenfor = brems/rygg, SR, knappene oppe og til venstre eller L/ZL/R/ZR = hopp, +/− = bekreft (venstre Joy-Con er rotert mot klokka, høyre med klokka; se `FACE_DIRS`). `?jcflip=1` snur oppsettet (skinnen ned). Appen sender bare tilstand når noe endres og melder ikke frakobling, så en kontroller regnes som tilkoblet til siden lastes på nytt.

### Appen for iPhone og iPad
`ios/` viser spillet i en WKWebView på `monstertruck://app/`. Adressen må aldri endres, for rekorder og valg ligger i `localStorage` for den. Bakgrunn, kilder og valg står i `docs/ios/`.
- **Bro:** JS sender `{ c: kommando, … }` (`app/bridge.js`), og Swift kaller `window.__native(type, …verdier)`. Kontrakten står i `docs/ios/flerspiller.md` del 6. `ready` er første melding, og da rydder Swift etter forrige side. Det er bare én lytter per type (`app.on`).
- **Uten Xcode:** `?app` viser appen i en vanlig nettleser. `tests/app-helpers.js` har en falsk bro som kobler sider sammen.
- **Mellom enheter:** `NativeNet` har samme grensesnitt som `Net`. Swift bruker TLS over TCP med nøkkel fra koden på 6 tegn, og forseglet UDP for `snap`, `in` og `buzz`. Swift kobler til igjen av seg selv etter bakgrunn og brudd; JS skal ikke sende ny `join`.
- **Telefon som kontroller:** `?role=pad` laster bare `app/pad.js`. Hos verten er den en `peer` med `pad: true`, som får rute, lyd og vibrasjon som en lokal spiller, men ingen øyeblikksbilder. Den første tar ut vertens egen plass (`l0`), og den kommer tilbake når siste telefon er borte.
- **Internett:** appen kobler til Cloudflare-rommet. `SIM_VERSION` (`sim/version.js`) må økes når banene eller øyeblikksbildene endres (`versjon.spec.js` sier fra), og da må gamle apper oppdateres før de kan spille på nett.
- **Berøring:** `app/touch.js`, med markup i både `screen.js` og `pad.js`. Høyre tommel har gass og brems. Venstre har styreputa med hopp rett over, som én blokk (`data-touch="stick"`) som flyttes dit tommelen settes ned: vannrett er sving og loddrett er hopp for den samme fingeren, så hopp-drift går med én tommel. Med telefonen som ratt er hopp en rund knapp for seg. Tekstlupa til iOS (dobbelttrykk og hold) stoppes av `preventDefault` på `touchstart` og av `isTextInteractionEnabled = false` i Swift. `user-select: none` holder ikke.
- **Sparing:** hakker det, senkes oppløsningen når skjermkortet er for tregt (`AdaptiveQuality`), og effekter og dekor tas bort i trinn når prosessoren er for treg (`Savings`, begge i `render/quality.js`). Gjelder alle tre utgavene.
- **Grafikk:** `app/gfx.js` velger nivå (lav, middels, høy, ultra) fra brikken, varme og strømsparing. Feltene er forklart i `render/render.js`. Uten `gfx` (nettet) er alt som før. Nivåene er ikke målt på ekte enheter ennå.

### Appen for Apple TV
tvOS har ingen WKWebView, så `src/` kjører i JavaScriptCore uten JIT (rundt ti ganger tregere), og `ios/TV/Motor/` gir WebGL2, canvas 2D og Web Audio. Den er alltid vert. Oppbygging, grensesnitt og prøving står i `docs/tv.md`, og paring med en ekte TV i `docs/tv-testing.md`.
- **Skjermene er ikke HTML.** `platform.ui` har egne utgaver av `Menu`, `CampaignScreen`, `createScreen` og `SoundPanel` i `src/tv/`, som sender tilstanden til SwiftUI med `show(del, tilstand)`. Får en av HTML-klassene en ny metode som `host.js`, `campaign.js` eller `main.js` kaller, må TV-utgaven også få den.
- **Nytt i nettleseren må lages:** bruker spillkoden en del av DOM, WebGL, canvas eller Web Audio som ikke er brukt før, må den legges til i `src/tv/browser.js` og `Motor/`.
- **To utgaver av banebyggingen:** `Motor/World.mm` regner som `terrain.js`, `alongFrom` i `track.js`, `shape` i biomene, `tileNoise` og `weld`. Endres en av dem, må C++-koden endres likt.
- **Menyen:** «Velg truck» er et eget steg der alle trykker samtidig på hver sin kontroller (`menu.each`), og så kommer banen. Se «Menyene» i `docs/tv.md`.
- **Alle rutene i én omgang:** på Apple TV går three.js gjennom scenen én gang, og `Motor/WebGL.mm` gjentar hver tegning i rutene (`render/panes.js`). Rutene sendes i piksler på lerretet (`inPixels`), ellers blir de feil når oppløsningen er senket. Simulatoren viser ikke alt: se på skjermbilder fra en ekte TV når visningen er endret. Noe i verdenen som flytter eller dreier seg, må ha `userData.moves = true`, og en ny uniform som er ulik fra rute til rute må stå i `Slots`.
- **Lyset:** TV-en bruker `skylight.js` i stedet for miljøkartet på alt som er matt. Endres himmelen i `sky.js`, må tallene dit også endres, og `gfx.spec.js` sammenligner bildene. Målingene og fellene står under «Farten» i `docs/tv.md`.
- **Bilder:** `node scripts/tv-bilder.js` når figurer, verdener eller kampanjebaner er endret, og `node scripts/tv-ikon.js` for ikonet.

### Lyd
Musikken ligger i `music.js` (sequenceren), `music-songs.js` (melodier, akkorder og stil per biom, skrevet for hånd) og `music-instruments.js` (klangene).

Alt er syntetisert med Web Audio (ingen lydfiler) og startes av første tastetrykk/klikk (`sound.unlock`). `main.js` kaller `sound.event(e)` for hver hendelse og `sound.update(dt, game, { listeners, pans, throttle })` hver frame. Lytterne er de lokale spillernes trucker; andre truckers motorer og effekter dempes og panoreres etter avstand og retning.
- `engine-sound.js`: `EngineModel` (turtall, automatgir, last; ren logikk) og `EngineVoice` (lydgrafen: en løkke med V8-tenninger spilt av med fart etter turtallet, gjennom faste eksosresonanser).
- `music.js`: lookahead-sequencer på lydklokka. `makeSong(seed, menu, biome)` velger og varierer låten fra banens frø.
- **Menylydene** er hendelsen `{ type: 'ui', cue }` (`Sound.ui`): `move`, `tap`, `back`, `truck`, `ask`, `deny`, `wear` og `buy`. Hvert trykk skal gi nøyaktig én (`menylyd.spec.js`). Truckbytte og tingene i garasjen lydes der de skjer (`turnTruck` i `host.js` og `campaign.js`, `client.js`, `item`/`drive` i `campaign.js`), så de høres også på Apple TV. Resten lydes i skjermen gjennom `cue`, som settes av `main.js` og `campaign.js`.
- Lydkoden må aldri bruke `Math.random` (testene seeder den for å få like baner), men den seedede `rng` fra `engine-sound.js`.
- Feil i lydkoden fanges i `Sound.update`/`Sound.event` og i sequenceren, så de aldri stopper spill-løkka eller gjentar et steg.
- Innstillingene (`soundpanel.js`, `L` eller `data-sound="toggle"`; heter «Lyd» under løpet, og appen legger grafikkvalget i dem) stiller `sound.levels` (`music`, `fx`; `monstertruck-lydniva`). Musikk og effekter har hver sin vei inn i romklangen, så et nytt utslipp må kobles til `sfx`/`engineBus` og `fxVerb` (eller musikkens), ellers følger det ikke nivået. Mens panelet er åpent får spillet ingen taster (`openPanel` i `lobby.js`).

### Øyeblikksbilder
30 per sekund (hvert andre steg). `Game.snapshot()`/`applySnapshot()` i `game.js` serialiserer kompakt. Truck-felt som klienter trenger må stå i `TRUCK_FIELDS`. Hendelsene (`s.ev`) sendes som `[[løpenummer, hendelser], …]` og gjentas i åtte bilder (`EventLog`), og klienten tar hver bunke én gang (`EventReader`), så tapte bilder ikke gir tapte hendelser. `lerpSnapshot` (net.js) interpolerer feltene i `SMOOTH`. Klienten spiller av fra en jitterbuffer der forsinkelsen tilpasses p95 av gapene mellom bildene (`updateSnapDelay` i main.js).

### URL-parametre (main.js)
`?manual=1` (ingen sanntidsløkke, testene styrer tiden), `?room=navn`, `?role=host|client`, `?watch` (ren tilskuerskjerm), `?restart` (nullstiller rommet på Cloudflare), `?kampanje` (bare kampanjen, som vert uten nett), `?debug` (fps/nettverks-overlay). Uten `manual` (eller med `room`) kobler siden til `/ws`.

## Tester

Testene driver spillet via `window.__game` (definert nederst i `main.js`): `advance(s)` (simuler og tegn), `simulate(s)` (uten tegning, raskt), `state()`, `teleport`, `quiet`, `addBarricade`, `addCoin`, `addWreck(s, lat, color)`, `addSurface(kind, s0, s1, lat0, lat1)`. Utvid disse krokene når en ny test trenger tilgang til intern tilstand.

`tests/helpers.js`:
- `open(page)` erstatter `Math.random` med en seedet generator (`TEST_SEED`) og åpner `?manual=1`, så banene er like hver gang.
- `mockGamepads(page)` mocker to DualSense-kontrollere (`window.__pads`, knappeindekser i `BTN`).
- `startRace(page)` trykker Enter, hopper over nedtellingen og fjerner som standard item-bokser, boost-pads og ramper (`quiet: false` beholder dem).
- `driveAll(page)` kjører et helt løp med en enkel autopilot.

Flerspillertestene åpner vert og klienter i egne nettleserkontekster med et unikt `?room=` per test, så de kan kjøre parallelt.
