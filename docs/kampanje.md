# Kampanje for én spiller

Plan, 30. desember 2026. Etappe 1–5 og 7 er bygget. Etappe 6 (utseende over nett) er plan. Koden i planen er lest på grenen `ios-app` (`4a4012c`), før etappe 1.

### Etappe 1: det som ble annerledes enn planen
- **Kaptein Makrell** har fått egne tall: rakettstart hver gang, sterkt gummibånd (`rubber` 0,3 og `chase` 0,9), og han søler hvert 12. sekund i stedet for hvert 14. Det første varselet kommer etter 3 sekunder når han leder. Målt ble løpene jevnere, og modellen «Liten» vinner fortsatt 75–100 prosent på Lett og Middels.
- **`startPlan(plan)`** får bare det kampanjen vet: `{ seed, laps, ais, boss, softer, truck, intro }`. Verten finner selv spilleren og fordeler truckene. `looks` og `help` kommer med etappe 3 og 4.
- **Velger spilleren bossens truck**, kjører begge den. Fargene er forskjellige.
- **Målet står i introen** under nedtellingen, for eksempel «Ta 15 mynter for to stjerner, 30 mynter for tre», og mot bossen navnet hans og mottrekket.
- **Fjernspillere** får en ny tilstand i `lobby` (`campaign`) mens verten står i skjermene, og feltet `camp: { boss }` når de ser på, så bossen har navnet sitt også der. En eldre app viser «Et løp pågår» og «Bot 1».
- **Kampanjen åpnes fra hovedmenyen** (`docs/hovedmeny.md`) eller med `C`. R2 åpnet den før, men gjør det ikke lenger.
- **En telefon som kontroller** er spilleren når den har tatt vertens plass. Pilene, OK og truckvalget på den virker i skjermene.
- **Et kapittel om gangen:** kampanjen åpner rett på Fjorden, for kartet hører til etappe 5.

### Etter etappe 7: kortere vei til neste forsøk
- **«Så nær!»** etter et løp uten full seier: en strek fram til neste stjerne med det ekte tallet («Bare 14 meter bak Kaptein Makrell»), og et merke der det beste forsøket stoppet.
- **Ny start midt i løpet:** hold R eller ☰, eller to trykk på «Start på nytt» i appen. Forsøket teller ikke.
- **Kort nedtelling** (2 sekunder i stedet for 3) når det samme løpet kjøres på nytt. To pip er nok til å treffe rakettstarten.
- **Første tap går fortsatt innom løpskortet,** for der tilbys kjørehjelpen.

### Etappe 2–4: det som ble annerledes enn planen
- **Ingen egen bossintro.** Løpskortet for bossen er introen: replikken, særtrekket, mottrekket og de to truckene mot hverandre.
- **Premien vises når den ikke er sett** (`profile.seen`), ikke bare rett etter løpet. Den som slo Kaptein Makrell i første utgave, og den som gikk «Hjem» fra resultatet, får se den neste gang kampanjen åpnes. En medspiller ser sin når figuren selv åpner kampanjen.
- **Etter bossen:** resultat, premier og så kapitlet med «Du har klart Fjorden!» der «Hjem» er hovedknappen. «Hjem» står øverst til venstre på alle skjermene utenom løpskortet og garasjen.
- **Er det flere figurer på enheten,** spør kampanjen hvem som kjører hver gang den åpnes, med den som var med sist som hovedvalg.
- **Garasjen åpnes på det man har råd til,** ellers på truckene. `spent` brukes ikke: saldoen regnes ut fra det som er kjøpt.
- **Garasjen viser det hver fane handler om:** trucker, malingsspann, mønsteret på nært hold og flammer. Trucken står på et podium foran en plate i sin egen farge, og kanten under hver flis sier om tingen er i bruk, din, til salgs, for dyr eller låst. Et kjøp gir stempelet «Kjøpt!», mynter og en egen lyd.
- **Kjørehjelpen tilbys etter et tap** på løpskortet. Den første gangen går «Prøv igjen» derfor innom kortet, og siden rett til løpet.
- **Medspilleren** er en av de andre på samme skjerm, helst med egen kontroller eller telefon. Hen er figuren sin (den første av de andre, og et trykk bytter) eller «Gjest». En gjest får ingenting lagret. Bossen får fargen til plassen sin, så han er grønn når to kjører.
- **«Min truck»** finnes for figurer som har valgt farge, mønster eller flamme. Den står etter truckene med navnet på figuren under. En telefon som kontroller blar i det samme, for trucken vises på vertens skjerm.
- **En telefon som kontroller** får fargen til trucken sin i `padst` (`c`, id-en i `COLORS`). Fargen til andre skjermer hører til etappe 6.
- **`rewards`** fra oppgjøret viser hva løpet ga, men skjermene bruker `unseenPrizes`.

### Etappe 5 og 7: det som ble annerledes enn planen
- **De to etappene kom samtidig,** så ingen verden står som «Kommer» på kartet.
- **Kampanjen åpner på kartet** når Høstskogen er åpen. En ny figur kommer rett til Fjorden, og kartet er ett trykk unna. Den som har slått en boss uten å ha sett premien, begynner med premien og kapitlet hans, og «Neste verden» er hovedknappen der.
- **«Hjem» fra et kapittel** går om kartet.
- **Tre forsøk på bossen uten seier** åpner neste verden, og da er «Neste verden» hovedknappen i resultatet til man har kjørt et løp der. «Prøv igjen» står ved siden av.
- **Oppdraget vises i kortet øverst i ruta:** tallet mot det neste målet og tre stjerner. Den neste fylles underveis. Mot klokka er alle tatt fra start, og den ytterste tømmes. Første stjerne er tent hele tiden, for den får alle som fullfører. Rundetidene er borte fra kortet så lenge, og myntene når det ikke er dem det gjelder.
- **Med medspiller** har hver rute sitt eget tall, men stjernene følger den beste av dere, som i resultatet.
- **Finalen vises når alle åtte bossene er slått,** ikke når Kaptein Komet er det: man kan komme til Månen forbi en boss man ikke har slått. Den vises én gang per figur (`finale` i `profile.seen`).
- **Bakgrunnen** er en bane fra verdenen. Kartet beholder den som er der, så det bygges ingen baner mens man blar.
- **Protokollen er den samme.** En eldre app som ser på en ny boss, viser «Bot 1».

