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
| `menu(act)` | `Menu` (`src/menu.js`) | `act`, `view`, `helpOpen`, `toggleHelp(on)`, `nav({ dx, dy })`, `deal()`, `render(view)`, og bare her: `confirm()` (true når markøren står på en knapp med egen handling, ellers starter løpet) og `hide()` |
| `campaign(act, settle)` | `CampaignScreen` (`src/campaignscreen.js`) | `open`, `nav({ dx, dy }, confirm, back)`, `render(view)` |
| `screen(ctx, side, client)` | `createScreen` (`src/screen.js`) | `update(views, now, force)`, `truckName(i)`, `toast(text)`, `note(note)` |
| `soundPanel(sound)` | `SoundPanel` (`src/soundpanel.js`) | `open`, `toggle(on)`, `nav({ dx, dy }, confirm, back)`, `render()` |

- `show(part, state)` (`src/tv/ui.js`) sender tilstanden til en del når den er endret. `null` = vises ikke. Delene er `menu`, `help`, `hud` (rutene, sjelden), `live` (tallene i HUD-en, opptil 30 ganger i sekundet), `center`, `intro`, `results`, `toast`, `notes`, `sound`, `campaign`, `loading` (banen bygges) og `error`. «live» går til `Live` i `Store.swift`, der hvert tall observeres for seg.
- `image(key, draw)` sender et lerret (portrett, banekart) én gang. De eldste slippes når de tar over 100 MB. Tilstanden viser til det med navnet.
- SwiftUI henter alt fra `Store` (`ios/TV/UI/Store.swift`): `store["menu"]` er en `JSON`-verdi, og `store.images[key]` er et bilde. Visningene har ingen knapper og ikke noe fokus fra UIKit. All styring går gjennom `Input` i JS, så kontrollere og telefoner virker likt.
- Skjermen er alltid 1920×1080 punkter. Alt som skal leses holdes 80 punkter fra sidene og 60 fra topp og bunn (kanten kan være skjult på en TV), utenom HUD-en i delt skjerm.

## Styring
Swift sender bare det som er nede. Hva det betyr bestemmes i `src/tv/`, og prøves uten TV i `tests/tv-kontrollere.spec.js`.

- **Kontrollere** (`Pads.swift` → `src/tv/pads.js`): opptil fire med fast plass 0–3. Meldingen `padnames` har typen og navnet GameController gir hver knapp, og `keys.js` gjør dem om til tegnene på skjermen. På Nintendo er OK knappen det står A på. En enkelt Joy-Con har egne knapper i løpet (`sideways`). Lyset får fargen til trucken (`light`).
- **Fjernkontroller** (`Remote.swift` → `src/tv/remote.js`): meldingen `remote` er `[x, y, ringX, ringY, ok, play, menu]`. x og y er fingeren, ringX og ringY er piler og klikk på ringen. Siri Remote kommer fra GameController. TV-ens egen fjernkontroll (HDMI-CEC eller infrarødt) kommer som `UIPress`, også når `controllerUserInteractionEnabled` er av.
- I menyene er fjernkontrollen et tastatur: sveip eller pil = piltast, klikk = Enter, tilbake = Esc, spill/pause = `KeyE` (neste truck).
- I løpet er den `input.touch`: gassen går av seg selv, finger, ring og piler svinger, klikk hopper, og spill/pause eller ned er brems og rygg. Klikket som gir rakettstart hopper først når det har vært sluppet etter GO.
- **Hvem fjernkontrollen styrer:** spiller 1 når ingen har kontroller. Er det kontrollere eller telefoner her, gir den ingen egen truck før noen velger «Kjør med fjernkontrollen også» øverst i oppsettet (`remoteSeat`). Kjørte noen med den i forrige løp (`driven`), beholder den plassen når en telefon blir med.
- **Tilbake ut av appen** krever at UIKit får trykket. JS melder `home` når oppsettskjermen er øverst, og da slås `controllerUserInteractionEnabled` på. Den må meldes av før en bane bygges, for da står JavaScript stille. I løpet må tilbake eller ☰ trykkes to ganger.
- `GCSupportsMultipleMicroGamepads` må være `true` i Info.plist, ellers får vi ikke ringen på Siri Remote 2. generasjon og nyere.
- Et Bluetooth-tastatur sender tastene med navnene nettleseren bruker, og styrer spiller 1. `platform.typing` er true når det var det siste som ble brukt. `platform.keyboard` er alltid false, så det gir ingen spiller 2.
- **Telefon som kontroller** er det samme som mot en iPad (`Host.swift`, `src/app/pad.js`). I to simulatorer på samme Mac må telefonen startes med `-direkte 127.0.0.1:24900` hvis noe på Mac-en stopper TLS på LAN-adressen. Da viser telefonen «Feil kode» selv om koden er riktig.

## Farten
Tallene er fra en M3 Max uten JIT. En Apple TV er flere ganger tregere, og ingenting er målt på en ekte ennå.

| Del | Tid |
|---|---|
| Første bane | 1,1 s (6,3 s før C++ i `Motor/World.mm`) |
| Neste bane i samme biom | 0,4–0,9 s |
| Ett steg i simuleringen med fem trucker | 0,16 ms |
| JavaScript for ett bilde med én, to, fire og fem ruter | 3,5, 5,7, 11,3 og 13,6 ms |
| All lyden i et løp | 2,9 % av en kjerne |

Derfor går tre eller flere ruter i 30 bilder i sekundet (`EVERY_OTHER` i `src/tv/platform.js`).

## Prøve uten en Apple TV
- Simulatoren: `npm run tv`, velg en Apple TV i Xcode og trykk ⌘R. Der tegner ANGLE fra WebKit (`Motor/Simulator.h`), for Apples OpenGL ES bruker prosessoren og er ubrukelig treg. Den koden er ikke med i appen for en ekte TV.
- `JSC_useJIT=false` i miljøet slår av JIT i simulatoren, så farten blir mer lik.
- Startargumenter: `-side "?debug"` er parameterne fra adressen på nettet, og `-js "kode"` (bare Debug) kjøres når spillet er lastet, med `window.__game` som i testene.
- Lyden: `node ios/TV/tests/lyd/kjor.mjs` sammenligner motoren med Chrome.
- Regnefunksjonene: `node ios/TV/tests/matte/kjor.mjs` sjekker at `SimMath.h` gir de samme tallene som `src/sim/math.js`. Er de ulike, får Apple TV andre baner enn telefonene.
- Lerretet: `node ios/TV/tests/lerret/kjor.mjs` tegner teksturer, skilt og kart i både Chrome og `Canvas.mm` og sammenligner dem (`minne` måler minnet).
