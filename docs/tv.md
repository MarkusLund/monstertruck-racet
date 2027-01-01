# Spillet på Apple TV

tvOS har ingen WKWebView. Appen kjører derfor den samme JavaScript-koden i JavaScriptCore, og C++ i `ios/TV/Motor/` står for det en nettleser ellers ville gjort. JavaScriptCore i en app har ikke JIT, så koden går rundt ti ganger tregere enn på nettet.

| Del | Hvor |
|---|---|
| Simulering, tegning, vert, lyd og nett | `src/`, som på nettet |
| Erstatningen for nettleseren | `src/tv/browser.js` og `ios/TV/Motor/`: WebGL2 → OpenGL ES 3, canvas 2D → CoreGraphics, Web Audio → egen lydmotor |
| Menyer, HUD, resultat og kampanje | tilstand og markør i `src/tv/*.js`, tegnet i SwiftUI i `ios/TV/UI/` |
| Kontrollere og telefoner | `ios/Sources/` (delt med iPhone-appen). TV-en er alltid vert |

## Grensesnittet mot SwiftUI
`platform.ui` gir skjermdelene, med de samme metodene som HTML-klassene de erstatter:

| Fabrikk | Erstatter | Metoder resten av spillet bruker |
|---|---|---|
| `home(ctx, host)` | `createHome` (`src/home.js`) | `on`, `open`, `together`, `toggle(on)`, `nav`, `render()`, og `hero` (ruta til 3D-trucken) |
| `menu(act)` | `Menu` (`src/menu.js`) | `act`, `view`, `page`, `show(side)`, `nav({ dx, dy, key }, confirm, back)`, `deal()`, `render(view, covered)`, og bare her `hero` og `hide()` |
| `help(ctx)` | `Help` (`src/help.js`) | `open`, `toggle(on)`, `nav` |
| `campaign(act, settle)` | `CampaignScreen` (`src/campaignscreen.js`) | `open`, `nav({ dx, dy }, confirm, back)`, `render(view)` |
| `screen(ctx, side, client)` | `createScreen` (`src/screen.js`) | `update(views, now, force)`, `refresh()`, `truckName(i)`, `toast(text)`, `note(note)` |
| `soundPanel(sound)` | `SoundPanel` (`src/soundpanel.js`) | `open`, `toggle(on)`, `nav({ dx, dy }, confirm, back)`, `render()` |

«Spill sammen» er `platform.overlay` (`src/tv/together.js`), som i appen.

- `show(part, state)` (`src/tv/ui.js`) sender tilstanden til en del når den er endret. `null` = vises ikke. Delene er `home`, `menu`, `together`, `help`, `hud` (rutene, sjelden), `live` (tallene i HUD-en, opptil 30 ganger i sekundet), `center`, `intro`, `results`, `toast`, `notes`, `sound`, `campaign`, `loading` (banen bygges) og `error`. «live» går til `Live` i `Store.swift`, der hvert tall observeres for seg.
- `image(key, draw)` sender et lerret (portrett, banekart) én gang. De eldste slippes når de tar over 100 MB. Tilstanden viser til det med navnet.
- SwiftUI henter alt fra `Store` (`ios/TV/UI/Store.swift`): `store["menu"]` er en `JSON`-verdi, og `store.images[key]` er et bilde. Visningene har ingen knapper og ikke noe fokus fra UIKit. All styring går gjennom `Input` i JS, så kontrollere og telefoner virker likt.
- Skjermen er alltid 1920×1080 punkter. Alt som skal leses holdes 80 punkter fra sidene og 60 fra topp og bunn (kanten kan være skjult på en TV), utenom HUD-en i delt skjerm.

## Menyene
Kartet og reglene er de samme som i `docs/hovedmeny.md`: velg spillmodus først, og én ting per skjerm. Dette er annerledes på Apple TV:

- **Sofaavstand:** ingen tekst er under 24 punkter, og alt som kan velges er stort og har god luft rundt seg.
- **Hovedmenyen** har de tre spillmodusene på rad under trucken, og innstillinger og hjelp under dem. En rad er lett å sveipe i.
- **Markøren går dit man peker** og stopper i kanten. Det den står på løftes fram med hvit ring (`lifted` i `Style.swift`), og det valgte er gult.
- **Ingen tilbakeknapp på skjermen.** Tilbake er en knapp på fjernkontrollen, og hintene øverst til høyre (`Hints`) sier hva knappene gjør, med tegnene til det som er i bruk.
- **Tilbake fra en underside** går til feltet man kom fra. OK går til START.
- **«Spill sammen»** har ingen valg, for TV-en er alltid vert. Den viser koden, kontrollerne og hvem som er med. Koden står også i løpet når noen skal spille sammen.
- **Løpet er to steg** (`src/tv/menu.js`). Først «Velg truck»: hver spiller har sitt eget kort, og alle trykker samtidig på sin egen kontroller (`menu.each`, `input.menuEach`). OK går ett steg fram (bli med, klar) og tilbake ett steg tilbake (ikke klar, ut, hovedmenyen). Når alle er klare, kommer banen, reglene og START. Da er truckene låst (`menu.holds`), og en som kommer til, sender bare seg selv tilbake til truckvalget.
- **Hvem som er med** begynner på nytt for hvert løp fra hovedmenyen (`gather` i `host.js`): den som åpnet det, og telefonene. Spillerne står i den rekkefølgen de ble med. Mister kontroller 1 kontakten mens andre er med, er plassen ute (`dropLost`).
- **Et kort viser den forrige trucken** til portrettet av den nye er tegnet (`rigs`), ellers blinker det.
- **Én spiller** ser den ekte 3D-trucken i løpet. Er det flere, har hver et kort.
- Banekart og portretter lages i små steg mellom bildene (`ready` og `work` i `src/tv/menu.js`, `trackSteps` i `src/sim/track.js`), så ingen side stopper opp.

## Styring
Swift sender bare det som er nede. Hva det betyr bestemmes i `src/tv/`, og prøves uten TV i `tests/tv-kontrollere.spec.js`.

- **Kontrollere** (`Pads.swift` → `src/tv/pads.js`): opptil fire med fast plass 0–3. Meldingen `padnames` har typen og navnet GameController gir hver knapp, og `keys.js` gjør dem om til tegnene på skjermen. På Nintendo er OK knappen det står A på. En enkelt Joy-Con har egne knapper i løpet (`sideways`). Lyset får fargen til trucken (`light`).
- **Fjernkontroller** (`Remote.swift` → `src/tv/remote.js`): meldingen `remote` er `[x, y, ringX, ringY, ok, play, menu]`. x og y er fingeren, ringX og ringY er piler og klikk på ringen. Siri Remote kommer fra GameController. TV-ens egen fjernkontroll (HDMI-CEC eller infrarødt) kommer som `UIPress`, også når `controllerUserInteractionEnabled` er av.
- I menyene er fjernkontrollen et tastatur: sveip eller pil = piltast, klikk = Enter, tilbake = Esc, spill/pause = `KeyE` (neste truck).
- I løpet er den `input.touch`: gassen går av seg selv, finger, ring og piler svinger, klikk hopper, og spill/pause eller ned er brems og rygg. Klikket som gir rakettstart hopper først når det har vært sluppet etter GO.
- **Hvem fjernkontrollen styrer:** plassen i `platform.remoteKey`. Det er spiller 1 når ingen har kontroller. Er det kontrollere her, styrer den bare menyene til noen klikker på «Velg truck» og blir med som en egen spiller (`joinRemote`).
- **Siri Remote 1. generasjon** har bare en flate, og `GCMicroGamepad.allowsRotation` må være av. Ellers dreier tvOS aksene når fjernkontrollen holdes på skrå, og da må man sveipe opp for å svinge til venstre.
- **Tilbake ut av appen** krever at UIKit får trykket. JS melder `home` når hovedmenyen er øverst, og da slås `controllerUserInteractionEnabled` på. Den må meldes av før en bane bygges, for da står JavaScript stille. I løpet må tilbake eller ☰ trykkes to ganger.
- `GCSupportsMultipleMicroGamepads` må være `true` i Info.plist, ellers får vi ikke ringen på Siri Remote 2. generasjon og nyere.
- Et Bluetooth-tastatur sender tastene med navnene nettleseren bruker, og styrer spiller 1. `platform.typing` er true når det var det siste som ble brukt. `platform.keyboard` er alltid false, så det gir ingen spiller 2.
- **Telefon som kontroller** er det samme som mot en iPad (`Host.swift`, `src/app/pad.js`). I to simulatorer på samme Mac må telefonen startes med `-direkte 127.0.0.1:24900` hvis noe på Mac-en stopper TLS på LAN-adressen. Da viser telefonen «Feil kode» selv om koden er riktig.