Merking: **[K]** lest i koden, **[S]** simulert i node med spillets egen simulering (metoden står i del 5), **[A]** antatt og må prøves.

## 1. Kort sammendrag

**Hva:** Åtte kapitler, ett per miljø, med fire løp i hvert: to vanlige løp, ett oppdrag og en boss. Slår du bossen, vinner du trucken. Underveis samler du poeng som kan brukes på farger, mønstre og turboflammer i garasjen. Ett kapittel tar rundt et kvarter, og hele kampanjen trolig halvannen til to og en halv time.

**De viktigste valgene:**

| Valg | Hvorfor |
|---|---|
| De ti truckene er frie overalt, også i kampanjen. Det som låses opp, er nytt: åtte bosstrucker, åtte farger, fjorten mønstre og fem flammer | Ingen mister noe de har i dag |
| Alt er utseende. Ingen truck blir raskere | Flerspiller forblir rettferdig, og en søster som har spilt mer, har ikke en bedre bil |
| Det en på enheten har vunnet, kan alle på enheten bruke i vanlig spill | Mindre krangel. Garasjen i kampanjen er likevel hver sin |
| Neste løp åpnes når du har fullført, uansett plassering. Hver gang du taper, blir motstanderne litt roligere | Ingen blir stående fast |
| «Kjørehjelp» for de minste: gassen går av seg selv, og spillet hjelper til med å styre | I simuleringen er dagens Lett for vanskelig for en helt fersk sjåfør |
| To på sofaen kan spille sammen, og begge får premien | Kampanjen går på vertens skjerm, som alt kan dele bildet |
| Kampanjen kjøres alltid på enheten selv, aldri på Cloudflare | Der er det serveren som kjører løpet. Kampanjen virker dermed også uten nett i appen |
| `SIM_VERSION` økes ikke | Banene og øyeblikksbildet er uendret, så dagens app kan fortsatt spille på nett. (Økt til 2 senere, da banene ble like i alle nettlesere, se `sim/math.js`. Navn, karakter og lengde på de 32 banene er som før. Økt til 3 da banene fikk tunneler, kløfter og flere kryssinger. Da fikk 21 av de 32 løpene nye frø, og de gamle tidene nullstilles med `TRACKS` i `sim/campaign.js`.) |

Ingen kjøp, reklame, daglige belønninger, tilfeldige premier, nedtellinger eller varsler. Alle priser og krav vises på forhånd.

**Første etappe** er Fjorden: fire løp, stjerner, poeng, en boss med egen evne og lagring. Den er nok til å se om barna liker ideen.

## 2. Spilldesign

### 2.1 Gangen i det
Velg figur → kart → kapittel → løpskort → løp → resultat → kart. Bossen har en intro før løpet og en premieskjerm når den er slått.

- **Løp 1–4** åpnes etter hverandre når det forrige er fullført. «Fullført» betyr at løpet gikk til mål for noen, for spillet stopper når den første er i mål (`game.js:184-192`) **[K]**. Avslutter man selv, teller det ikke.
- **Neste kapittel** åpnes når bossen er slått, eller etter tre forsøk. Trucken må fortsatt vinnes, og bossen venter til man vil prøve igjen.
- Alle løp kan kjøres om igjen for flere stjerner.

**Stjerner**, høyst 96:

| | ★ | ★★ | ★★★ |
|---|---|---|---|
| Vanlig løp (du og tre boter) | Fullført | 2. plass | 1. plass |
| Oppdrag (alene på banen) | Fullført | Mål 1 | Mål 2 |
| Boss (du mot bossen) | Fullført | – | Slått |

### 2.2 Kapitler og løp
Frøene gir faste baner. Alle er kontrollert mot `biomeForSeed`, `pickStyle` og `trackName` **[S]**. Rekkefølgen går fra korte og brede baner til is, smale gater og lav tyngdekraft.

| Kapittel | Løp 1 | Oppdrag | Løp 2 | Boss |
|---|---|---|---|---|
| 1 Fjorden | 71 Ferjekaisvingen, rundbane, 1238 m × 2 | 2079 Fjordbrua, **myntjakt**, 1424 m × 2 | 183 Fjordraketten, fart, 1500 m × 2 | 1903 Lakssløyfa, åttetall, 1698 m × 2 |
| 2 Høstskogen | 1108 Løvhauglassoen, sløyfe, 1436 m × 2 | 2812 Gummistøveltrampolina, **vrakfest**, 1608 m × 2 | 1020 Kantarellstripa, fart, 1722 m × 2 | 476 Elgdumpa, motocross, 1704 m × 2 |
| 3 Stranda | 3746 Måkeringen, rundbane, 1308 m × 3 | 146 Krabbelynet, **mot klokka**, 1680 m × 2 | 1042 Badeballsløyfa, åttetall, 1406 m × 3 | 1306 Krabbespiralen, sløyfe, 1712 m × 3 |
| 4 Ørkenen | 232 Sandkassesnurren, sløyfe, 1496 m × 3 | 2912 Kamelhumpa, **stilshow**, 1570 m × 2 | 1120 Solstikktoppen, fjellpass, 1780 m × 3 | 216 Skorpionkrøllen, teknisk, 1354 m × 3 |
| 5 Vinterfjellet | 401 Brunostkringla, åttetall, 1362 m × 3 | 1777 Skiførespagettien, **myntjakt**, 1438 m × 2 | 65 Israketten, fart, 1888 m × 3 | 2617 Isbjørntoppen, fjellpass, 2016 m × 3 |
| 6 Byen | 470 Rushtidspiralen, sløyfe, 1468 m × 3 | 1126 Pølsebodhoppeslottet, **vrakfest**, 1524 m × 2 | 398 Neonkløveret, knute, 1998 m × 2 | 350 Asfaltknuten, teknisk, 1454 m × 3 |
| 7 Vulkanen | 2171 Askekarusellen, rundbane, 1424 m × 3 | 51 Chililynet, **mot klokka**, 1538 m × 2 | 139 Glohumpa, motocross, 1452 m × 3 | 155 Dragesløyfa, åttetall, 1576 m × 3 |
| 8 Månen | 109 Romskipspiralen, sløyfe, 1420 m × 3 | 381 Marsboerdumpa, **stilshow**, 1574 m × 2 | 101 Kraterflyet, fart, 2072 m × 3 | 1117 Månevirvaret, knute, 2076 m × 3 |

