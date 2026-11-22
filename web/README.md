# Webversie (three.js), om te vergelijken met het Godot-spel

Een tweede versie van het spel die rechtstreeks in de browser draait, naast het Godot-project. Dit is de versie voor op een website: je verkent het gebouw (geen docenten of monster).
Het Godot-spel is niet aangeraakt: deze map leest dezelfde `data/building.json`,
`data/materials.json` en `data/settings.json` en bouwt daar hetzelfde gebouw uit.

Het doel is één vraag beantwoorden: laadt dit veel sneller en draait het soepel op desktop,
chromebook en VR, met de effecten erin? Druk in het spel op **F1** voor de cijfers.

## Gemeten

Op een Intel Iris Xe (laptop-GPU) in Chrome, realistische stijl, stand "laag", 1280x720, met de
CPU 4x vertraagd om een goedkope chromebook na te bootsen (de GPU van een chromebook is zwakker;
de resolutie past zich daarom zelf aan): 13,1 ms per beeld voor deze ronde, 9,1 ms erna. Zonder
vertraging 3 ms. Spelbaar na 3 tot 6 s (voor deze ronde 12 s). Druk op **F1** voor de cijfers,
`?res=0.8` zet de 3D-resolutie vast en `?prepass=0` zet de dieptevoorpass uit (om te vergelijken).

Wat het scheelde:

- **Dubbelzijdig glas** werd door three.js in twee rondes getekend, en dan zoekt three.js het
  shaderprogramma van het glas voor elke ruit elk beeld opnieuw op: een derde van de CPU-tijd.
  Nu één ronde (`forceSinglePass`).
- **Dieptevoorpass** (realistische stijl): eerst alleen de diepte van muren en vloeren, dan de
  dure materiaalshader alleen op wat echt zichtbaar is.
- **Stand "laag"** (chromebook, telefoon, tablet, Intel UHD, software-rendering, Quest, of een pc
  met 4 kernen of minder): geen reliëf, geen fototextures (de patronen blijven), geen bloom,
  4 lampen met gloed in de mist, 5 stappen voor de bundel van de zaklamp, start op 50% resolutie
  en past zich aan tot 35%.
- **Mist**: de stappen door de mist worden overgeslagen zolang zaklamp en maan uit staan.
- **Canvas zonder MSAA**: het beeld wordt toch via een eindpass getekend.
- **Dynamische resolutie** reageert sneller en grover als het beeld echt traag is.

## Starten

- Windows: dubbelklik `Webversie.bat` in de hoofdmap (nodig: Node.js en Python 3).
- Met de hand: `cd web`, `npm install`, `npm run dev` (ontwikkelen, herlaadt vanzelf) of
  `npm run build` en dan de map `dist/` op een webserver.
- Online zetten: `npm run build`, dan `cd dist` en `npx vercel deploy --prod` (of Netlify,
  GitHub Pages). VR op de Quest werkt alleen via https, dus via zo'n site of `npm run dev`
  met een https-tunnel.

`npm run build` draait eerst `tools/make_textures.py`: dat maakt van de 2K-textures
(63 MB) kleine WebP-versies van 512 px (1,7 MB) en kopieert de geluiden naar `public/`.

## Wat er anders is dan in de Godot-webexport

| | Godot-web | deze versie |
|---|---|---|
| download voor het spelen | ~15 MB | 0,2 MB (176 KB JavaScript met het hele gebouw erin); textures (1,7 MB) en geluid daarna |
| gebouw | elke start opgebouwd in GDScript | elke start opgebouwd in JavaScript (0,3 s, zelfs op een software-GPU), 23.000 blokken samengevoegd tot 106 meshes |
| materialen | één shader, maar één materiaal per verdieping, ruis 12x per pixel uitgerekend | één materiaal voor het hele gebouw (tabel in een textuur), ruis uit één textuur |
| textures | op het web uit | 512 px, laden na het eerste beeld |
| mist | uit | in de shader van elk materiaal: lampgloed exact (formule), zaklamp en maan met schaduw in de mist (lichtbundels) |
| lampen | ver weg uit, geen schaduw | vaste pool van 4-10 echte lichten die naar de belangrijkste lampen springen; elke lamp schijnt alleen in zijn eigen ruimte |
| schaduw | uit | zaklamp altijd, maan door de ramen vanaf "midden", 1-2 lampen vanaf "hoog" |
| nabewerking | eenvoudig | enge stijl (pixelraster, dithering, VHS), bloom, AgX, korrel, vignet |
| VR | alleen via pc (OpenXR) | WebXR: in de browser van de Quest zelf, of pc-VR in Chrome/Edge |

Kwaliteit: `laag`, `midden`, `hoog`, `ultra`. Het spel kiest zelf op grond van de GPU
(chromebook en Quest: laag of midden) en houdt in de realistische stijl de framerate vast
door de 3D-resolutie per frame bij te stellen. `?q=hoog` in de URL of **F7** kiest zelf;
De website start in de realistische stijl; `?stijl=eng` geeft het pixelraster; `?stats` toont de cijfers meteen.

## Besturing

WASD, muis, Shift rennen, Ctrl/C bukken, Spatie springen, E deur (de zolderdeur trap je in),
F zaklamp, B stroomstoring, G examenbril, F4 eng of realistisch, F1 cijfers, F3 vliegen,
F7 kwaliteit. Na ongeveer 25 s valt de stroom uit, zoals in het spel.

VR: linker stick lopen (indrukken is rennen), rechter stick draaien in stappen, rechter
trigger is E (wijs naar een deur), linker trigger zaklamp, X bukken, Y examenbril, A springen.

## Wat (nog) niet is overgezet

Dit is een vergelijkingsversie, geen volledige port:

- geen docenten, monster, sleutels, hulpmiddelen, verhaal en menu's (zoals "Gebouw verkennen":
  alle deuren gaan open, alleen de zolderdeur moet je intrappen);
- van de inrichting alleen lokalen (tafeltjes, stoelen, bord, bureau, kast) en de
  examentafels; mediatheek, aula, gymzaal, kantine, hal-details, posters en nummerbordjes nog niet;
- buiten alleen een donkere grond: gevels, daken, straat en poort nog niet;
- geen SSAO en geen lichtweerkaatsing (GI). Die zouden vooraf gebakken moeten worden.

## Indeling

- `src/build/` bouwer (vertaling van `scripts/building/*.gd`): ruimtes, muren, ramen, lampen, trappen, inrichting
- `src/render/` materialen (één shader, patronen uit `shaders/surface.gdshader`), mist, lampen, nabewerking, kwaliteit
- `src/game/` speler (botsing met three-mesh-bvh), deuren, geluid, VR
- `src/main.ts` opstarten, tijdmeting, spellus
