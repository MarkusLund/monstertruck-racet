# Rammeverk og ytelse for iPhone og iPad

Skrevet 30. desember 2026 (iOS 27.2 SDK, Xcode 27.2, three.js 0.186.1). Ingenting er målt på en ekte enhet ennå.

Merking: **[B]** belegg i Apple-dokumentasjon, SDK-header, WebKit-kilde/bugzilla eller three.js. **[K]** lest i koden vår. **[S]** svakere kilde (forum, presse, enkeltmålinger). **[A]** antakelse, må måles. WebKit-kilden er lest på `main` 30.12.2026 og kan avvike fra det som følger med iOS 27.

## 1. Konklusjon

Behold valget: tynt Swift-skall + WKWebView + lokalt pakket spill + native nett, kontrollere og vibrasjon. Jeg fant én reell svakhet som ikke kan løses med lovlige midler: **WKWebView er låst til ca. 60 bilder/s, også på ProMotion**. Er 120 Hz et krav, må tegningen være native. Ellers er flaskehalsen vår egen tegnerekkefølge på delt skjerm (avsnitt 5), og den kan rettes.

| Alternativ | For | Mot | Dom |
|---|---|---|---|
| Swift + WKWebView | Samme kode som nettet, JIT, full kontroll på skallet | 60 Hz-tak, minnetak vi ikke styrer, GPU-kall går via egen prosess | **Velg** |
| Capacitor 8 | Ferdig skall og plugin-system, iOS 15+ [B1] | Også WKWebView, så samme tak. Nett, kontrollere og haptikk må uansett skrives native. Enda en avhengighet | Nei, gir lite |
| Metal/RealityKit | 120 Hz, dybde/MSAA i flisminne, full kontroll | ca. 8 500 linjer tegning/geometri [K] må skrives om og vedlikeholdes dobbelt | Bare hvis 120 Hz er et krav |
| SceneKit | Enkelt API | I vedlikeholdsmodus, Apple fraråder det for nye apper [B2] | Nei |
| Unity/Godot | Verktøy, 120 Hz, Android | Alt skrives om, og determinismen mot Cloudflare-serveren må gjenskapes i et annet språk [A] | Nei |
| JavaScriptCore + native tegning | Simuleringen (ca. 3 500 linjer) gjenbrukes, 120 Hz | JSC i appens prosess har ikke JIT [S1], og hele tegningen må likevel skrives om | Plan B: mulig vei til 120 Hz |

Plan B er realistisk fordi simuleringen er ren JS uten DOM. Om den er rask nok uten JIT ved 60 steg/s er ikke målt [A].

## 2. WKWebView, punkt for punkt

**JIT.** Finnes i WKWebView, men er ikke lenger ubetinget.
- `WKWebpagePreferences.securityRestrictionMode` (iOS 26.4+) har standardverdien `.none`. `.maximizeCompatibility` slår av JIT [B3]. Ikke sett den.
- På iOS 27 kjører sider over vanlig `http://` uten JIT. WebKit bekrefter at det er meningen («Enhanced Security») [B4]. Innsenderen målte 4–5× tregere på en enkel løkke og 20–60× på tung kode. Kilden slår bare til på skjemaet `http` og unntar localhost [B5], så et eget skjema skal gå fri [A: bekreft med en JIT-test på enheten].
- **Felle:** å åpne `npm start` via LAN-adressen i appen eller Safari gir falske, elendige tall på iOS 27. Mål pakket bygg eller https.
- Låsemodus (Lockdown Mode) slår av WebGL og gamepad [B6], og JIT [S1b]. Vis en forklaring i stedet for svart skjerm.

**WebGL2.** Støttes og går via ANGLE til Metal, i en egen GPU-prosess. MSAA er fast 4× (`min(4, maxSamples)`) [B7], så 2× kan ikke velges for hovedlerretet.

**WebGPU.** På som standard fra iOS 26 [B8], også i WKWebView [S2]. Ikke verdt det nå: `ShaderMaterial` og `onBeforeCompile` støttes ikke i `WebGPURenderer` og må skrives om til TSL [B9]. Vi har rundt 20 slike steder i 13 filer [K]. three.js kaller den fortsatt eksperimentell og anbefaler `WebGLRenderer` for rene WebGL2-apper [B9]. Jeg fant ingen troverdige målinger som viser gevinst for et spill som vårt.