I løp 2 kjører bossens truck med som en av botene, uten evnen sin. Da har man sett den før det gjelder. To runder krever ingen endring i `Game`: `laps` er et fritt tall der, og bare oppsettskjermen er låst til 1, 3 og 5 (`setup.js:8`) **[K]**.

### 2.3 Oppdragene
Det er fire nye løpstyper, og alle bruker noe spillet alt teller (`stats.js`, `truck.score`). De gir et barn som taper kappløp, noe det kan vinne. Flere typer trengs ikke.

| Oppdrag | Teller | Lett ★★ / ★★★ | Middels | Vanskelig |
|---|---|---|---|---|
| Myntjakt | `t.score` (mynter, og ett for hvert knuste vrak) | 15 / 30 | 25 / 45 | 35 / 60 |
| Vrakfest | `wrecks` | 3 / 6 | 5 / 9 | 7 / 12 |
| Stilshow | `style` (triks, vrak, rakettstart) | 200 / 500 | 500 / 1200 | 1000 / 2500 |
| Mot klokka, Krabbelynet | tid | 1:48 / 1:31 | 1:27 / 1:17 | 1:17 / 1:12 |
| Mot klokka, Chililynet | tid | 1:38 / 1:23 | 1:20 / 1:11 | 1:11 / 1:06 |

Grensene er satt ut fra hva sjåførmodellene og AI-en klarte på de samme banene **[S]**. Modellene gjør ikke triks, så stilgrensene er de mest usikre.

### 2.4 Bossene
Hver boss har ett særtrekk som et barn kan se, forstå og finne et mottrekk til. Evnene bruker power-ups som finnes: `giveItem(t, forced)` kan alt gi en bestemt ting (`game.js:330`) **[K]**. Et varsel vises i HUD-en ett sekund før.

| # | Boss | Personlighet | Truck å vinne | Særtrekk | Mottrekk |
|---|---|---|---|---|---|
| 1 | Kaptein Makrell | Skryter av fisk han aldri fikk | **Makrellen**, fiskeskøyte med kran og livbøyer | Søler tran (olje) hvert 14. s når han leder | Kjør ved siden av ham, ikke rett bak |
| 2 | Elgar | Sindig, helt til noen sier «hopp» | **Geviret**, elg med stort gevir | Tar alle hopp og gjør triks for turbo. Ingen evne, bare kjørestil | Hold bakken og ta snarveiene |
| 3 | Krabbe-Klara | Går sidelengs og ler av alle som ikke gjør det | **Klypa**, krabbe med to klør | Drifter gjennom alle svinger og får turbo ut av dem | Lær deg hopp-drift, eller ta henne på rettstrekkene |
| 4 | Grusomme Gro | Snill mot dyr, streng mot trucker | **Brodden**, skorpion med hale | Legger miner hvert 14. s når hun leder | Hopp over dem |
| 5 | Frost-Frida | Rolig og kald, sier nesten ingenting | **Fresen**, snøfreser med lys på taket | Får nytt skjold hvert 22. s, så raketter og miner preller av | Kjør rent på isen. Skjoldet gjør henne ikke raskere |
| 6 | Betong-Berit | Har alltid et veiarbeid på gang | **Trommelen**, betongbil med tønne som snurrer | Sperrer veien hvert 20. s når hun ligger bak | Kjør rundt i gresset, eller hopp |
| 7 | Drage-Dag | Lett å tenne, lett å tilgi | **Ildtunga**, drage med vinger og eksos i gapet | Turbo hvert 12. s | Ligg i dragsuget hans |
| 8 | Kaptein Komet | Har øvd på alle de andre | **Tallerkenen**, UFO på hjul | Bytter mellom olje, mine og turbo når han leder, og skjold, turbo og sperre når han ligger bak | Alt du har lært |

- **Bossen er slått når du kommer i mål foran den.** Den er alene mot deg, så det aldri er tvil om hvem som vant.
- Trucken vises på premieskjermen og kan kjøres med en gang.
- Bossen er en god taper, og håner aldri et barn som tapte.

### 2.5 Vanskelighet og tap
Nivåene er Lett, Middels og Vanskelig, som i dag. De velges per figur og kan byttes når som helst uten å miste noe. Premiene er like på alle nivåer.

Tre faste nivåer er for grovt til åtte kapitler. AI-en får derfor desimalnivå, der tallene i `PARAMS` (`ai.js:15-19`) blandes. En ny rad under Lett gir ekstra rolige motstandere. Heltallene 0, 1 og 2 gir nøyaktig dagens AI: prøvd på frø 7 med samme sluttid på alle tre **[S]**.

| Styrke i kapittel | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Lett | −0,8 | −0,7 | −0,6 | −0,5 | −0,4 | −0,3 | −0,2 | −0,1 |
| Middels | 0 | 0,15 | 0,3 | 0,45 | 0,6 | 0,75 | 0,9 | 1 |
| Vanskelig | 1,2 | 1,3 | 1,4 | 1,5 | 1,6 | 1,7 | 1,85 | 2 |

De tre botene har styrken i tabellen, 0,1 under og 0,2 under. Med medspiller legges 0,2 til.

**Når man taper:** Du får stjernen for å ha fullført og poengene for myntene. Neste løp er åpent. Prøver du igjen, er styrken 0,3 lavere for hvert forsøk uten ★★ (mot bossen: uten seier), ned til −1. Skjermen sier det rett ut: «Motstanderne tar det litt roligere nå.» Hjelpen er borte igjen når løpet er klart.

**Kjørehjelp** (av, litt, mye) velges per figur. Gassen går av seg selv, og styringen er en blanding av barnets og AI-ens: 35 eller 65 prosent AI. Bremsen og hoppet er barnets eget. Andel seire mot tre boter i de vanlige løpene **[S]**:

