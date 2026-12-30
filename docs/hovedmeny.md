# Hovedmenyen

Oppsettskjermen hadde alt på én flate: spillmodus, spillere, truck, miljø, bane, runder, boter, nivå, grafikk, lyd og hjelp. På en iPhone ble det rundt 50 knapper. Nå velger man spillmodus først, og hver skjerm spør om én ting.

## Kartet

```
Hovedmeny  (#home)
├─ Raskt løp      → løpet (#menu, side «hub»): truck, bane, regler, START
│                     ├─ Velg bane  (side «track»): miljø og baneforslag
│                     └─ Regler     (side «rules»): runder, motstandere, vanskelighet
├─ Kampanje       → #campaign, som før
├─ Spill sammen   → app: #near. Nett: løpet, med adressen de andre åpner
│                     ├─ Her i rommet: Vær vert → kode → løpet │ Bli med → spill, kode, egen skjerm eller kontroller
│                     └─ På nett:      Lag et rom → kode → rommet │ Bli med med kode
├─ Innstillinger  → #sound: musikk, effekter og (appen) grafikk
└─ Slik spiller du → #help
```

## Regler for alle skjermene

1. Én hovedhandling per skjerm. Den er gul, og alt annet er mørke plater. Gult brukes ellers bare til det som er valgt.
2. «Tilbake» står alltid øverst til venstre og går ett steg opp. Hovedhandlingen står nederst til høyre, der høyre tommel er.
3. Et valg vises som det som er valgt. Alternativene kommer først når man trykker på det.
4. Fra hovedmenyen til et løp er det to trykk: «Raskt løp» og START. Valgene fra sist er husket.
5. Alt som kan trykkes på er minst 44 × 44, og ingen skjerm ruller på en liggende iPhone (667 × 375 og større, med 47 px marg på siden og 21 px nede).
6. Tekstene er korte og på norsk. Et barn på seks år skal kunne gjette hva en knapp gjør ut fra bildet.

## Styring

| | Kontroller | Tastatur | Telefon som kontroller |
|---|---|---|---|
| Flytt markøren | d-pad, stikke | piltaster | piler |
| Trykk på det markøren står på | ✕, ☰ | Enter, mellomrom | OK |
| Tilbake | ○ | Esc | Tilbake |
| Bytt egen truck | □, L1, R1 | Q, E | som før |
| Gå ut av løpet eller bli med | L2 | P | – |

I løpet (hub) står markøren på START, så Enter to ganger fra hovedmenyen starter et løp. På en underside bytter opp og ned rad, sidelengs endrer valget med en gang, og Enter eller tilbake går til hub med markøren på START. `C` åpner kampanjen, `H` hjelpen, `L` innstillingene. Kontrollerne fra UDP-broen (Joy-Con) har ikke ○, så der er bremseknappen «tilbake», og L2 tar ingen ut. `R2` åpnet kampanjen og `L2` «Spill sammen»; begge er borte, for nå er de i hovedmenyen.

## Lagene

`#home` ligger over `#menu` og under `#campaign`, `#near`, `#help` og `#sound`. Den er enten på eller av (`home.on`) og vises når ingenting dekker den (`home.open`). Åpner man kampanjen fra hovedmenyen, blir `home.on` stående, så når kampanjen lukkes er man tilbake der man kom fra. `openPanel` i `lobby.js` gir panelet som har inndataene nå.

Bare verten har hovedmenyen. En klient er i en lobby og ser løpet rett fram. Med `?manual` (testene) er hovedmenyen av, og `?hjem` slår den på.

## Apple TV

Apple TV har de samme skjermene, tilpasset fjernkontroll og sofaavstand. Forskjellene står i `docs/tv.md` under «Menyene».

## Trucken i bildet

På hovedmenyen og i løpet med én spiller er trucken den ekte 3D-trucken på startstreken. `renderer.setShowroom({ x, y, w, h })` (andeler av skjermen) sier hvor trucken skal stå, og `null` gir det vanlige kameraet. `screen.js` måler ruta fra elementet med `data-hero` på skjermen som vises.
