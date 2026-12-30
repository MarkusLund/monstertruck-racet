# Flerspiller i iPhone/iPad-appen

Undersøkt 30. desember 2026 mot iOS 27-SDK-en i Xcode 27.2 og koden på grenen `ios-app`. Ingenting er prøvd på enheter eller i simulator.

Merking av påstander:
- **[B]** belagt: lest i Apples dokumentasjon, WWDC-tekst eller SDK-header
- **[U]** utdrag: sett i søketreff fra Developer Forums e.l. Hele tråden er ikke lest (forumet stenger for automatisk henting), så ordlyd og hvilken tråd et utsagn hører til bør sjekkes
- **[M]** målt eller lest i koden her
- **[A]** antatt eller anslått, må prøves

## Kort svar
1. **A og B:** Network.framework med verten som server: én pålitelig TLS-forbindelse og én UDP-kanal per enhet. Direkte Wi-Fi mellom enhetene er et eget valg («Uten ruter»), ikke standard.
2. **C:** Cloudflare-rommene spillet allerede har. Game Center kan senere brukes til invitasjoner, ikke til transport.
3. **Telefon som kontroller** er samme app og samme forbindelse, men uten øyeblikksbilder. Det er den letteste modusen for nettet og bør lages først.
4. **Komprimer øyeblikksbildene i Swift.** Med 4–5 biler er JSON-en for stor for ett datagram. Komprimert holdt alle målte bilder seg under 850 byte.

## 1. Lokalt nett og direkte mellom enheter

### Hvilket API
- MultipeerConnectivity er avviklet fra iOS 27: headerne har `API_DEPRECATED("Use Network Framework instead", … ios(7.0, 27.0))`. [TN3213] sier det samme om hele rammeverket. **[B]** Jeg fant ingen dato for fjerning.
- `NetworkListener`/`NetworkBrowser`/`NetworkConnection` kom i iOS 26. `NWListener`/`NWBrowser`/`NWConnection` er ikke merket som avviklet, og [TN3213] sier at alt også går med dem. **[B]**
- TLS med forhåndsdelt nøkkel (PSK) virker bare i det **gamle** API-et, ikke med QUIC og ikke med TLS 1.3 ([TN3213]). **[B]** Vil vi ha kode/PIN uten sertifikater, må vi altså bruke `NWConnection`.
- [TN3213] anbefaler klient–tjener framfor at alle kobles til alle. Det er slik spillet alt virker. **[B]**

### TCP, UDP eller QUIC