| Sjåførmodell | Styrke −1 | −0,5 | 0 | 0,5 | 1 | 2 |
|---|---|---|---|---|---|---|
| Nybegynner uten hjelp | 3 % | 0 % | 0 % | 0 % | 0 % | 0 % |
| Nybegynner, 35 % hjelp | 100 % | 100 % | 94 % | 75 % | | |
| Liten | 100 % | 94 % | 78 % | 53 % | 6 % | 0 % |
| Barn | 100 % | 100 % | 100 % | 100 % | 94 % | 38 % |
| Øvet | 100 % | 100 % | 100 % | 100 % | 94 % | 34 % |

Modellene er laget av meg og ikke målt på mennesker. Tabellen viser at styrken virker som en jevn skala, ikke hvor den bør stå for et bestemt barn.

**For voksne:** Slås en boss på Vanskelig, får kapitlet en krone på kartet. Kronen låser ikke opp noe. AI-en kan ikke bli mye bedre enn dagens Vanskelig bare med tallene i `PARAMS`: tre forsøk på en «mester» brukte like lang tid på et løp alene som før, om lag 93 s i snitt **[S]**. Vil eieren ha hardere motstand senere, må AI-en kjøre bedre, ikke bare raskere.

### 2.6 Poeng

| Kilde | Poeng |
|---|---|
| Hver mynt i løpet (`t.score`) | 1, høyst 80 per løp |
| Hver ny stjerne i et løp | 40 |
| Første gang en boss slås | 100 |

Poeng går aldri tapt. Etter et tap får man også for myntene. Taket på 80 gjør at det ikke lønner seg å kjøre samme løp i det uendelige.

En gjennomkjøring ga 6450–7250 poeng i snitt for alle sjåførmodellene **[S]**. Alt i garasjen koster 6350, så det meste kan kjøpes på én gjennomkjøring.

### 2.7 Hva som låses opp

| Hva | Antall | Hvordan |
|---|---|---|
| Bosstrucker | 8 | Slå bossen |
| Kapittelmønstre: Bølger, Løvfall, Palmer, Sanddyner, Snøkrystaller, Neon, Lavasprekker, Stjernehimmel | 8 | 10 av 12 stjerner i kapitlet |
| Farger: rosa, turkis, hvit, svart, lime, oransje, marine, gull | 8 | 300 poeng hver = 2400 |
| Mønstre: Sjakkruter, Lyn, Tiger, Prikker, Kamuflasje, Hjerter | 6 | 450 poeng hver = 2700 |
| Turboflammer: blå, grønn, rosa, lilla, regnbue | 5 | 250 poeng hver = 1250 |

Rød, blå, grønn, gul og lilla, de ti truckene og deres egne mønstre er gratis fra start.

**Når det skjer.** Kjøretiden er simulert **[S]**. Jeg har lagt til ett minutt per løp til nedtelling, menyer og premier **[A]**. Poengene er for modellen «Liten» på Lett.

| Etter | Liten på Lett | Barn på Middels | Poeng i alt | Nytt |
|---|---|---|---|---|
| 2 løp | 5 min | 4 min | ca. 280 | Første flamme |
| Kapittel 1 | 10 min | 9 min | ca. 700 | Makrellen, Bølger |
| Kapittel 2 | 20 min | 19 min | ca. 1500 | Geviret, Løvfall |
| Kapittel 3 | 33 min | 29 min | ca. 2300 | Klypa, Palmer |
| Kapittel 4 | 46 min | 39 min | ca. 3100 | Brodden, Sanddyner |
| Kapittel 5 | 59 min | 50 min | ca. 4000 | Fresen, Snøkrystaller |
| Kapittel 6 | 73 min | 60 min | ca. 4800 | Trommelen, Neon |
| Kapittel 7 | 85 min | 71 min | ca. 5600 | Ildtunga, Lavasprekker |
| Kapittel 8 | 1 t 47 min | 1 t 25 min | ca. 6600 | Tallerkenen, Stjernehimmel |

Det blir råd til omtrent to ting i garasjen per kapittel. Barn som må prøve flere ganger, bruker lengre tid: «Liten» på Middels trengte 54 løp mot 34 på Lett **[S]**, altså rundt to og en halv time. Å samle alle stjerner og kroner kommer i tillegg.

### 2.8 Trucker og farger i vanlig spill
**I dag [K]:** Modellen er bare utseende (`trucks.js:1-2`), velges fritt, og to kan ikke ha samme (`setup.js:57-67`). Fargen følger plassen (`render.js:178-185`) og går igjen i HUD, minikart, resultater og effekter.

**Etterpå:**
- **Uten egne valg er alt som før.** Plass 1 er rød, plass 2 er blå, og så videre.
- Når en spiller blar i truckene, kommer først de ti frie, så bosstruckene enheten har vunnet, og til slutt hver figurs «Min truck» med farge, mønster og flamme. Oppsettskjermen får ingen nye knapper.
- **Fargen følger da spilleren, ikke plassen,** og alt på skjermen følger med. Den som er rosa, er rosa i HUD-en og på minikartet. Startnummeret følger fortsatt plassen.
- **To kan ikke ha farger som ligner.** Disse parene regnes som like: rød–oransje, gul–oransje, gul–gull, oransje–gull og blå–marine. Den som står først, får ønsket sitt. Deretter prøves plassens farge, så neste ledige. Regelen ga fem ulike farger for alle 537 824 mulige ønsker fra fem plasser **[S]**.
- Et mønster kan dekke høyst 45 prosent av lakken, så grunnfargen alltid vinner. Det sjekkes av en test.
- Låste trucker vises ikke i vanlig spill. De vises som silhuetter i garasjen, med teksten «Slå Frost-Frida».

### 2.9 Figurer og medspiller
- **Hvert barn velger en figur:** rev, ugle, bjørn, gaupe, elg eller sel. Figuren har egne stjerner, poeng, nivå og garasje. Man skriver ikke inn navn: da virker det med kontroller, og ingen barnenavn lagres. Er det bare én figur, hopper spillet rett til kartet.
- **To på sofaen:** «Bli med» på løpskortet tar med én medspiller på delt skjerm, med samme styring som i vanlig spill. En telefon som kontroller virker også. Beste resultat av dere to teller, også mot bossen.
- **Begge får premien.** Har medspilleren en egen figur, får den de samme stjernene, poengene og truckene når løpet er åpent for den. Ellers får den bare poengene for myntene.
- Fjernspillere med egen skjerm kan ikke være med i kampanjeløp. De ser på, slik de gjør i dag når løpet er fullt (`host.js:182-184`) **[K]**.