**Minne.** Apple oppgir ingen grense. Én logg viser at WebContent ble drept ved 2048 MB på iPhone 17 Pro med 12 GB. Apple bekreftet i tråden at iPhone har strengere grenser enn iPad [S3]. Rettigheten for økt minne gjelder appens egen prosess og hjalp ikke. Hold webinnholdet under ca. 500 MB [A].
- Når prosessen dør kalles `webViewWebContentProcessDidTerminate` [B10], og visningen blir blank. Skallet må laste siden på nytt, vise «Spillet ble startet på nytt», og stoppe etter 2–3 forsøk på kort tid.
- GPU-prosessen kan dø alene. Da kommer `webglcontextlost`. Koden har ingen håndtering av det [K]. three.js gjenoppretter det meste, men innholdet i render targets (miljøkartet, `sky.js:168`) må lages på nytt [A].
- Vert og simulering ligger i WebContent, så en krasj avslutter løpet for alle. Vurder å lagre et øyeblikksbilde native hvert sekund.

**Bildefrekvens.** `PreferPageRenderingUpdatesNear60FPSEnabled` er på overalt unntatt visionOS [B6]. Ønsket om et offentlig API (bug 294338) er fortsatt åpent, sist endret 24.11.2026 [B11]. Capacitor/Tauri-plugins bruker et privat API. Det bryter retningslinje 2.5.1, så ikke gjør det. Et blogginnlegg hevder at OffscreenCanvas i en worker omgår taket. Ikke planlegg med det: WebKits egen worker-`rAF` bruker et intervall på 15 ms [B12].

**Strømsparing og varme.** Strømsparingsmodus halverer bildefrekvensen, altså 30 [B13]. Varme gjør det *ikke* som standard (`RespondToThermalPressureAggressively: false`), så det må vi gjøre selv.

**Lasting.** Bruk `WKURLSchemeHandler` [B14] med f.eks. `spill://app/index.html`. ES-moduler over `file://` stoppes av CORS [S4], og Vite-bygget bruker absolutte stier. Egne skjemaer registreres som CORS-aktiverte og regnes som sikker kontekst i WebKit-kilden [B5]. Skallet må sette riktig MIME-type (`text/javascript`). Bytt aldri skjema eller vertsnavn etter lansering: da forsvinner `localStorage` (rekorder, `pid`).

**Lyd.** Web Audio alene får kategorien `ambient` [B15], som dempes av lydløsbryteren og blander seg med spillerens egen musikk. Det er rimelig oppførsel for et spill. `navigator.audioSession.type = 'playback'` spiller også i lydløs (iOS 17+) [B16]. La det være et valg i menyen. WebKit setter kategorien selv, så ikke sett den fra Swift i tillegg [A]. Etter samtale eller Siri: `sound.js:93` reagerer bare på `visibilitychange`, og `unlock` krever et trykk [K]. Lytt på `statechange`, og la Swift si fra når avbruddet er slutt.

**Kontrollere.** Gamepad API finnes, men har hatt feil der den bare virket når webvisningen var first responder ved lasting (bug 269292, rettet) [S5]. GameController fra Swift er riktig valg, og `exclusive` i `native.js` hindrer dobbel telling. Send bare endringer over broen. Kontrollerknapper kan også flytte fokus i UIKit. `GCEventInteraction` (iOS 18+) er laget for å styre dette [B17].

**Kanter og safe area.** I view controlleren: `preferredScreenEdgesDeferringSystemGestures = .all` (første sveip går til spillet), `prefersHomeIndicatorAutoHidden` og `prefersInterfaceOrientationLocked` (iOS 26) [B17]. Test auto-skjuling og utsatte bevegelser sammen [A: de kan motvirke hverandre]. Sett `scrollView.contentInsetAdjustmentBehavior = .never`. `index.html` har `viewport-fit=cover`, men `env(safe-area-inset-*)` brukes ingen steder [K], så HUD og styrepute kan havne under Dynamic Island.

**Nytt i iOS 27-SDK-et som stopper oss om vi glemmer det:** UIScene-livssyklus kreves, ellers starter ikke appen [B18]. Launch screen kreves ved innsending. `UIRequiresFullScreen` slår ikke lenger av endring av størrelse, så iPad-vinduet kan få alle størrelser midt i et løp [B19].

