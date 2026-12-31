# Tekst til App Store (norsk bokmål)

`node ios/appstore/tell.mjs` teller tegnene og sier fra om noe er for langt.
Ordet «gratis» står bare i beskrivelsen. Regel 2.3.7 vil ikke ha prisinformasjon i navn, undertittel eller skjermbilder.
Teksten sier heller aldri at appen er «for barn». De ordene er forbeholdt barnekategorien (2.3.8 og 5.1.4).

## Navn (maks 30)

```
Monstertruck: Full gass
```

Andre forslag: «Monstertruck» · «Monstertruck: Null nåde»

## Undertittel (maks 30)

```
Krasj, hopp og slå åtte bosser
```

Andre forslag: «Racing med sofa og null nåde» · «Åtte verdener. Null bremser.»

## Kampanjetekst (maks 170)

```
Åtte verdener, åtte bosser og en truck som er en hai. Kjør alene eller med familien på samme skjerm. Null reklame, null kjøp. Bare full gass.
```

## Søkeord (maks 100)

```
bilspill,racing,bil,flerspiller,delt skjerm,familie,boss,drift,triks,kontroller,lastebil,løp,garasje
```

## Beskrivelse (maks 4000)

```
Store hjul. Små hemninger.

Monstertruck er racing der det er lov å krasje, lurt å hoppe og helt greit å stjele hjulene til svigerfar.

NULL REKLAME. NULL KJØP.
Hele spillet er gratis, og det er ikke noe lureri. Ingen reklame, ingen kjøp i appen og ingen konto. Alt i garasjen tjener du opp ved å kjøre.

SLÅ BOSSEN, TA BILEN
Kampanjen går fra Fjorden til Månen: åtte verdener og 32 løp. Kjør om kapp, jakt på mynter, knus vrak og vis triks. Til slutt i hver verden venter en boss. Slår du Drage-Dag, får du dragen hans. Kaptein Makrell har også en fin bil.
Kjør alene, eller ta med en medspiller på samme skjerm.

SAMME SOFA, NULL NÅDE
• Delt skjerm for opptil fire med hver sin håndkontroller
• Bruk telefoner som kontrollere, og bli opptil fem. Vri på telefonen for å styre
• Eller kjør på hver deres skjerm, hjemme på samme nett eller over internett med en romkode
• For få venner? Fyll på med boter. De blir ikke sure

SKITNE TRIKS
Raketter, oljeflekker, miner, veisperrer og skjold. Og hjulstyven, som tar hjulene til alle foran deg.

KJØR SOM EN HELT
• Sladd lenge i svingen og få turbo
• Ta salto i lufta og land på hjulene
• Treff gassen riktig i starten og få rakettstart
• På månen er tyngdekraften lavere. Du skjønner hvor dette går

18 TRUCKER
Ti er klare med en gang, og én av dem er en hai. De åtte andre vinner du fra bossene. Gi dem ny farge, nytt mønster og flammer i garasjen.

ALLE KAN VÆRE MED
Velg mellom lett, middels og vanskelig. I kampanjen kan du slå på kjørehjelp, litt eller mye, så ferske sjåfører også kommer rundt svingene.

UTEN NETT
Kampanjen, løp mot boter og delt skjerm virker uten internett. Fint i bilen. Så lenge noen andre kjører.
```

## Apple TV: kampanjetekst (maks 170)

Navn og undertittel er felles med iPhone og iPad.

```
Åtte verdener, åtte bosser og en truck som er en hai. Kjør med fjernkontrollen, håndkontroller eller telefonen. Null reklame, null kjøp. Bare full gass.
```

## Apple TV: søkeord (maks 100)

```
bilspill,racing,bil,flerspiller,delt skjerm,familie,boss,drift,triks,kontroller,lastebil,løp,sofa
```

## Apple TV: beskrivelse (maks 4000)

```
Store hjul. Stor skjerm. Små hemninger.

Monstertruck er racing der det er lov å krasje, lurt å hoppe og helt greit å stjele hjulene til svigerfar.

NULL REKLAME. NULL KJØP.
Hele spillet er gratis, og det er ikke noe lureri. Ingen reklame, ingen kjøp i appen og ingen konto. Alt i garasjen tjener du opp ved å kjøre.

KJØR MED DET DU HAR
• Fjernkontrollen: gassen går av seg selv. Du svinger, hopper og bremser
• Håndkontrollere: opptil fire på samme skjerm
• iPhone: telefonen blir en kontroller. Skriv koden som står på TV-en, og vri på telefonen for å styre. Krever appen på telefonen

SAMME SOFA, NULL NÅDE
Delt skjerm for opptil fem. For få venner? Fyll på med boter. De blir ikke sure.

SLÅ BOSSEN, TA BILEN
Kampanjen går fra Fjorden til Månen: åtte verdener og 32 løp. Kjør om kapp, jakt på mynter, knus vrak og vis triks. Til slutt i hver verden venter en boss. Slår du Drage-Dag, får du dragen hans. Kaptein Makrell har også en fin bil.
Kjør alene, eller ta med en medspiller på samme skjerm.

SKITNE TRIKS
Raketter, oljeflekker, miner, veisperrer og skjold. Og hjulstyven, som tar hjulene til alle foran deg.

KJØR SOM EN HELT
• Sladd lenge i svingen og få turbo
• Ta salto i lufta og land på hjulene
• Treff gassen riktig i starten og få rakettstart
• På månen er tyngdekraften lavere. Du skjønner hvor dette går

18 TRUCKER
Ti er klare med en gang, og én av dem er en hai. De åtte andre vinner du fra bossene. Gi dem ny farge, nytt mønster og flammer i garasjen.

ALLE KAN VÆRE MED
Velg mellom lett, middels og vanskelig. I kampanjen kan du slå på kjørehjelp, litt eller mye, så ferske sjåfører også kommer rundt svingene.
```

## Titler til skjermbildene

Tittelen i bildet står først. Bytt den i `motiver.mjs`, og kjør `node ios/appstore/lag.mjs --plakat`.
Bildene til Apple TV tas i TV-appen i simulatoren og ligger i `tv/`. Se øverst i `tv.mjs`.

| Nr. | I bildet | Andre forslag |
|---|---|---|
| 1 | Her er det lov å krasje | Bremser er for busser · Full gass. Full kaos. · Bulker er bare pynt |
| 2 | Slå dragen. Ta bilen hans. | Bossen har en drage. Snart har du den. · Åtte bosser. Alle er sure. |
| 3 | Samme sofa. Null nåde. | Familiekos. Med raketter. · Sist i mål tar oppvasken · Venner før start |
| 4 | Null reklame. Null kjøp. | Ingen reklame. Bare bråk. · Vi selger ingenting. Kjør! |
| 5 | Fra fjorden til månen | Åtte verdener. Null fartsgrenser. · Først fjorden. Så verdensrommet. |
| 6 | 18 trucker. Én er en hai. | Velg truck. Eller hai. · Lakk den. Bulk den. |
| 7 | Hvem tok hjulene mine? | Lån bort hjulene? Aldri. · Skitne triks er lov |
| 8 | Mobilen er rattet | Vri på mobilen. Sving med trucken. · Mangler du kontroller? Bruk mobilen. |
| 9 | Salto på månen? Selvsagt. | Lite tyngdekraft. Mye tull. · Ett lite gasspådrag for deg |
| 10 | Sladd nå. Angre aldri. | Sladd langt. Få turbo. · Rett fram er kjedelig |
| Alternativ | Helt gratis. Ikke noe lureri. | Gratis. Helt på ekte. · Koster ingenting. Bråker masse. |