### 2.10 Skjermene
Én stil som oppsettskjermen: mørke plater og gult for det valgte. Alt er norsk.

| Skjerm | Innhold | Hovedknapp |
|---|---|---|
| Oppsettskjermen | Ny knapp «Kampanje» øverst | – |
| Figurvalg | Seks figurer med stjerner, «Ny figur» | Velg |
| Kart | Åtte steder langs en vei, stjerner, neste mål blinker. Poeng og «Garasje» øverst | Kapitlet |
| Kapittel | Fire kort på rad: banekart, type, stjerner. Bossen er størst | Løpet |
| Løpskort | Kart over banen, hva som gir stjerner, nivå, kjørehjelp, «Bli med» | START |
| Bossintro | Trucken i stort format, navn, én replikk, særtrekket og mottrekket. Kan hoppes over med en gang | KJØR |
| Resultat | Stjerner, poeng telles opp, «Neste», «Prøv igjen», «Kart» | Neste, eller Prøv igjen etter et tap mot bossen |
| Premie | Trucken ruller inn, konfetti og navnet. «Kjør den nå» eller «Videre» | Videre |
| Garasje | Trucken på et podium til venstre, fire faner: truck, farge, mønster, flamme. Pris, hake eller hengelås på hver | Velg eller Kjøp |

**Styring.** Alle skjermene bruker den samme markøren. Piltaster, d-pad og stikke flytter til nærmeste knapp i den retningen. Enter eller ✕ velger, Esc eller ○ går tilbake. Berøring trykker rett på knappen. Et kjøp krever to trykk («Kjøp» → «Kjøp for 300»). Skjermen starter alltid på hovedknappen, så den som bare trykker ✕, kommer seg gjennom hele kampanjen.

**Liten iPhone, liggende.** Minste flate er 667×375 (iPhone SE) **[A]**. Dagens tette oppsett starter først på 700 punkter (`app.css`, `@media (max-height: 500px) and (min-width: 700px)`) **[K]**, så SE faller utenfor. Kampanjeskjermene lages fra 667×375 og opp, uten rulling, med knapper på minst 44 punkter og plass til hakket. Kartet på telefonen viser fire kapitler om gangen. På stående iPad ligger kortene to og to.

## 3. Teknisk design

### 3.1 Det koden sier i dag
1. **På nettadressen er alle klienter.** `web/platform.js:12` gir rollen `client` når siden ikke er på localhost, og Cloudflare kjører løpet. Kampanjen trenger vertsrollen uten nett. `?role=host` holder ikke: da ville `Net` koblet til rommet på serveren og tatt en plass.
2. **På nett tegner verten én rute per truck, også botene** (`host.js:352-357`). Bare appen har `ownViews`. Kampanjen må alltid vise bare spillernes egne ruter.
3. **Nivået er likt for alle botene** (`host.js:179`), og `createAI` runder av til 0–2 (`ai.js:115`). Kjørestilen følger plassen (`ai.js:116`).
4. **Paneler oppå spillet har alt et felles grensesnitt:** `open` og `nav(retning, bekreft, tilbake)` (`lobby.js:5`, `host.js:299-300`). Kampanjeskjermen kan bruke det. `padNav` (`host.js:158-161`) lukker bare panelet, så piler fra en telefon må sendes videre.
5. **Resultatskjermen lagrer rekorden** (`screen.js:100`), og lista rommer bare 50 baner (`records.js:7`). Kampanjen må ha egne tider.
6. **Mønsteret hører til modellen** (`truckpaint.js:71-180`), men alle modellene bruker samme lakkart (`truckparts.js:19`). Et mønster kan derfor tegnes én gang og brukes på alle.
7. **`modelOr` tåler ukjente trucker** (`trucks.js:17`). En gammel app som får truck 12, viser plassens vanlige truck.
8. **Avtrykket for `SIM_VERSION`** dekker banene, `TRUCK_FIELDS` og nøklene i `snapshot()` (`tests/versjon.spec.js:8-19`). Utseende må derfor sendes et annet sted.
9. **Alt i appen er pakket med** (`ios/www`). Hver kampanjeendring krever en ny TestFlight-utgave.

### 3.2 Filer

**Nye:**

| Fil | Innhold |
|---|---|
| `src/sim/campaign.js` | Kapitler, løp, bosser, styrker, grenser, priser. Rene funksjoner: `starsFor`, `pointsFor`, `isOpen`, `strengthFor`, `planRace` |
| `src/sim/boss.js` | `createBoss(boss, truckId)` med `step(game)`: teller ned, varsler og kaller `giveItem` |
| `src/sim/looks.js` | Farger, mønstre og flammer som data, like farger, `assignLooks(wants)`, `cleanLook(v)` for verdier fra nettet |
| `src/progress.js` | Figurer og lagring: lese, skrive, flytte fra eldre versjon, slå sammen, kopi |
| `src/campaign.js` | `createCampaign(ctx, host)`: hvilken skjerm som er åpen, starter løpet, deler ut premier |
| `src/campaignscreen.js` | Skjermene og markøren. Eier bare visningen, som `Menu` |
| `src/campaign.css` | Utseendet. Safe area for appen ligger i `app.css` |
| `src/render/truckskins.js` | De fjorten mønstrene |
| `src/render/truckbosses.js` | Geometrien til de åtte bosstruckene |

`sim/` importerer bare `sim/`, og `src/*.js` kan bruke `render/truckportrait.js` som menyen gjør i dag. Ingen regler i `tests/grenser.spec.js` trenger endring.

**Endrede:**