| Valg | For | Imot |
|---|---|---|
| TCP + TLS-PSK **[B]** | Enkelt, Apple viser det i [WWDC19-713](https://developer.apple.com/videos/play/wwdc2019/713/) | Ett tap holder igjen alt etterpå. Greit for lobby, dårlig for `snap` |
| UDP ved siden av **[B]** | Gamle bilder kastes, ingen kø | Ingen beskjed når en klient forsvinner, så vi trenger livstegn ([TN3213]) |
| QUIC med datagrammer **[B]** | Strøm og datagrammer i én forbindelse, Apples førstevalg | Krever sertifikat. Apple har ikke noe API for å lage det, og viser til swift-certificates ([TN3213]) |

- En eldre forumtråd melder at QUIC-datagrammer ikke lot seg bruke fra Swift i det gamle API-et. **[U]** Det nye har `connection.datagrams`. **[B]**
- **Valg:** TCP + TLS-PSK for lobbyen. UDP for `snap` og `in`, der hver pakke forsegles med ChaChaPoly (CryptoKit) og en nøkkel sendt over TLS-kanalen. DTLS med PSK finnes kanskje, men er ikke belagt.

### Forsinkelse når enhetene snakker direkte (AWDL)
- Av som standard, og må slås på hos lytter, leter og forbindelse. Apple: det «can reduce network performance both for your app and for other apps on the device» ([TN3213]). **[B]**
- En Apple-ingeniør skriver at det ofte gir «significant latency … hundreds of milliseconds», også for vanlig Wi-Fi-trafikk ([751839](https://developer.apple.com/forums/thread/751839)). **[U]**
- Radioen må bytte kanal. En forsker målte svingninger på 3–90 ms ([The Register](https://www.theregister.com/2025/10/23/apple_airdrop_awdl_latency_research/)). En utvikler med `includePeerToPeer` og `interactiveVideo` melder om sterk hakking ([819926](https://developer.apple.com/forums/thread/819926)). **[U]**
- Systemet kan ikke bes om å foretrekke direkteveien, og vanlig Wi-Fi er stort sett bedre ([785308](https://developer.apple.com/forums/thread/785308)). **[U]**
- Slutt å lete **før** du kobler til, ellers forstyrrer letingen forbindelsen ([TN3213]). **[B]**
- Følge for oss: klienten bruker 2–5 bilders buffer (67–167 ms, `updateSnapDelay`). **[M]** Hikk på flere hundre ms vil synes. Kontrollermodus har ingen buffer, og der merkes hvert hikk som treg styring.

### Antall enheter og Bluetooth
- Jeg fant ingen oppgitt grense for direkte Wi-Fi. Spillets grense er fem, og fire klienter er trolig uproblematisk **[A]**.
- Bluetooth er ikke en reserve: Bonjour virker ikke lenger over Bluetooth, sier Apple-ingeniører. **[U]** Teksten i `nearby.js` om å ha Bluetooth på er derfor trolig unødvendig.

### Wi-Fi Aware (iOS 26+)
- Standardisert direkte Wi-Fi med egen sanntidsmodus (`.realtime` + `interactiveVideo`), kryptert i Wi-Fi-laget ([WWDC25-228](https://developer.apple.com/videos/play/wwdc2025/228/)). Apple foreslår å vurdere det i stedet for AWDL. **[B]**
- Krever iPhone 12+, iPad 10+, iPad Air 4+, iPad mini 6+, iPad Pro 11" (3. gen.)+ eller 12,9" (5. gen.)+ ([WiFiAware](https://developer.apple.com/documentation/wifiaware)). **[B]**
- Krever rettigheten `com.apple.developer.wifi-aware`, `WiFiAwareServices` i Info.plist og paring med PIN i Apples eget vindu (DeviceDiscoveryUI). QUIC over Wi-Fi Aware virker først fra iOS 27. **[B]**
- Største antall enheter leses fra `WACapabilities.maximumConnectableDevices` (tallet er ikke dokumentert). **Vurdering:** beste kandidat for «uten ruter» på nyere enheter, men trinn to. Paring av hver telefon er mer styr enn en kode.

### Tillatelsen «Lokalt nettverk»
- Info.plist: `NSLocalNetworkUsageDescription` (norsk forklaring) og `NSBonjourServices` med `_monstertruck._tcp`. Multicast-rettigheten trengs ikke for vår egen tjenestetype ([TN3179]). **[B]**
- All Bonjour krever tillatelsen, både hos vert og klient. Å ta imot TCP gjør det ikke. WKWebView og Safari er unntatt ([TN3179]). **[B]**
- Dialogen kommer ved første bruk, så vent til spilleren åpner «Spill sammen». Første forsøk kan bli avvist **før** brukeren har svart ([TN3179]). **[B]** `.waiting` må derfor ikke straks vises som et avslag.
- Avslag oppdages slik ([TN3179]): **[B]**
  - Leter: `.waiting(.dns(kDNSServiceErr_PolicyDenied))`, dvs. −65570
  - Forbindelse: `currentPath?.unsatisfiedReason == .localNetworkDenied`
- Det finnes ikke noe API som svarer på om appen har tilgang ([TN3179]). **[B]** Vis `denied` først når feilen har stått i et par sekunder **[A]**.

## 2. Testing uten enheter

| Hva | To simulatorer på samme Mac |
|---|---|
| Bonjour + TCP/UDP på vanlig nett | Ja, ifølge en utvikler med to simulatorer og `NWListener`/`NWBrowser` ([718461](https://developer.apple.com/forums/thread/718461)) **[U]** |
| Tillatelsesdialog og avslag | Nei: «The simulator doesn't support local network privacy» ([TN3179]) **[B]** |
| Wi-Fi Aware | Nei, bare fysiske enheter ([WiFiAware-eksempel](https://developer.apple.com/documentation/wifiaware/building-peer-to-peer-apps)) **[B]** |
| Ekte AWDL-hikk, rekkevidde, vibrasjon, gyro | Nei **[A]** |
| Game Center sanntid | Usikkert, regn med to enheter og to kontoer **[A]** |

- Flere melder `PolicyDenied` i simulatoren fra Xcode 16 / macOS 15.4 ([780655](https://developer.apple.com/forums/thread/780655), [788601](https://developer.apple.com/forums/thread/788601)). **[U]** Trolig er det Mac-ens egen sperre **[A]**. Sjekk Personvern og sikkerhet → Lokalt nettverk på Mac-en, og ha en reserve: `?host=127.0.0.1:port` rett til verten uten Bonjour.
- **Billigst først:** en falsk bro i Playwright. Sett `window.webkit.messageHandlers.monstertruck` i to sider og koble dem med `BroadcastChannel`. Da testes all JS uten Xcode, også tap, forsinkelse og feil rekkefølge. Legg det samme inn i Swift for feilsøkingsbygg, siden simulatorene deler et nett uten tap.

## 3. Over internett

### Game Center (GKMatch)
- Inntil 16 spillere i sanntid ([maxPlayers](https://developer.apple.com/documentation/gamekit/gkmatchrequest/maxplayersallowedformatch%28of:%29)). **[B]** Eldre veiledning sier 4.
- Meldingsstørrelse: dagens dokumentasjon oppgir ingen tall. Den gamle veiledningen skal ha sagt 1000 byte upålitelig og 87 kB pålitelig (gjengitt på Stack Overflow, og 87 kB støttes av en feil i [759890](https://developer.apple.com/forums/thread/759890)). **[U]** Planlegg for høyst 1000 byte.
- `.unreliable` er ment for små, hastende data. Headeren kaller den «Preferred method». **[B]**
- Nærspillere finnes via «Bluetooth or WiFi on the same subnet» ([nearby](https://developer.apple.com/documentation/gamekit/gkmatchmaker/startbrowsingfornearbyplayers%28handler:%29)). **[B]** At en kamp kan startes helt uten internett er ikke belagt, så ikke lov det.
- Krav: Game Center-rettigheten, app i App Store Connect, versjonen slått på for Game Center, innlogget spiller ([oppsett](https://developer.apple.com/documentation/gamekit/initializing-and-configuring-game-center)). **[B]** Innlogging blir et ekstra hinder for barn uten konto.
- Framtid: `GKMatch` er ikke avviklet i iOS 27-SDK-en, bare talechatten er det (iOS 18). Apple bygger videre med `GKGameActivity` og festkoder i iOS 26. **[B]** Jeg fant ingen kilde på forsinkelse.
- **Festkoder kan brukes med vår egen server** ([WWDC25-214](https://developer.apple.com/videos/play/wwdc2025/214/)): systemet lager en kode, venner får en lenke, og appen får koden. **[B]** Koden kan bli romnavnet på Cloudflare. Fin bonus senere.
- SharePlay: `GroupSessionMessenger` sender over FaceTime-kanalen og har en upålitelig modus. **[B]** Passer ikke som hovedvei, siden spillerne da må være i en samtale.

### Cloudflare-rommet mot GKMatch

| | Cloudflare (finnes) | GKMatch |
|---|---|---|
| Kode som gjenstår | Serveradresse og romvalg i appen | Ny transport, vert på en telefon, innlogging |
| Vert | Serveren, så ingen kan ødelegge ved å legge på | En spillers telefon |
| Nettleser og app sammen | Ja | Nei |
| Tap | WebSocket: ett tap stopper alt til det er sendt på nytt | Upålitelig modus |
| Kostnad | Kan passere gratisgrensen | Ingen |

- `Net.open()` bruker `location.host`. **[M]** I appen må serveradressen være en konstant (`wss://…/ws?room=…`). Workeren videresender ikke `rtc`, så alt går over WebSocket. **[M]**
- Romnavn er åpne og kan gjettes, og standard er `main`. **[M]** Appen må lage en tilfeldig kode på minst 6 tegn.
- Gratisgrensen er 100 000 forespørsler og 13 000 GB-s per dag, og 20 innkommende meldinger teller som én ([DO-priser](https://developers.cloudflare.com/durable-objects/platform/pricing/)). **[U]** `in` sendes ved hver endring, altså opptil 60/s med analog styring **[M]**. Fire spillere gir da 12 forespørsler/s, og grensen nås på rundt 2,3 timer. Med tak på 30/s blir det det dobbelte.

## 4. Telefon uten appen som kontroller

| | Nettleser mot server i iPad-appen (QR) | App Clip | Appen |
|---|---|---|---|
| Installasjon | Ingen | Nesten ingen | App Store |
| Lokalt nett | Ja, på samme Wi-Fi | **Nei**, «App Clips can't perform local network operations» ([TN3179]) **[B]** | Ja |
| Uten ruter | Nei **[A]** | Nei | Ja |
| Gyro | Nei over http: krever sikker kontekst ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/requestPermission_static)) **[U]** | Nei: CoreMotion virker ikke ([App Clip](https://developer.apple.com/documentation/appclip/choosing-the-right-functionality-for-your-app-clip)) **[B]** | Ja |
| Vibrasjon | Nei, Safari mangler `navigator.vibrate` ([caniuse](https://caniuse.com/wf-vibration)) **[U]** | Ja **[A]** | Ja |

- App Clip faller bort for lokalt spill. Nettleser er en grei **gjesteløsning** senere: `NWListener` med WebSocket i iPad-appen, og en liten side med knapper. Gjestenett som isolerer enhetene stopper den. Trafikken er ukryptert, så gi den en egen engangskode og bare rett til å sende `in`.
- En side på https kan ikke åpne `ws://` til iPad-en (blandet innhold) **[A]**. Skal gjester ha gyro, må det gå via WebRTC med Cloudflare som mellomledd, og det krever internett.

## 5. Størrelsen på øyeblikksbildene

Målt med simuleringen i Node: AI-biler, første 90 s av et løp, 2700 bilder per rad, `ev` medregnet. Tall i byte: median / 95 % / største. **[M]**

| Biler (frø) | JSON | Over 1200 B | Over 1452 B | Deflate | Binært (anslag) |
|---|---|---|---|---|---|
| 2 (7) | 874 / 985 / 1205 | 0,0 % | 0 % | 405 / 457 / 521 | 285 / 391 / 601 |
| 3 (7) | 1094 / 1254 / 1565 | 14 % | 0,1 % | 490 / 574 / 668 | 387 / 506 / 782 |
| 4 (7) | 1267 / 1438 / 1709 | 81 % | 4 % | 559 / 637 / 733 | 470 / 622 / 836 |
| 5 (7) | 1472 / 1690 / 1955 | 97 % | 58 % | 634 / 728 / 823 | 563 / 754 / 1027 |

- Grensen må leses under kjøring: `maximumDatagramSize` (UDP) eller `usableDatagramFrameSize` (QUIC). Større meldinger må vi dele opp selv ([TN3213]). **[B]** Vanlig Wi-Fi gir ca. 1452 byte over IPv6, og QUIC trolig rundt 1200 **[A]**.
- Deling på to pakker dobler omtrent tapet av bilder. **Anbefaling:** deflate hvert bilde for seg i Swift (`NSData.compressed(using: .zlib)`), og pakk ut i Swift hos mottakeren. JS og protokollen er uendret, og alt får plass i én pakke, også under 1000 byte. Blir et bilde likevel for stort, send det på TCP.
- Et binærformat gir lite ekstra, fordi hendelsene (`ev`) fortsatt er JSON. Lett gevinst: rund av tallene i `pr` og `ba`. Båndbredden er uansett liten, ca. 0,35 Mbit/s per klient med fem biler. **[M]**

## 6. Anbefalt arkitektur

Én transport i JS med `send(msg)`, `connected`, `direct` og `share(on)`. `hostMessage`/`clientMessage` og meldingsformatet er like for alle:
- `Net`: WebSocket + WebRTC, i nettleseren og mot Cloudflare fra appen. Må kunne få serveradressen inn.
- `NativeNet`: broen til Swift (TLS over TCP + forseglet UDP). Arver allerede grensesnittet fra `Net`.
- `FakeNet`: `BroadcastChannel`, bare for tester.

### Kontrollermodus (`pad`)
La telefonen være en vanlig `peer` med `pad: true`. Da virker plasser, valg av bil og `assign` som før. Verten behandler den som lokal på skjerm, i lyd og ved vibrasjon.

| Melding | Retning | Kanal | Innhold |
|---|---|---|---|
| `pad` | telefon → vert | pålitelig | `{v:1}` rett etter `hello`: jeg er kontroller, ikke send `snap` |
| `in` (utvidet) | telefon → vert | rask | `{k, th, st, br, jp, jn}`: `k` løpenummer, `jn` antall hopptrykk så langt |
| `nav` | telefon → vert | pålitelig | `{d:'up'\|'down'\|'left'\|'right'\|'ok'\|'back'}` i menyen |
| `padst` | vert → telefon | pålitelig | ved endring, høyst 5/s: `{st, slot, m, c, pl, n, lap, laps, pu}` (`m` = truck, `c` = farge-id fra `sim/looks.js`, plassens farge når den mangler, `pu` = aktiv power-up) |
| `buzz` | vert → telefon | rask | `{s, w, ms}` fra `rumbleFor` |
| `bye` | begge | pålitelig | `{why:'bg'\|'quit'\|'kick'}` |

`lobby`, `assign`, `full`, `truck` og `hostgone` brukes som i dag. `k` og `jn` bør også brukes av vanlige klienter.

### Feller i dagens kode **[M]**
1. **`in` har ikke løpenummer.** På UDP/WebRTC kan en gammel pakke overstyre en ny.
2. **Et kort hopp kan forsvinne.** Mistes pakken med `jp:true`, kommer `jp:false` rett etter. `jn` løser det.
3. **Siste input blir stående.** Låses telefonen med full gass, kjører bilen videre til forbindelsen brytes. Gå til `IDLE` etter 500 ms uten `in` (klienten sender uansett hvert 100. ms).
4. **Verten tegner alle biler** (`currentViews`), også boter og spillere med egen skjerm. En iPhone som vert for fire andre får fem ruter. I appen bør verten bare vise lokale spillere og `pad`.
5. **Vertens egen plass `l0` er alltid med.** En iPad som bare er skjerm, får en bil ingen styrer. Ta den ut når første `pad` kobler til, med mulighet for å legge den tilbake.
6. **Lyd og vibrasjon** (`updateAudio`, `feel`) gjelder bare `kind: 'local'`, og må utvides til `pad`.
7. **`snap` går til alle** når `to` mangler. Kontrollere må utelates, helst i `simStep`.

### Bro-API
JS → Swift, `postMessage({c, …})`. Nytt er merket med +.

| Kommando | Felt |
|---|---|
| `host` / `unhost` | `name`, `pid`, + `v` (protokollversjon), + `p2p` |
| `browse` | `on` |
| `join` | `id`, `pid`, + `code` |
| + `leave` / + `kick` | – / `id` |
| `send` | `to` (null = alle), `fast`, `text`, + `not` (liste som utelates) |
| `settings`, `awake`, `haptic`, `pads`, `rumble` | som i `native.js` og `main.js` |
| + `save` | `text`: hele lagringen av kampanjen (JSON-objekt, høyst 64 KiB), sendt hver gang den er skrevet |

Swift → JS, `window.__native(type, …)`:

| Hendelse | Verdier |
|---|---|
| `hosting` | `on`, `problem` (`denied` \| `network`), + `code` |
| `rooms` | `[{id, name, ok}]`, `problem` |
| `hello` / `hostgone` | `id` / – |
| + `joinfail` | `code` \| `full` \| `version` \| `denied` \| `timeout` |
| `peer`, `data`, `fast` | `id, open` / `from, text` / antall med rask kanal |
| + `link` | `{rtt, loss, p2p}` hvert sekund, til feilsøking |

Siste `save` tas vare på i `UserDefaults` og ligger i `window.__saved` (tekst) før siden kjører, også etter en ny innlasting. For stor eller ugyldig tekst lagres ikke, og `ready` sletter ikke kopien.

- **Aldri sett nettverkstekst inn i en JS-streng.** Bruk `callAsyncJavaScript(_:arguments:in:in:)`, ellers kan en annen enhet kjøre kode i webvisningen.
- `from` settes av Swift ut fra forbindelsen, aldri fra meldingen. Ta bare imot bro-meldinger fra hovedrammen og appens egne filer.
- Køen for `snap` skal ha én plass per klient: er forrige ikke sendt, erstatt det.

### Tilkobling
1. Verten lytter med TCP og annonserer `_monstertruck._tcp`. TXT: `v`, tilfeldig økt-id, salt og `p2p`. Ikke `pid`: en fast id kan spores ([TN3213]). **[B]**
2. Verten viser en kode på 6 tegn og en QR-kode. Nøkkelen er PBKDF2 (kode, salt, 200 000 runder) og brukes som TLS-PSK. **Kjent begrensning:** en falsk vert på samme nett kan gjette koden i etterkant ut fra ett forsøk på å koble til (ca. 30 biter). Koden gjelder bare for økta og gir bare adgang til spillet, så det er godtatt. En løsning krever en PAKE-protokoll, f.eks. SPAKE2+.
3. Inne i TLS: klienten sender `pid` og versjon, verten svarer med nummer, UDP-port og nøkkel for UDP. Samme `pid` gir samme nummer, og ny forbindelse erstatter den gamle.
4. UDP-pakke: retning, løpenummer og forseglet innhold. Forkast gamle numre. Bruk egen nøkkel per retning, så et løpenummer aldri brukes to ganger med samme nøkkel. Livstegn hvert sekund.
5. Kommer UDP aldri fram, går alt over TCP. Klienten leter gjerne med direkte Wi-Fi på, men stopper letingen før den kobler til. Bare verter med `p2p=1` får direkteforbindelse. **[A]**

### Trusselmodell (familiespill)

| Trussel | Tiltak |
|---|---|
| Nabo eller medpassasjer blir med | Kode kreves, ny kode hver økt, 5 feil gir ny kode, vert kan kaste ut |
| Avlytting | TLS og forseglet UDP. En 4-sifret kode kan prøves ut i etterkant fra et opptak, så bruk 6 tegn. Et kraftig skjermkort trenger trolig timer på den **[A]**, godt nok for en økt |
| Ondsinnet deltaker | Grenser på størrelse (16 kB) og takt (120/s), felt sjekkes som i dag, `esc()` på navn, ingen tekst kjøres som kode |
| Falsk vert | Uten koden mislykkes TLS. Klienten må fortsatt sjekke `snap` (`sameType` gjør det for truckfeltene) |
| Personvern | Lagnavn i stedet for enhetsnavn, ingen `pid` i annonsering |

### Rekkefølge
1. **JS alene:** rett fellene 1–7, lag `pad`-modus og `FakeNet`, test i Playwright.
2. **Swift-transport:** Bonjour, TCP med PSK, forseglet UDP og deflate. Test med to simulatorer.
3. **Kontroller på ekte enheter:** iPad + 2 iPhoner på vanlig Wi-Fi. Mål tid fra trykk til bilde, mål: under 60 ms **[A]**.
4. **Egen skjerm på samme nett**, med test av avslag, bakgrunn og ny tilkobling.
5. **Cloudflare i appen:** serveradresse, romkode, tak på 30 `in`/s.
6. **Uten ruter:** AWDL bak et valg. Mål hikk med 2, 3 og 5 enheter. Er det for ujevnt, prøv Wi-Fi Aware.
7. **Eventuelt:** festkoder fra Game Center, nettleser som gjestekontroller.

### Åpne spørsmål som må prøves
- Hvor ille er AWDL-hikkene i praksis, og hjelper det at iPad-en ikke er på noe Wi-Fi?
- Virker UDP mellom to simulatorer på iOS 27, og må Mac-en gi tillatelse?
- Går verten i bakgrunnen, stopper trolig løpet **[A]**. Hvor raskt må klientene få beskjed (`bye`), og hvor lenge holdes plassen?

[TN3213]: https://developer.apple.com/documentation/technotes/tn3213-moving-from-multipeer-connectivity-to-network-framework
[TN3179]: https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy
