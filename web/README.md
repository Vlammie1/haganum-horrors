# Webversie (three.js)

Het hele spel in de browser: docenten, monster, sleutels, hulpmiddelen, verhaal, menu's en VR.
Godot blijft de bron. Godot bouwt de school en schrijft hem weg (`public/world/world.pack`),
en de spellogica is een regel-voor-regel vertaling van de GDScript-klassen. Hoe dat in elkaar
zit en waar wat staat: [ARCHITECTUUR.md](ARCHITECTUUR.md).

Het doel: snel laden en soepel draaien op desktop, chromebook en VR, met de effecten erin.
Druk in het spel op **F1** voor de cijfers.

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
| download voor het spelen | ~15 MB | 4,3 MB school (`world.pack`, meshopt) en 0,3 MB JavaScript (gzip); textures (1,7 MB) en geluid daarna |
| gebouw | elke start opgebouwd in GDScript | één keer door Godot gebakken, in de browser alleen uitgepakt (0,3 s); vaste geometrie in een paar BatchedMeshes |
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

- geen SSAO en geen lichtweerkaatsing (GI). Die zouden vooraf gebakken moeten worden;
- het gebouw opnieuw inlezen tijdens het spelen kan alleen in Godot. Een wijziging aan de school
  gaat via opnieuw exporteren en inpakken (zie ARCHITECTUUR.md).

## Indeling

Zie [ARCHITECTUUR.md](ARCHITECTUUR.md), hoofdstuk 3.