| Fil | Endring |
|---|---|
| `sim/ai.js` | `createAI(seed, truckId, level, style = null)`: desimalnivå, rad for ekstra rolig, `style` overstyrer `PARAMS` og `CHARACTERS`. Heltall gir samme resultat som før |
| `sim/trucks.js` | Åtte nye bakerst (indeks 10–17), `FREE_TRUCKS = 10` |
| `sim/setup.js` | `assignTrucks` deler bare ut frie trucker av seg selv. `nextTruck` får lista over tillatte |
| `sim/truck.js`, `sim/game.js` | `truck.look` ved siden av `truck.model`, og `setLooks` som `setModels`. Ikke i `TRUCK_FIELDS` eller `snapshot()` |
| `host.js` | `startPlan(plan)` ved siden av `startRace`, egne ruter i kampanjen, boss og kjørehjelp i `simStep`, tilbake til kartet i stedet for menyen, `menuView` gir `null` når kampanjen er åpen |
| `client.js`, `server/worker.js` | Bare utseende over nett (3.6) |
| `screen.js`, `racecenter.js` | Farger fra `truck.look`, bossens navn, ingen vanlig resultatskjerm i kampanjen |
| `stats.js` | Varselet fra bossen blir en «pop» i spillerens rute |
| `render/render.js`, `truckmesh.js`, `truckpaint.js`, `truckgeo.js`, `truckportrait.js` | Farge, mønster og flamme fra `look`. Aktøren bygges på nytt når noe av det endres |
| `menu.js`, `index.html`, `lobby.js`, `testhooks.js` | Knappen, `<div id="campaign">`, panelet i `openPanel`, krokene |
| `web/platform.js`, `app/platform.js` | `openCampaign()`: på nettadressen lastes siden på nytt med `?kampanje`, ellers åpnes skjermen direkte |

### 3.3 Kampanjen som data
```js
{ id: 'fjord', name: 'Fjorden', skin: 'bolger', events: [
  { id: 'fjord-1', type: 'race', seed: 71, laps: 2 },
  { id: 'fjord-2', type: 'coins', seed: 55, laps: 2 },
  { id: 'fjord-3', type: 'race', seed: 183, laps: 2 },
  { id: 'fjord-4', type: 'boss', seed: 263, laps: 2, boss: 'makrell' } ] }

{ id: 'makrell', name: 'Kaptein Makrell', truck: 'makrellen', color: 'bla',
  says: { intro: '…', won: '…', lost: '…' }, tip: 'Kjør ved siden av ham, ikke rett bak.',
  style: {}, moves: { every: 14, first: 10, lead: ['oil'], behind: [] }, warn: 'Nå søler han tran!' }
```
Alt lagres med tekst-id, aldri plassnummer. Da kan rekkefølgen og frøene endres uten at noen mister stjerner.

### 3.4 Lagring
Nøkkelen er `monstertruck.kampanje.v1`:
```json
{ "v": 1, "active": "k3f9", "profiles": [ {
  "id": "k3f9", "figure": "rev", "lvl": 0, "help": 1,
  "earned": 712,
  "events": { "fjord-1": { "stars": 3, "tries": 1, "best": 74.2 }, "fjord-4": { "stars": 3, "tries": 2, "crown": false } },
  "owned": ["farge:rosa"], "seen": ["truck:makrellen"],
  "look": { "truck": "makrellen", "color": "rosa", "skin": "bolger", "flame": null } } ] }
```
- Vunne trucker, åpne løp og kapittelmønstre **regnes ut** fra `events`. Da kan de aldri bli uenige med stjernene.
- Alt går bare oppover (`earned`, stjerner, kjøpte ting, sette premier). To lagringer kan derfor slås sammen med største verdi og union, uten spørsmål til barnet.
- Skriv med en gang et løp er ferdig og etter hvert kjøp. Den forrige utgaven beholdes i `…v1.forrige` og brukes hvis den nye ikke kan leses.
- Er `v` høyere enn spillet kjenner, røres ikke lagringen, og skjermen ber om oppdatering. Hver ny versjon får en flyttefunksjon og en test med en ekte, gammel lagring.
- Virker ikke lagring, kan man spille, men skjermen sier «Fremgangen blir ikke lagret her».
- To faner på nett: les på nytt før skriving, og slå sammen.

**Hvor den ligger, og hva som kan gå tapt**

| Sted | Risiko | Tiltak |
|---|---|---|
| Appen | Slettes med appen. Hver enhet har sin egen | Swift tar en kopi i `UserDefaults` ved hver lagring og legger den i `window.__saved` før siden kjører, slik `__device` gjør (`Bridge.swift:35-39`). JS slår dem sammen |
| Nettet, Safari | WebKit kan slette `localStorage` etter sju dager med bruk av Safari uten besøk på siden ([WebKit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)) | `navigator.storage.persist()`, som ikke er noen garanti. Appen er stedet for fremgang som skal vare. Si det i figurvalget på nett |
| Nettet, flere adresser | localhost, lokalnettet og nettadressen har hver sin lagring | Godtatt |

Jeg har ikke funnet svar på om sjudagersregelen gjelder i en app med WKWebView. Kopien i Swift trengs derfor uansett. `UserDefaults` følger normalt med i sikkerhetskopien av enheten, men dekker ikke at appen slettes **[A]**. iCloud gjør det, og det er spørsmål 3 i del 6.

### 3.5 Simulering, AI og løpet
- `campaign.start(event)` lager en plan: `{ seed, laps, slots, models, looks, ais: [{ level, style }], boss, help }`. `host.startPlan(plan)` gjør det `startRace` gjør i dag (`host.js:171-185`), men leser alt fra planen. Vertens vanlige oppsett røres ikke.
- I `simStep` kjøres `boss.step(game)` rett før `game.step`. Alt bossen gjør, ligger alt i øyeblikksbildet, så en tilskuer ser det samme.
- Kjørehjelpen er en ekstra `createAI` for spillerens truck. Resultatet blandes med spillerens input før `game.step`.
- Varselet er en ny hendelse, `{ type: 'boss', truck, text }`. Lyd og effekter må tåle den ukjente typen. Det sjekkes i etappe 1.
- `Math.random` brukes ikke. Power-ups trekkes fra `game.rand` som før, så banen er fast, men løpet er ikke likt hver gang.

### 3.6 Flerspiller og protokoll
Utseende er valgfrie felt i meldinger som finnes. Eldre apper leser ikke felt de ikke kjenner.

| Melding | Nytt felt |
|---|---|
| `truck` (klient → vert) | `look: { color, skin, flame }` ved siden av `m` |
| `lobby`, `assign` (vert → klient) | `looks`: én per plass. Sendes også til dem som kobler til midt i et løp |
| `padst` (vert → telefon) | `c`, så telefonen har samme farge som ruta. Bygget |