## Farten
Målt 1.1.2027 (menyene 31.12.2026) på en Apple TV 4K fra 2017 (A10X, tvOS 26.6), den svakeste spillet støtter, på en skjerm i 50 Hz:

| Hva | Bilder i sekundet | Lengste stans |
|---|---|---|
| Menyene (tak på 30, som blir 25 på 50 Hz) | 25 | 0,08 s i «Velg bane», 0,24 s når trucken byttes |
| Løp, én spiller i full oppløsning, Fjorden og byen | 50 av 50 | 0,03 s |
| Løp, to spillere, 74–100 % oppløsning | 50 av 50 | 0,03 s |
| Løp, fire ruter, 74–100 % oppløsning i Fjorden og 62–86 % i byen | 50 av 50 | 0,04 s |
| Noen sekunder tidlig i løpet med to eller fire, til oppløsningen har satt seg | 33–45 av 50 | 0,05 s |
| Fra START til nedtellingen | – | 1,8 s (skjermen «Bygger banen») |

Skjermen kan gå i 50 Hz. `platform.frameTime` gir tiden mellom bildene som faktisk er mulig, ellers tror `AdaptiveQuality` at spillet henger etter og senker oppløsningen.

- **En ny dybdebuffer er ikke tom.** WebGL lover det, men ikke OpenGL ES på en ekte Apple TV. Det som tegnes til en egen flate uten at den tømmes først, må ha `depthTest: false`, ellers forsvinner det. Chrome og simulatoren viser det ikke. Miljøkartet i `sky.js` var derfor svart til og med bygg 13, og myntene ble brune.
- **Ikke bruk `presentRenderbuffer:afterMinimumDuration:`.** På en ekte Apple TV fryser 3D-bildet da rett etter starten, mens HUD-en går videre. Simulatoren viser det ikke, så alt som gjelder visningen av bilder, må prøves på en ekte TV (`xcrun devicectl device capture screenshot`).
- **Oppløsningen** senkes bare når det er skjermkortet som er for sent ute. Da stopper et GL-kall til det er en ledig flate, så motoren måler hvor lenge spilltråden sto uten å bruke prosessoren (`__n.waited`), og `__n.cpu` er tiden den faktisk brukte. Med `strict` går den ned alt når noen få bilder blir borte, prøver seg opp igjen etter 20 sekunder, og husker trinnet for 1–2 ruter og for flere hver for seg. tvOS melder ikke nøyaktig samme bildetid hver gang (20,00000 og 20,00004 ms), så `aim` må tåle det: før begynte vurderingen på nytt hele tiden. Flaten på skjermen har alltid full størrelse, og en lavere kvalitet tegnes ved siden av og strekkes ut, så ingenting blinker.
- **Spillet sparer selv** når mer enn 6 % av bildene kommer for sent og det er prosessoren som er for treg (`Savings` i `src/render/quality.js`, også på nettet og telefonene). Trinn 1 halverer røyken, korter rekkevidden til trær og steiner og dropper fjæringen på truckene, trinn 2 går lenger og tar bort skyggene fra neste løp, og trinn 3 setter taket til 30 bilder. Den går ned midt i løpet, men opp bare mellom løpene, og husker trinnet (`monstertruck.sparing.v2`). `?debug` viser det som «sparing». I simulatoren uten JIT sparte trinn 2 rundt 27 % av tiden til JavaScript med to ruter og 10 % med fire.
- **Himmellyset** regnes ut i stedet for å slås opp i miljøkartet for hver piksel (`skyLight`, `src/render/skylight.js`), og skyggen har fire faste oppslag i stedet for fem med støy. Én spiller i 1080p gikk fra 27,9 til 18,6 ms på skjermkortet. Lakk, mynter og vann speiler som før. En ny `MeshStandardMaterial` uten eget `envMap` får det av seg selv, og `gfx.spec.js` sammenligner bildene i alle verdenene.
- **Skyggekartene koster nesten ingenting å tegne** (under 1 ms), det er oppslagene i bildet som koster. Å gjenbruke skyggene fra det som står stille er prøvd, og ga ingenting.
- **Ikke skriv til en buffer skjermkortet bruker.** OpenGL venter da til det forrige bildet er ferdig, og prosessoren og skjermkortet jobber etter tur. `replace` i `Motor/WebGL.mm` gir bufferen et nytt område når alt byttes ut, og skriver uten å vente når det bare er en bit (bremsesporene).
- **Vrakene** tegnes bare når de kan ses, og bare de nærmeste kaster skygge (`Wrecks.only`).
- **Langt unna** tegnes bakken med et grovere nett, og mynter og bokser ikke i det hele tatt (`FAR` i `src/tv/platform.js`, halvert med tre eller flere ruter).
- **HUD-en** ligger over et bilde som endres hele tiden, så alt i den settes sammen på nytt for hvert bilde. Bruk ikke `.shadow`, `.blur`, `clipShape` rundt tekst eller materialer der. `outlined` tegner omrisset inn i teksten.