## 3. App Store

- **4.2 Minimum functionality:** appen må være mer enn «a repackaged website» [B20]. Dette er den reelle risikoen, og vurderingen er skjønnsmessig. Jeg fant ingen offisiell garanti for pakkede webspill.
- **4.7** gjelder programvare som *ikke* ligger i binæren [B20]. Alt vårt er pakket, så den skal ikke gjelde [A: tolkning]. Dermed gjelder heller ikke forbudet i 4.7.2 mot å gi webinnhold native API-er.
- **2.5.2:** ikke last ned kode som endrer funksjoner. Ingen «hent siste versjon fra Cloudflare». Data (frø, øyeblikksbilder) er greit.
- **2.5.1:** bare offentlige API-er, altså ikke 120 Hz-trikset.

For å gå klar: full funksjon i flymodus fra første start; berøring, native kontrollere og haptikk; lokalt spill mellom enheter; ingen nettadresser, `Enter`/`kbd`-hint, «åpne i nettleser» eller lenkedeling i app-modus (`main.js:672`, `:710` og `:724` har slike i dag [K]); eget ikon og launch screen; tekst for lokalt nett i Info.plist; personvernmanifest. Skriv i merknadene til kontrollen at alt innhold er pakket, og legg ved video av flerspiller og kontroller. Game Center er et billig, tydelig native pluss, men ikke et krav.

## 4. Laveste iOS-versjon og enheter

**Anbefaling: iOS/iPadOS 26.0.** Bygg med 27-SDK-et.
- Alle iPhoner som kjører 26 kan også kjøre 27 [S6]. Apple målte 79 % av iPhone og 68 % av iPad på 26 per 7. juni 2026 [B21]. Tallet for 26 + 27 er trolig høyere nå [A].
- Apple krever minst iOS 13 som mål [B22], og SDK-et anbefaler 17.0. Å gå ned til 18 gir iPhone XS/XR, men også iPad 7 med A10 [A]. Det er dyr testing for få brukere.
- Vil du slippe A12-iPadene, velg 27.0. Krav kan senere bare lempes, ikke skjerpes, via `UIRequiredDeviceCapabilities` [S7].

| | iOS/iPadOS 26 | iOS/iPadOS 27 |
|---|---|---|
| Eldste iPhone | iPhone 11, SE 2 (A13) | De samme |
| Eldste iPad | iPad 8, mini 5, Air 3 (A12), Pro 2018 (A12X) | iPad 9 (A13), mini 6 (A15), Air 4 (A14), Pro 2020 (A12Z) [S8] |

**Hvor mye raskere?** Geekbench 6 Metal, enkeltopplastinger [S9]: A13 ca. 11 200–14 000, A14 ca. 16 000, A15 (4 kjerner) ca. 15 000, A19 Pro ca. 45 700, A20 Pro ca. 64 000. Det er **ca. 4,5–6× fra A13 til A20 Pro**. Apple oppgir selv 40 % fra A19 Pro til A20 Pro [B23]. Dette er regnetester, ikke spill, så bruk forholdet bare som startpunkt.

**Pikslene betyr like mye som brikken.** Med dagens tak på DPR 2: iPhone 17 Pro 1,4 MP, iPhone 11 1,5 MP, iPad 9 **3,5 MP**, iPad Pro 13" **5,7 MP**. iPad 9 har samme brikke som iPhone 11, men over dobbelt så mange piksler. Nivåene må derfor ha et tak i megapiksler, ikke bare DPR.

## 5. Hva som koster på Apples GPU-er

Apple-GPU-er tegner i fliser og skyggelegger bare synlige, ugjennomsiktige flater. Det dyre er å flytte vedlegg mellom flisminne og RAM, og gjennomsiktighet/`discard` [B24]. Rangert etter hva jeg tror gir mest:

1. **Skyggekart flettet inn mellom rutene** (`render.js:246–264`). three.js tegner skyggekartet inne i hvert `render()`-kall (`WebGLRenderer.js:1737`) før bakgrunnen (`:1784`) [K]. Hver rute bryter altså hovedpasset, og 4×-bufferne for *hele* lerretet må lagres og hentes igjen. Øvre grense uten komprimering på iPad 13": 5,7 MP × 4 × 8 byte = 182 MB per flytting, og ca. 9 flyttinger ved fire ruter gir ~1,6 GB per bilde [A, regnet]. **Tiltak:** tegn alle skyggekart først (ett per rute), så alle rutene i ett pass med `shadowMap.autoUpdate = false`. Kart og `shadow.matrix` må byttes per rute. Lag en prototype først.
2. **Tømming før skyggene** (`render.js:244`). Samme problem med bare én rute: `clear()` åpner hovedpasset, så avbryter skyggekartet det. Tøm etter skyggene, og bare når det finnes tomme ruter.
3. **`preserveDrawingBuffer: true`** (`render.js:62`). Uten den kan WebKit forkaste farge og dybde etter visning [B7]. Ingenting i `src/` leser lerretet tilbake [K]. Sett den til `manual` hvis testene trenger den.
4. **Fragmentkostnad × piksler.** Bakken er dyrest: 7 teksturoppslag (`scenery.js:149–156`) med anisotropi 8 (`scenery-util.js:49`), pluss 5 skyggeoppslag, miljøkart og ACES. Veien har 4 oppslag og mye matematikk (`roadmesh.js:208–270`). Himmelen har 7 (`sky.js:49–61`), men tegnes sist, så bare synlig himmel koster.
5. **`discard` i hele veiens shader** (`roadmesh.js:269`) gjør veien til «feedback»-geometri og svekker fjerningen av skjulte flater, selv der ingenting forkastes. Kutt åpningen i geometrien i stedet.
6. **Gjennomsiktig røyk.** Partikler opptil 900 px (`fx.js:59`), 1 400 i poolen (`fx.js:14`), tegnet i alle ruter. Verst når kameraet står i støvet. Sett taket til en andel av rutehøyden.
7. **MSAA** er billig når prøvene blir i flisminnet, og dyrt så lenge punkt 1–3 ikke er rettet. Rett dem før du slår av antialias.
8. **Tegnekall og hjørner.** Hvert WebGL-kall går til GPU-prosessen. Alt gjentas per rute og per skyggekart. Lister under 16 000 trekanter blir ett objekt for hele banen (`scenery-util.js:78`) og siles aldri. Antall er ikke målt [A].

**Andre feil og sløsing for mobil** [K]:
- `quality.js:7–8` er låst til 60 bilder/s. I strømsparing (33 ms) senkes oppløsningen to trinn, går så tilbake til full, venter 60 s og **gjentar for alltid**, med synlig pumping. Målet må settes utenfra.
- `render.js:176–186`: under kvalitet 0,7 kastes skyggekartet og lages på nytt midt i løpet, rett når det allerede hakker.
- `main.js:575–578`: bak menyen tegnes hele 3D-scenen i full kvalitet, med `backdrop-filter: blur` oppå (`style.css:28`). Det varmer telefonen før løpet. Tegn i 30, og bytt sløringen med en tett bakgrunn.
- `truckportrait.js:14`: den ekstra WebGL-konteksten frigjøres aldri. Frigjør den når løpet starter.
- `render.js:133`: synkron kompilering ved hver ny bane. Prøv `compileAsync` bak en lasteskjerm.
- `scenery.js:13`: 441 × 441 = 194 000 hjørner regnes ut på hovedtråden ved hver bane. Mål på A13.

## 6. Grafikknivåer

Startverdier, **alle [A]** til de er målt. Piksler per brikke er skalert etter tallene i avsnitt 4. De forutsetter at punkt 1–3 er rettet.

