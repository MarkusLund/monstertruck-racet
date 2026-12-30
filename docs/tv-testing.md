# Teste spillet på en ekte Apple TV

Skrevet 30.12.2026 for Xcode 27.2 og tvOS 27. Ingen Apple TV var koblet til, så oppskriften bygger på Apples dokumentasjon og hjelpetekstene i verktøyene. **[B]** = bekreftet i kilden, **[P]** = prøvd på denne maskinen, **[A]** = antatt.

# Del 1: Oppskrift

## Du trenger
- Apple TV 4K 2. generasjon (2021) eller nyere for tvOS 27. Appen krever tvOS 26, så HD og første 4K virker også, med tvOS 26.
- Mac og Apple TV på samme nett, med IPv6 slått på i ruteren. Alt går trådløst eller over nettverkskabel.
- En kontroller, en iPhone med appen eller bare Siri Remote.

## Koble til (én gang)
Vinduet «Devices and Simulators» er erstattet av **Device Hub** i Xcode 27. tvOS har **ingen utviklermodus**: menyen «Developer» dukker opp i innstillingene når TV-en er paret.

1. TV-en: **Settings > Remotes and Devices > Remote App and Devices**. La siden stå åpen.
2. Xcode: **Xcode > Open Developer Tool > Device Hub** (eller **Manage Devices…** i menyen for kjøremål).
3. Trykk **+** og **Pair Nearby Device…**, velg Apple TV, velg TV-en og trykk **Next**.
4. Skriv inn PIN-koden fra TV-en. Svar ja hvis Mac-en spør om å finne enheter på nettet.
5. Xcode > Settings > Apple Accounts: logg inn. Velg team under Signing & Capabilities.

Finner ikke Mac-en TV-en: sjekk IPv6 og nettet, og start TV-en på nytt. Etter en større tvOS-oppdatering må den pares på nytt.

## Kjøre
Fra Xcode: `npm run tv`, velg `MonstertruckTV` og TV-en, trykk ⌘R. Fra kommandolinja:

```bash
TV="Stue"                               # navnet fra: xcrun devicectl list devices
npm run build:tv && xcodegen -s ios/project.yml
xcodebuild -project ios/Monstertruck.xcodeproj -scheme MonstertruckTV \
  -destination "platform=tvOS,name=$TV" -allowProvisioningUpdates -derivedDataPath /tmp/mt-tv build
xcrun devicectl device install app -d "$TV" /tmp/mt-tv/Build/Products/Debug-appletvos/MonstertruckTV.app
xcrun devicectl device process launch -d "$TV" --terminate-existing --console \
  -e '{"OS_ACTIVITY_DT_MODE":"enable"}' no.haavelund.monstertruck -- -side debug
```

- `--console` viser loggen til appen avslutter. `OS_ACTIVITY_DT_MODE` trengs for at `NSLog` (linjene «SPILL …») skal bli med. Ctrl-C stopper også appen.
- `-side debug` er det samme som `?debug` på nettet: fps og oppløsning på skjermen og i loggen.
- Paring fra kommandolinja: `xcrun devicectl manage pair -d "$TV"`.

## Feilsøke
| Hva | Hvordan |
|---|---|
| JavaScript | Safari > Settings > Advanced > vis funksjoner for utviklere. Så **Develop > (TV-en) > JSContext**: konsoll og feilsøking. Mangler TV-en: velg **Use for Development…** og skriv PIN |
| Bilder per sekund | `-side debug`, eller TV-ens **Settings > Developer > Show Graphics HUD** |
| Ytelse | Xcode > Open Developer Tool > Instruments: Time Profiler (C++ og JavaScriptCore) og Game Performance. Eller `xcrun xctrace record --template 'Time Profiler' --device "$TV" --attach MonstertruckTV --time-limit 20s` |
| Logg i etterkant | Console-appen, eller `sudo log collect --device-name "$TV" --last 10m --output tv.logarchive` |
| Krasj | Device Hub > TV-en > inspektøren **Reports** > **Crashes**. Eller `xcrun devicectl device info files -d "$TV" --domain-type systemCrashLogs`, og så `device copy from` |
| For mye minne | Jetsam-rapporter ligger bare på TV-en, ikke i Organizer |
| Skjermbilde | `xcrun devicectl device capture screenshot -d "$TV" --destination tv.png` |