Tallene under er fra en M3 Max uten JIT.

| Del | Tid |
|---|---|
| Første bane | 1,1 s (6,3 s før C++ i `Motor/World.mm`) |
| Neste bane i samme biom | 0,4–0,9 s |
| Ett steg i simuleringen med fem trucker | 0,16 ms |
| JavaScript for ett bilde med én, to, tre og fire ruter (nivået lav) | 4,9, 5,0, 6,0 og 5,3 ms (4,9, 6,3, 8,7 og 9,8 ms med én rute om gangen) |
| All lyden i et løp | 2,9 % av en kjerne |

**Alle rutene i én omgang:** three.js går gjennom scenen én gang per bilde, uansett hvor mange ruter det er (`src/render/panes.js`). `gl.panes(tall)` gir motoren kameraet til hver rute, `gl.inside` siler bort det en rute ikke ser, og `gl.sees(ruter)` sier hvor det neste skal vises. Hver tegning venter i `Motor/WebGL.mm` til noe endres, og gjentas så i rutene sine med riktig utsnitt og uniformer (`flush`).
- Uniformene som er ulike fra rute til rute står i `Slots`: kameraet, retningen til lyset og skyggekartet. En shader med en annen slik uniform må få den lagt til der.
- Alt i verdenen står stille. Det som beveger seg må merkes med `userData.moves`, ellers blir det stående.
- Gjennomsiktige ting tegnes i samme rekkefølge i alle rutene: banen, truckene og så effektene.
- `renderer.panes = null` tegner én rute om gangen igjen, så de to kan sammenlignes.

## Prøve uten en Apple TV
- Simulatoren: `npm run tv`, velg en Apple TV i Xcode og trykk ⌘R. Der tegner ANGLE fra WebKit (`Motor/Simulator.h`), for Apples OpenGL ES bruker prosessoren og er ubrukelig treg. Den koden er ikke med i appen for en ekte TV.
- `JSC_useJIT=false` i miljøet slår av JIT i simulatoren, så farten blir mer lik.
- Startargumenter: `-side "?debug"` er parameterne fra adressen på nettet (den viser også tiden til JavaScript og hvor ofte skjermkortet henger etter; `?debug&gpu` måler tiden til skjermkortet, men gjør spillet tregere), og `-js "kode"` (bare Debug) kjøres når spillet er lastet, med `window.__game` som i testene.
- Lyden: `node ios/TV/tests/lyd/kjor.mjs` sammenligner motoren med Chrome.
- Regnefunksjonene: `node ios/TV/tests/matte/kjor.mjs` sjekker at `SimMath.h` gir de samme tallene som `src/sim/math.js`. Er de ulike, får Apple TV andre baner enn telefonene.
- Lerretet: `node ios/TV/tests/lerret/kjor.mjs` tegner teksturer, skilt og kart i både Chrome og `Canvas.mm` og sammenligner dem (`minne` måler minnet).