| Bryter (fil:linje) | Lav | Middels | Høy | Ultra |
|---|---|---|---|---|
| Brikker | A12, A12X/Z, A13 | A14, A15, A16 | M1, M2, A17 Pro, A18 | A18 Pro, A19+, A20 Pro, M3+ |
| Maks DPR (`render.js:162`) | 1,5 | 2 | 2 | 2,5 (iPad 2) |
| Maks megapiksler, hele lerretet (`render.js:162`) | 1,0 | 1,6 | 3,0 | 5,0 |
| Laveste trinn (`quality.js:6`) | 0,62 | 0,62 | 0,62 | 0,74 |
| Skyggekart, 1–2 ruter (`render.js:181`) | 1024 | 1024 | 2048 | 2048 |
| Skyggekart, 3–5 ruter (`render.js:181`) | av, bruk mørk flekk (`truckmesh.js:244`) | 512 | 1024 | 1024 |
| Halv bredde på skyggefeltet, 1–2 / 3–5 ruter (`render.js:181`) | 40 / – | 48 / 36 | 58 / 48 | 58 / 48 |
| Antialias (`render.js:62`) | av | på (4×) | på | på |
| Rekkevidde dekor, faktor på 820 m (`render.js:180`, `scenery-util.js:63`) | 0,5 | 0,7 | 1,0 | 1,2 |
| Samme ved 3–5 ruter | 0,35 | 0,5 | 0,72 | 0,9 |
| Dekor, andel beholdt (`scenery-util.js:75`) | 0,5 | 0,75 | 1 | 1 |
| Skygge fra dekor (`scenery-util.js:95`) | av | på | på | på |
| Bakkenett (`scenery.js:13`) | 300 | 360 | 440 | 440 |
| Teksturoppslag bakke (`scenery.js:149–156`) | 2 (bare ovenfra) | 4 | 7 | 7 |
| Anisotropi (`scenery-util.js:49`, `roadmesh.js:80`) | 2 | 4 | 8 | 8 |
| Skylag med sollys (`sky.js:59–61`) | av (3 oppslag færre) | på | på | på |
| Partikler (`fx.js:14`) | 500 | 900 | 1400 | 1400 |
| Største partikkel, andel av rutehøyden (`fx.js:59`) | 0,35 | 0,5 | 0,7 | 0,9 |
| Bildetak i løp (`main.js:790`) | 60, 30 ved 3–5 ruter | 60 | 60 | 60 (120 kun hvis Apple åpner) |
| Bildetak i meny | 30 | 30 | 30 | 30 |

Rekkevidde over 1 krever at tåken i biomet skjuler kanten. Dekorandelen må ikke fjerne noe med kollisjon. Den må velges med den seedede generatoren, og simuleringen må aldri se nivået. Nivå per enhet er da trygt i flerspiller.

**Valg på enheten**
1. Swift leser `hw.machine`, `MTLDevice.supportsFamily`, `physicalMemory`, `thermalState` og `isLowPowerModeEnabled`. Verdiene legges inn med `WKUserScript` ved `documentStart`, for antialias kan bare velges når konteksten opprettes.
2. Familie gir grunnnivå: Apple5–6 → Lav, 7–8 → Middels, 9 → Høy, 10 eller nyere → Ultra. Ukjent og nyere → Ultra. Modelltabellen gir unntak: M1/M2 → Høy, A18 Pro, M3 og M4 → Ultra. Tabellen kan lages fra Xcodes `device_traits.db`: A13 = Apple6, A14/M1 = 7, A15/A16/M2 = 8, A17 Pro/A18/M3/M4 = 9, A19/M5 = 10, A20 Pro = 11 [B25]. Databasen har rare verdier for A12-iPader, så stol på `supportsFamily` når appen kjører.
3. Startoppløsning = min(DPR, maks DPR, √(maks MP / CSS-areal)). `quality.js` ganger dette med trinnet sitt.
4. `AdaptiveQuality` får målet `T` inn: SLOW = 1,26 × T, SMOOTH = 1,056 × T, med T = 16,7 eller 33,3 ms. Nullstill den når T endres.
5. Varme: `.serious` → ett nivå ned for det som kan endres i farta (piksler, partikler, rekkevidde). `.critical` → i tillegg 30 bilder/s. Gå opp igjen først etter 60 s på `.nominal`/`.fair`. Les `thermalState` før du abonnerer, ellers kommer ikke varselet [B17].
6. Strømsparing: T = 33,3 og behold oppløsningen. 30 bilder gir uansett halv last.
7. La spilleren overstyre: Auto / Batteri / Pent.

Bytt skyggekart, nett og antialias bare mellom løp. Bare oppløsning, partikler og rekkevidde skal endres underveis.

## 7. Måle ærlig

