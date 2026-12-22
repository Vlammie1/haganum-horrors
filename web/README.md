# Webversie (three.js)

Het hele spel in de browser: docenten, monster, sleutels, hulpmiddelen, verhaal, geluid en menu's.
VR is een eigen versie voor de bril (Godot, `Exporteren.bat`); de website start VR alleen met `?vr`
of `?vrsim`, om te ontwikkelen.
Godot blijft de bron. Godot bouwt de school en schrijft hem weg (`public/world/world.pack`),
en de spellogica is een regel-voor-regel vertaling van de GDScript-klassen. Hoe dat in elkaar
zit en waar wat staat: [ARCHITECTUUR.md](ARCHITECTUUR.md).

Het doel: snel laden en soepel draaien op desktop en chromebook, met de effecten erin.
Druk in het spel op **F1** voor de cijfers.

## Licht vooraf uitgerekend (nieuwste versie)

Het gebouw en de lampen staan vast, dus hun licht hoeft niet elk beeld opnieuw. `tools/bake_light.mjs`
volgt één keer honderden miljoenen lichtstralen en legt vast hoeveel licht er op elke plek valt: van de
lampen en de maan, met zachte schaduw, en wat muren, vloeren en meubels terugkaatsen. Dat is mooier
dan wat een laptop per beeld kan uitrekenen, en het kost bijna niets: een pixel leest één keer uit een
plaat in plaats van vier tot tien lampen, een maanschaduw en SSAO uit te rekenen. Op elke kwaliteit
hetzelfde licht.

Gemeten zonder videokaart (SwiftShader, 683 x 384, na de stroomstoring met de zaklamp aan; alleen de
verhouding telt, op een echte GPU nog niet gemeten), vier plekken:

| | vorige versie | nu |
|---|---|---|
| hoogste stand (ultra), tijd per beeld | 735 tot 1134 ms | 262 tot 489 ms |
| laagste stand (chromebook), tijd per beeld | 189 tot 332 ms, zonder textures | 130 tot 194 ms, met textures |
| driehoeken per beeld, ultra | 0,7 tot 3,1 miljoen | 0,07 tot 0,3 miljoen |
| extra download | | 4,8 MB (licht), samen 9 MB |

- **De regelaar** (`PostChain.updateScale`): de gekozen kwaliteit is een bovengrens. Haalt de computer
  geen 55 beelden per seconde, dan gaan resolutie (tot 50%) en fijn werk vanzelf stap voor stap omlaag,
  zonder iets opnieuw te compileren, en later weer omhoog.
- **Lagere resolutie valt minder op**: randen worden gladgestreken (FXAA) en het beeld verscherpt.
- **Een derde van de driehoeken** zie je nooit, vanaf geen enkele plek; die worden niet meer getekend.
- De webversie start in de **realistische stijl** (`web_style` in `data/settings.json`); "Eng" (grove
  pixels) staat nog in het menu en op F4. Godot start zoals altijd in "Eng".

## Gemeten (de versie daarvoor)

Intel Iris Xe (laptop-GPU), Chrome, 1280x720, standaardstand (enge stijl, kwaliteit "midden"),
productiebuild, de vorige versie en deze om en om gemeten (`tools/laden.mjs`, `tools/ab.mjs`,
`tools/gputime.mjs`; de laptop wordt warm, dus nooit los na elkaar meten):

| | vorige versie | nu | |
|---|---|---|---|
| laden tot speelbaar (eerste bezoek) | 8,9 s | 4,5 s | 2,0x sneller |
| GPU-werk per beeld, standaardstand | 6,8 ms | 3,2 ms | 2,1x minder |
| GPU-werk per beeld, stand "laag" (chromebook) | 3,4 ms | 1,9 ms | 1,8x minder |
| hele beeld zonder fps-limiet, deze laptop | 10,4 ms | 5,8 ms | 1,8x sneller |