Mål ytelse med Release (Edit Scheme > Run > Build Configuration) og uten debugger. `-js` virker bare i Debug.

## Sjekkliste for første kjøring
1. Starter uten svart skjerm, og «tegneflaten … er ikke klar» står ikke i loggen.
2. fps med 1, 2 og 4 ruter. Noter modellen.
3. Fire kontrollere, og hva som skjer når en kobles fra midt i løpet.
4. ☰/○ på kontrolleren og tilbake på Siri Remote, både i menyen og i løpet.
5. Avslutt appen helt og start igjen: valg og kampanje er der fortsatt.

# Del 2: Fakta med kilder

## Paring og verktøy
- [B] Device Hub, stegene over, IPv6 og ny paring etter oppgradering: [Managing devices in Device Hub](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub).
- [B] «In tvOS, there's no Developer Mode»: [Enabling Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device).
- [B] devicectl parer Apple TV trådløst, installerer, starter og henter krasjlogger: [Command line](https://developer.apple.com/documentation/xcode/interacting-with-devices-using-the-command-line). [P] Valgene er lest i `devicectl help`.
- [B, ikke Apple] `OS_ACTIVITY_DT_MODE=enable` sender NSLog/os_log til `--console`: [Shorebird PR 3971](https://github.com/shorebirdtech/shorebird/pull/3971).
- [B] Krasj- og jetsam-rapporter: [Crash reports and device logs](https://developer.apple.com/documentation/xcode/diagnosing-issues-using-crash-reports-and-device-logs).
- [B] Xcode 27 feilsøker tvOS 17 og nyere. Kontroller kan bare kobles til visionOS-simulatoren gjennom Device Hub: [Xcode 27](https://developer.apple.com/documentation/xcode-release-notes/xcode-27-release-notes).
- [B] Metal-HUD-en slås på i tvOS-innstillingene: [Metal HUD](https://developer.apple.com/documentation/xcode/monitoring-your-metal-apps-graphics-performance). [A] Usikkert om den viser noe for OpenGL ES. Bruk `-side debug`.
- [B] **Safari kan feilsøke en JSContext på Apple TV**, både på enhet og i simulator. Simulatoren trenger ingen paring: [Inspecting tvOS](https://developer.apple.com/documentation/safari-developer-tools/inspecting-tvos). `JSGlobalContextSetInspectable` gjelder også C-API-et, fra tvOS 16.4, og er av som standard: [Enabling inspection](https://developer.apple.com/documentation/safari-developer-tools/enabling-inspecting-content-in-your-apps). Kontekstens navn settes med `JSGlobalContextSetName`.
- [B] Gratis konto: appen må installeres på nytt etter 7 dager, maks 3 apper per enhet, 3 enheter og 10 App ID-er. Betalt medlemskap trengs for App Store Connect: [Compare memberships](https://developer.apple.com/support/compare-memberships/).

## Krav i App Store
- [B] Regel 2.4.3: appen skal kunne brukes med Siri Remote **eller** kontroller. Krever spillet kontroller, må det stå tydelig i metadataene: [Review Guidelines](https://developer.apple.com/app-store/review/guidelines/#2.4.3).
- [B] tvOS-spill kan kreve kontroller og får da merket «Game Controller Required». Apple anbefaler likevel fjernkontrollen som reserve, og spillet må sjekke om en kontroller finnes og be om en: [Game controls](https://developer.apple.com/design/human-interface-guidelines/game-controls).
- [B] `GCRequiresControllerUserInteraction` har bare nøklene `iOS` og `visionOS`, **ikke tvOS**: [nøkkelen](https://developer.apple.com/documentation/bundleresources/information-property-list/gcrequirescontrolleruserinteraction). På tvOS styres det av profilene under Game Controllers: [WWDC16 607](https://developer.apple.com/videos/play/wwdc2016/607/). [A] Bare `ExtendedGamepad` gir merket. Et gammelt forumsvar sier i stedet `GCSupportsControllerUserInteraction = NO` ([51490](https://developer.apple.com/forums/thread/51490)), så sjekk i App Store Connect før innsending.
- [B] `MicroGamepad` = Siri Remote 1. generasjon, `DirectionalGamepad` = 2. generasjon: [GCSupportedGameControllers](https://developer.apple.com/documentation/bundleresources/information-property-list/gcsupportedgamecontrollers).
- [B] Tilbake-knappen: i løpet = pause, i en undermeny = ett nivå opp, i hovedmenyen = ut til Hjem-skjermen: [Remotes](https://developer.apple.com/design/human-interface-guidelines/remotes). Med `GCEventViewController` gjøres det ved å sette `controllerUserInteractionEnabled = true` i hovedmenyen og `false` ellers (WWDC16 607).
- [B] Samme bundle-ID og samme app i App Store Connect gir ett kjøp: [Add platforms](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-platforms/).
- [B] Skjermbilder: 1920×1080 eller 3840×2160: [Screenshots](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/).

## Lagring
- [B] UserDefaults: varsel ved 512 kB, og **systemet avslutter appen ved 1 MB**: [sizeLimitExceeded](https://developer.apple.com/documentation/foundation/userdefaults/sizelimitexceedednotification). Den gamle guiden sier 500 kB, og at alt annet lokalt kan slettes: [tvOS-guiden](https://developer.apple.com/library/archive/documentation/General/Conceptual/AppleTV_PG/index.html).
- [B] iCloud key-value: 1 MB og 1024 nøkler: [NSUbiquitousKeyValueStore](https://developer.apple.com/documentation/foundation/nsubiquitouskeyvaluestore).
- [B] Uten «User Management» deler alle brukerne på TV-en samme lagring: [Personalizing](https://developer.apple.com/documentation/tvservices/personalizing-your-app-for-each-user-on-apple-tv).

## Ikon og Top Shelf
| Del | 1x | 2x | Kilde |
|---|---|---|---|
| App Icon (2–5 lag) | 400×240 | 800×480 | [HIG](https://developer.apple.com/design/human-interface-guidelines/app-icons), [katalogformatet](https://developer.apple.com/library/archive/documentation/Xcode/Reference/xcode_ref-Asset_Catalog_Format/BrandAssetsType.html) |
| App Icon - App Store (2–5 lag) | 1280×768 | – | katalogformatet |
| Top Shelf Image Wide | 2320×720 | 4640×1440 | [HIG](https://developer.apple.com/design/human-interface-guidelines/top-shelf) |
| Top Shelf Image (eldre) | 1920×720 | 3840×1440 | katalogformatet, [Unity](https://docs.unity3d.com/ScriptReference/AppleTV.tvOSPlatformIconKind.TopShelfImage.html) |

- [P] Strukturen under er kompilert uten feil med `actool` for tvOS 26. **Det bakerste laget må være helt ugjennomsiktig**, ellers feiler bygget. Manglende 2x eller Top Shelf gir ikke engang et varsel, så det må sjekkes for hånd.
- Lag rektangulære bilder uten runde hjørner. Hold motivet unna kanten, som beskjæres når ikonet vippes.
- Byggvalg: `ASSETCATALOG_COMPILER_APPICON_NAME: App Icon & Top Shelf Image` ([P] som i Xcodes egen mal).
- Oppstartsbilde: tvOS bruker ikke lenger bildefiler. Dokumentasjonen nevner `UILaunchScreen` bare for iOS, men Xcodes maler har både den og `LaunchScreen.storyboard`.

```
App Icon & Top Shelf Image.brandassets/Contents.json
  App Icon.imagestack/Contents.json                      { "layers": [{ "filename": "Foran.imagestacklayer" }, { "filename": "Bak.imagestacklayer" }], "info": … }
    Foran.imagestacklayer/Contents.json                  { "info": … }        (forreste lag først)
      Content.imageset/Contents.json                     { "images": [{ "idiom": "tv", "filename": "1x.png", "scale": "1x" }, { …, "scale": "2x" }], "info": … }
  App Icon - App Store.imagestack/…                      likt, men bare 1x
  Top Shelf Image Wide.imageset/Contents.json            som Content.imageset
  Top Shelf Image.imageset/Contents.json
```
```json
{ "assets": [
    { "filename": "App Icon - App Store.imagestack", "idiom": "tv", "role": "primary-app-icon", "size": "1280x768" },
    { "filename": "App Icon.imagestack", "idiom": "tv", "role": "primary-app-icon", "size": "400x240" },
    { "filename": "Top Shelf Image Wide.imageset", "idiom": "tv", "role": "top-shelf-image-wide", "size": "2320x720" },
    { "filename": "Top Shelf Image.imageset", "idiom": "tv", "role": "top-shelf-image", "size": "1920x720" } ],
  "info": { "author": "xcode", "version": 1 } }
```

## OpenGL ES
- [P] `OpenGLES.framework` og `CAEAGLLayer` finnes i tvOS 27.2-SDK-en, merket avviklet fra tvOS 12. [B] Jeg fant ingen varsler om fjerning i utgivelsesnotatene for [tvOS 27](https://developer.apple.com/documentation/tvos-release-notes/tvos-27-release-notes) og [27.2](https://developer.apple.com/documentation/tvos-release-notes/tvos-27_2-release-notes). [A] Den kan bli borte i en senere hovedversjon.
- [P] Headerne har `EXT_color_buffer_half_float` og `KHR_texture_compression_astc_ldr`, men ikke `EXT_color_buffer_float`. Regn med at den siste mangler. ETC2 er en fast del av OpenGL ES 3.0.
- [B] Brikkene klarer ASTC, ETC2 og 4x MSAA fra A8 og opp, og RGBA16Float kan tegnes til med MSAA: [Metal-tabellene](https://developer.apple.com/metal/Metal-Feature-Set-Tables.pdf). [A] Det samme gjelder gjennom OpenGL ES. Listen fra `glGetString(GL_EXTENSIONS)` på enheten er fasiten.

## Modeller og kontrollere
| Modell | Brikke | Siste tvOS |
|---|---|---|
| Apple TV HD (2015) | [A8](https://support.apple.com/en-us/111928) | 26 |
| 4K 1. generasjon (2017) | [A10X](https://support.apple.com/en-us/111929) | 26 |
| 4K 2. generasjon (2021) | [A12](https://support.apple.com/en-us/111922) | 27 |
| 4K 3. generasjon (2022) | [A15](https://support.apple.com/en-us/111839) | 27 |
| 4K 4. generasjon (2026) | [A19](https://support.apple.com/en-us/149359) | 27 |

- [B] tvOS 27 krever 2. generasjon eller nyere: [MacRumors](https://www.macrumors.com/2026/06/08/tvos-27-compatible-apple-tv-models/). [P] Simulatorprofilene stopper HD og første 4K på 26, og 4. generasjon krever 27.2.
- [B] **Maks fire Bluetooth-kontrollere, men bare én når TV-en også bruker Bluetooth-lyd** (f.eks. AirPods): [Apple](https://support.apple.com/en-us/111099). Siri Remote kommer i tillegg (WWDC16 607).