- **Ikke simulator.** Apple skriver at den ikke er en nøyaktig test av ytelse eller minne [B26]. Bruk den til layout, safe area og størrelser. Heller ikke Chrome på Mac.
- **Minst tre enheter:** iPhone 11/SE 2 (gulvet), iPad 9 (verste piksler per brikke) og en ny iPhone Pro. Har du bare én, lån en iPad 9 først.
- **Release-bygg, pakket spill, uten Web Inspector.** Aldri LAN-`http` (JIT av på iOS 27).
- **Fast løype:** samme frø per biom, autopilot, 1/2/4/5 ruter, 10 minutter. De siste to minuttene er resultatet, for varme avgjør. Batteri over 50 %, uten lader, ca. 20 °C, fast lysstyrke.
- **Rapporter fordeling, ikke snitt:** p50/p95/p99 bildetid, andel over 20 ms, oppløsningstrinn over tid, `thermalState`, og `renderer.info` (tegnekall, trekanter). `?debug` (`main.js:780`) viser bare snitt per halvsekund.
- **Skill CPU og GPU:** bildetid fra `rAF` er avrundet til skjermen. Slå av `AdaptiveQuality` og kjør ved DPR 0,5: blir det mye raskere, er det GPU/piksler. Hjelper det ikke, er det CPU eller tegnekall.
- **Instruments:** Metal System Trace på enheten viser pass og last/lagre. WebGL tegnes av WebKits GPU-prosess, så ta opp hele systemet, ikke bare appen [A: ikke prøvd]. Jeg fant ingen Apple-dokumentasjon for WebGL-tilfellet.
- **A/B i denne rekkefølgen:** `preserveDrawingBuffer`, tømming, samlede skyggekart, uten skygge, uten MSAA, uten partikler. Én endring om gangen.

**Første milepæl før videre appbygging:** pakket spill i WKWebView på den eldste enheten, 1 og 4 ruter i 10 minutter. Klarer ikke A13 stabile 60 med én rute på nivå Lav etter punkt 1–3, må rammeverksvalget vurderes på nytt.

## Kilder

- B1 capacitorjs.com/docs/updating/8-0 · B2 developer.apple.com/videos/play/wwdc2025/288
- B3 SDK 27.2 `WKWebpagePreferences.h` · B4 bugs.webkit.org/show_bug.cgi?id=324968
- B5 WebKit `EnhancedSecurityTracking.cpp`, `SecurityOrigin.cpp`, `WebPage.cpp` · B6 WebKit `UnifiedWebPreferences.yaml`
- B7 WebKit `WebGLDefaultFramebuffer.cpp` · B8 webkit.org/blog/17333 · B9 threejs.org/manual/en/webgpurenderer
- B10 SDK `WKNavigationDelegate.h` · B11 bugs.webkit.org/show_bug.cgi?id=294338 · B12 WebKit `WorkerAnimationController.cpp`
- B13 WebKit `AnimationFrameRate.cpp`, `Page.cpp` · B14 developer.apple.com/documentation/webkit/wkurlschemehandler
- B15 WebKit `MediaSessionManagerCocoa.mm` · B16 bugs.webkit.org/show_bug.cgi?id=237322 og 251532
- B17 SDK `UIViewController.h`, `GCEventInteraction.h`, `NSProcessInfo.h`
- B18 developer.apple.com/documentation/uikit/transitioning-to-the-uikit-scene-based-life-cycle · B19 Apple TN3192
- B20 developer.apple.com/app-store/review/guidelines · B21 developer.apple.com/support/app-store · B22 developer.apple.com/news/upcoming-requirements
- B23 apple.com/newsroom/2026/09/apple-debuts-iphone-18-pro-and-iphone-18-pro-max
- B24 WWDC20 10632, og «Tailor your apps for Apple GPUs and tile-based deferred rendering»
- B25 Xcode 27.2, `iPhoneOS.platform/usr/standalone/device_traits.db` · B26 help.apple.com/simulator (søkeutdrag)
- S1b daringfireball.net/2024/06/apple_disables_webkits_jit_in_lockdown_mode (søkeutdrag)
- S1 lucid.co/techblog/2019/01/03/javascriptcore-10-months-later og Apple-forum 746159 (søkeutdrag) · S2 Apple-forum 770862 (søkeutdrag)
- S3 Apple-forum 823061 · S4 Apple-forum 705380 · S5 bugs.webkit.org/show_bug.cgi?id=269292 (søkeutdrag)
- S6 macrumors.com/2026/06/08/ios-27-supports-iphone-11-newer · S7 wwdcnotes.com, WWDC20 10621
- S8 everymac.com og appleinsider.com om iPadOS 27 (everymac motsier seg selv om Pro 3. gen)
- S9 browser.geekbench.com og notebookcheck.net (søkeutdrag, enkeltopplastinger)