Op deze laptop is nu de CPU (JavaScript en de GL-aanroepen van three.js) de grens, niet meer de GPU.
Op een chromebook is de GPU de grens. Daar telt de tweede en derde regel.

Wat het scheelde:

- **Mist op de 3D-resolutie**: de eindpass rekende de volumetrische mist uit voor elke schermpixel
  (en met de VHS-kleurrand drie keer), terwijl het 3D-beeld in de enge stijl maar 200 lijnen hoog
  is. Nu een eigen pass op de 3D-resolutie: de nabewerking ging van 4,2 naar 0,7 ms.
- **Schaduw overslaan waar hij niets doet**: three.js las de schaduw van de zaklamp ook uit als die
  uit stond of de pixel buiten de bundel viel. D3D11 (ANGLE) rekent bij `?:` met `texture2D` altijd
  beide kanten uit; nu een echte `if` met `textureLod` (`src/render/shadows.ts`). PCF leest op
  "laag" en "midden" 4 keer in plaats van 17 keer per licht per pixel.
- **Shaders één keer compileren**: `compileAsync` compileerde voor het scherm (met tonemapping) en
  het spel tekent in een rendertarget (zonder), dus alles werd daarna nog eens één voor één
  gecompileerd. Opwarmen ging van 6 tot 8 s naar 2 s (`src/render/warm.ts`).
- **Geen haperingen meer later**: het opwarmen tekent ook wat buiten beeld of nog verborgen is, en
  de dieptevoorpass van de andere stijl. ANGLE maakt de echte shader pas bij de eerste keer tekenen.
- **Teksten in één ronde**: doorzichtige dubbelzijdige teksten werden in twee rondes getekend en
  daarvoor elke keer opnieuw opgebouwd (268 keer per beeld).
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
  GitHub Pages). De build bewaart `dist/.vercel` (de koppeling met het project) en laat de
  VR-bestanden en `world.bin` weg.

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
| VR | alleen via pc (OpenXR) | niet op de website (VR is de Godot-versie voor de bril); `?vr` voor WebXR bij het ontwikkelen |

Kwaliteit: `laag`, `midden`, `hoog`, `ultra`. Het spel kiest zelf op grond van de GPU
(chromebook en Quest: laag of midden) en houdt in de realistische stijl de framerate vast
door de 3D-resolutie per frame bij te stellen. Zelf kiezen kan tijdens het spel: **Esc** (pauzemenu:
Stijl en Kwaliteit), **F4** (stijl) en **F7** (kwaliteit), of in Instellingen op het titelscherm.
De shaders van de nieuwe kwaliteit worden meteen klaargezet (een tot drie seconden, het beeld staat
dan even stil); de keuze blijft bewaard. In de URL: `?q=hoog`, `?style=realistisch`.

## Besturing

WASD, muis, Shift rennen, Ctrl/C bukken, Spatie springen, E deur (de zolderdeur trap je in),
F zaklamp, G examenbril, F4 eng of realistisch, F7 kwaliteit, Esc pauze, F1 cijfers, F3 vliegen.
Bij de start zegt het opdrachtscherm wat je moet doen: vind de vier sleutels (één op elke
verdieping: tweede, eerste, begane grond, kelder bij de aula) en ontsnap daarmee door de poort.
Bovenin staan die vier sleutels, leeg tot je hem hebt en dan goud. Na de stroomstoring loopt de
klok rechtsboven: na 25 minuten (`gate_closes_after` in `data/settings.json`) gaat de poort dicht
en komt het monster je halen. De wekker (2) lokt het monster: gaat hij af, dan komt het erop af,
waar het ook is.

## Wat (nog) niet is overgezet

- het gebouw opnieuw inlezen tijdens het spelen kan alleen in Godot. Een wijziging aan de school
  gaat via opnieuw exporteren en inpakken (zie ARCHITECTUUR.md).

## Indeling

Zie [ARCHITECTUUR.md](ARCHITECTUUR.md), hoofdstuk 3.