- **`d` (bla til neste) må på serveren holde seg til de ti frie.** Ellers ville en gammel app kunnet bla seg til en truck den ikke kan vise. Nye klienter velger selv neste blant sine egne og sender `m`.
- Serveren sjekker at verdiene er gyldige, ikke at de er vunnet. Å låse opp noe ved å jukse skader ingen.
- **Rekkefølge ved utrulling:** serveren først, så appen.

| Kombinasjon | Det som skjer |
|---|---|
| Gammel app mot ny server | Virker som i dag. Bosstrucker vises som vanlige trucker, og alle har plassens farge |
| Ny app mot gammel server | Virker. Bosstruck og farge blir ikke med |
| Gammel og ny app på samme nett | Virker, med samme begrensning |
| Alle nye | Alle ser hverandres trucker, farger, mønstre og flammer |

**Må banene endres senere**, øker `SIM_VERSION`, og kampanjens frø kan gi andre baner. En egen test låser navn, karakter og lengde for de 32 banene, så ingen oppdager det først når bossen står på feil bane.

### 3.7 Rendering
- `look` gir fargen fra `looks.js`. `PLAYER_COLORS` blir de fem første der. HUD-fargene (`--c0` til `--c4`, `style.css:8`) settes fra spillernes `look`, så klassene `c0`–`c4` virker som før.
- Et mønster erstatter `side` og `top` i `PAINT`. Navn, nummer, seil og nakkekrage beholdes. Spesielt Glefs, Berserk og Trehorn må ses på, fordi de har egne figurer i lakken.
- Flammefargen står i shaderen i dag (`truckmesh.js:113-114`) og blir to uniformer.
- En bosstruck er på størrelse med dagens figurtrucker, rundt 40–65 linjer geometri hver. De må bestå den samme testen for utsikt som de ti andre (`trucks.spec.js:30`). Det gjelder særlig geviret, klørne og vingene.
- Det er fortsatt høyst fem trucker og ett lakkbilde per truck, så belastningen i løpet er som før **[A]**.

## 4. Etapper
Hver etappe kan spilles, testes og legges ut for seg. Kapitler som mangler, står på kartet som «Kommer».

### Etappe 1: Fjorden (middels)
**Innhold:** Knappen «Kampanje», én skjerm med de fire løpene i Fjorden, løpskort, resultat med stjerner og poeng, lagring for én figur. Myntjakt. Kaptein Makrell kjører Berserk foreløpig og søler tran. Tre nivåer og lettere motstand etter tap. Poengene telles, men kan ikke brukes ennå. Virker i appen, på localhost og på nettadressen (`?kampanje`).
**Filer:** `sim/campaign.js`, `sim/boss.js`, `sim/ai.js`, `progress.js`, `campaign.js`, `campaignscreen.js`, `campaign.css`, `host.js`, `screen.js`, `stats.js`, `lobby.js`, `menu.js`, `index.html`, `main.js`, `testhooks.js`, begge `platform.js`.
**Tester:** `kampanje-regler.spec.js` uten nettleser (stjerner, poeng, åpning, hjelp etter tap, frøene). `kampanje.spec.js` (hele kapitlet med tastatur, så med kontroller; ødelagt lagring; én rute; vanlige rekorder er urørt). `ai.spec.js`: heltallsnivåene er uendret. `app-skjerm.spec.js`: 667×375, 844×390 og iPad. `versjon.spec.js` skal bestå uendret.
**Ferdig når:** Et barn kan starte kampanjen, kjøre fire løp, slå bossen og finne stjernene igjen etter at appen er lukket, uten hjelp av en voksen.

### Etappe 2: Vinn bossens truck (middels)
**Innhold:** Makrellen som ny truck, bossintro, premieskjerm og en enkel garasje der man velger truck. Vunne trucker kan brukes i vanlig spill på samme enhet.
**Filer:** `render/truckbosses.js`, `truckgeo.js`, `truckpaint.js`, `sim/trucks.js`, `sim/setup.js`, `host.js`, `client.js`, `server/worker.js`, `campaignscreen.js`.
**Tester:** `trucks.spec.js` og `truckmesh.spec.js` for elleve trucker. Tilfeldig tildeling og boter gir aldri en låst truck. `worker-lobby.spec.js`: `d` holder seg til de ti frie. De ti truckene er valgbare med tom lagring.
**Ferdig når:** Makrellen kan vinnes, kjøres i kampanjen og velges i et vanlig løp på delt skjerm, og en gammel app kan fortsatt være med på nett.

### Etappe 3: Hele familien (middels)
**Innhold:** Figurvalg med seks figurer, kjørehjelp, medspiller på delt skjerm (også med telefon som kontroller), kopi av lagringen i Swift.
**Filer:** `progress.js`, `campaign.js`, `campaignscreen.js`, `host.js`, `app/platform.js`, `app/bridge.js`, `ios/Sources/Bridge.swift`, `docs/ios/flerspiller.md` (bro-tabellen).
**Tester:** To figurer blander ikke fremgang. Sammenslåing av to lagringer. Premie til begge. Kjørehjelpen lar en passiv spiller komme rundt. `app-helpers.js` med kopi og tom `localStorage`. En Swift-test for lagring og henting.
**Ferdig når:** To barn har hver sin fremgang på samme iPad, de kan kjøre et løp sammen, og fremgangen overlever at `localStorage` tømmes.

### Etappe 4: Garasjen (stor)
**Innhold:** Åtte farger, seks mønstre til kjøp, Bølger, fem flammer og kjøp med to trykk. Fargen følger spilleren på hele skjermen. «Min truck» i vanlig spill på samme enhet.
**Filer:** `sim/looks.js`, `render/truckskins.js`, `truckpaint.js`, `truckmesh.js`, `render.js`, `fx.js`, `truckportrait.js`, `screen.js`, `racecenter.js`, `menu.js`, `host.js`, `campaignscreen.js`.
**Tester:** Alle ønsker for fem plasser gir fem ulike farger. Grunnfargen dekker minst 55 prosent av hvert mønster på alle modellene. Uten valg er fargene som før. Et kjøp trekkes én gang. HUD, minikart og resultat har samme farge som trucken.
**Ferdig når:** Et barn kan kjøpe, ta på og bytte uten hjelp, og fem spillere på delt skjerm finner trucken sin med en gang.

### Etappe 5: Kart og kapittel 2–4 (stor)
**Innhold:** Kartet, Høstskogen, Stranda og Ørkenen. Vrakfest, mot klokka og stilshow. Elgar, Krabbe-Klara og Grusomme Gro med trucker og kapittelmønstre.
**Filer:** `sim/campaign.js`, `sim/boss.js`, `truckbosses.js`, `truckskins.js`, `campaignscreen.js`.
**Tester:** Navn, karakter og lengde for alle frøene. Hver oppdragstype gir riktige stjerner. `kampanje-balanse.spec.js` uten nettleser: sjåførmodellene fra del 5 skal slå hver boss på Lett innen fire forsøk.
**Ferdig når:** De fire første kapitlene kan spilles sammenhengende, og styrkene er justert etter at barna har prøvd.

### Etappe 6: Utseende over nett (liten)
**Innhold:** Feltene i 3.6. Kan tas når som helst etter etappe 4.
**Filer:** `client.js`, `host.js`, `server/worker.js`, `app/pad.js`, `sim/looks.js`.
**Tester:** `multiplayer.spec.js`, `worker-lobby.spec.js`, `app-nett.spec.js`, `app-kontroller.spec.js`: alle ser samme utseende, også den som kommer sent. Meldinger uten feltene virker. Ugyldige verdier blir plassens farge.
**Ferdig når:** En iPhone og en iPad ser hverandres trucker likt, og dagens TestFlight-utgave fortsatt kan være med.

### Etappe 7: Kapittel 5–8 og finalen (stor)
**Innhold:** Vinterfjellet, Byen, Vulkanen og Månen med bosser, trucker og mønstre. Kroner. En avslutning der alle bossene står langs målstreken.
**Filer og tester:** Som etappe 5, og én test som kjører hele kampanjen fra tom lagring til slutt i ren simulering.
**Ferdig når:** Hele kampanjen kan fullføres på Lett med kjørehjelp og på Vanskelig uten.

`CLAUDE.md` oppdateres i hver etappe. Etappe 1–4 bør prøves på barna før 5 begynner: er løpene for lange eller premiene for små, er det billig å endre da.

## 5. Risiko og usikkerhet

### Hvordan tallene er funnet
Jeg kjørte `src/sim` i node: over 4000 løp, med en kopi av AI-en der desimalnivå og kjørestil var lagt inn. Sjåførmodellene holder gassen, reagerer sent og bommer på linja. Forsinkelsen er 0,17 s for «Øvet», 0,25 s for «Barn», 0,37 s for «Liten» og 0,5 s for «Nybegynner», som også slipper gassen ofte. De hopper ikke og unngår ikke feller. Skriptene er ikke i repoet. Modellene bør bygges inn i `kampanje-balanse.spec.js`.

Jeg simulerte hele kampanjen tre ganger for hver av seks kombinasjoner av modell og nivå. Alle åtte bossene ble slått hver gang, og ingen løp trengte mer enn de fire forsøkene skriptet tillot før det gikk videre med de stjernene det hadde.

### Må prøves på barn
| Hva | Hvorfor det er usikkert |
|---|---|
| Styrkene og hjelpen etter tap | Modellene kan ligge langt fra ekte barn. Styrken er tall i én fil, så den er lett å flytte |
| Kjørehjelpen | Kan føles som om bilen ikke hører etter. Se etter barn som slutter å styre |
| Reaksjonen på å tape | Løpet stopper når den første er i mål. En som ligger sist, får en brå slutt |
| Om bossens varsel rekker fram | Ett sekund kan være for kort for et barn som ikke leser. Lyd og bilde må bære varselet |
| Om noen finner tilbake til vanlig spill | Kampanjen må ikke komme i veien for det familien gjør i dag |
| Lengden | Kan være for kort for noen. Se spørsmål 5 |

### Må prøves på enhet
- Skjermene på den minste iPhonen med tommelstyring, og kampanjen med to på delt iPad.
- Om lagringen overlever en oppdatering av appen, lite plass og ny enhet fra sikkerhetskopi.
- Tid til å tegne portretter i garasjen. Hvert portrett lager geometri og lakkbilde (`truckportrait.js:33-59`), og 18 trucker på én gang kan hakke. Tegn ett om gangen.

### Andre risikoer
- **Bosstruckene er det meste av arbeidet og det som er vanskeligst å anslå.** De må se bra ut, ikke bare virke. Etappe 2 viser hva én koster. Blir det for mye, kan bossene i kapittel 5–8 slippes én og én.
- **`host.js` har mange tilfeller fra før** (telefoner, plasser, boter). `startPlan` må ikke endre vanlige løp. Kjør `velg-spillere`, `fem-spillere`, `multiplayer` og `app-kontroller` etter hver etappe som rører den.
- **Farger som følger spilleren** bryter en vane. Uten egne valg er alt likt, men den som velger rosa på plass 1, er ikke lenger «den røde».
- **Voksne på Vanskelig** kan finne bossene for lette. «Øvet» vant 75 prosent av duellene mot dagens Vanskelig **[S]**.
- **Endrer noen banegenereringen,** må kampanjens frø velges på nytt.

## 6. Spørsmål til eieren

1. **Skal de ti truckene være frie også i kampanjen?**
   Anbefaling: ja. Et barn som alltid kjører Glefs, skal slippe å vinne den tilbake. De nye bosstruckene er premie nok.
2. **Passer bossene og navnene for familien?**
   Anbefaling: bruk dem som et utkast, og la barna stemme eller finne på replikker før etappe 5. Kaptein Makrell trengs i etappe 1.
3. **Skal fremgangen følge barna mellom iPad og iPhone, og overleve at appen slettes?**
   Anbefaling: ikke i første omgang. Etappe 3 gir kopi på enheten, og lagringen er laget så iCloud kan legges til senere. Det krever en ny rettighet i appen.
4. **Hvor gamle er de yngste, og klarer de å fullføre et løp på Lett i dag?**
   Anbefaling: start nye figurer på Lett uten kjørehjelp, og tilby hjelpen etter første tap. Er noen under fem år, bør etappe 3 komme før etappe 2.
5. **Er halvannen til to og en halv time langt nok?**
   Anbefaling: ja, for det barna møter første gang. Avgjør etter etappe 5 om det trengs en runde til med hardere motstand, i stedet for å bygge flere kapitler nå.
