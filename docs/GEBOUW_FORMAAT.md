# Formaat van `data/building.json`

Het hele gebouw komt uit dit ene bestand. Pas je het aan, druk dan in het spel op **F2**: het gebouw wordt opnieuw opgebouwd en je blijft staan waar je stond.

## Assen en eenheden

- Alles in **meters**.
- `x` loopt naar het oosten, `z` naar het zuiden, `y` omhoog. Per verdieping begint `y` op de vloer.
- `rect` = `[x, z, breedte, diepte]`, de buitenmaat van een ruimte (hart van de muur ligt een halve muurdikte naar binnen).
- `at` = `[x, z]` of `[x, z, hoogte]`.
- Twee ruimtes die tegen elkaar liggen, delen een grenslijn. Beide bouwen hun eigen halve muur, samen is dat één dikke muur.

## Bovenaan

| veld | betekenis |
|---|---|
| `defaults.wall_thickness` | halve muurdikte per ruimte (standaard 0,25) |
| `defaults.door_width`, `door_height` | standaardmaat van deuren |
| `defaults.classroom` | standaard lokaalindeling (rijen, tafels per rij, plekken per tafel), voor mijlpaal 2 |
| `materials` | naam → procedureel materiaal (zie onder) |
| `levels` | verdiepingen |
| `stairs` | trappen tussen verdiepingen (mijlpaal 2) |
| `spawn` | `{ "level", "at": [x, z], "yaw" }`; yaw −90 kijkt naar het oosten |

## Verdieping (`levels[]`)

```json
{ "id": "zolder", "index": 3, "name": "Examenzolder", "elevation": 13.0, "height": 3.8,
  "rooms": [], "doors": [], "windows": [], "lights": [] }
```

`elevation` is de vloerhoogte boven de begane grond, `height` de standaard plafondhoogte.

## Ruimte (`rooms[]`)

```json
{ "id": "gang_zolder", "type": "corridor", "rect": [22, 0, 3.2, 20],
  "wall": "gang_muur", "floor": "gang_vloer",
  "ceiling": { "type": "flat", "material": "plafond" },
  "open_sides": [], "height": 3.8, "props": [] }
```

- `type`: vrij label (`corridor`, `classroom`, `hall`, `exam_attic`, `storage`, ...). Wordt later gebruikt voor standaardinrichting.
- `open_sides`: muren die wegblijven (`north`, `south`, `west`, `east`), voor ruimtes die in elkaar overlopen zoals een hal met zuilengang.
- `ceiling.type`:
  - `flat`: vlak plafond op `height`.
  - `pitched`: zadeldak met `ridge_axis` (`x` of `z`), `knee_height`, `ridge_height`, `beams`, `beam_spacing`, `tie_height` (0..1, hoogte van de hanenbalk tussen voet en nok) en `skylights`:
    `{ "sides": ["north","south"], "every": 2, "size": [breedte, lengte], "at": 0.4 }`.
  - `none`: geen plafond (bijvoorbeeld een trapgat).
- `floor_slab: false` laat de vloer weg.
- `props`: inrichting. Nu: `exam_desks` met `area` `[x, z, breedte, diepte]`, `spacing` `[x, z]`, `jitter`, `fallen` (kans op een omgevallen tafel), `seed`.
- `furnish: false` laat de automatische inrichting weg.

### Lokalen, mediatheek en aula

Ruimtes met deze `type` worden vanzelf ingericht (`scripts/building/furnish.gd`):

- `classroom`: bord op de muur `board` (`north`, `south`, `west`, `east`; ontbreekt hij, dan de korte muur zonder deur en ramen). Whiteboard met digibord, beamer en klok; bij klassieke talen en geschiedenis een krijtbord. Bureau van de docent rechtsvoor (gezien met je rug naar het bord), een meter van het bord. Vier rijen eenpersoonstafeltjes met stoel, per rij 2, gangpad, 4, gangpad, 2. Een kast waar je in kunt kruipen tegen een vrije muur. Ga uit van ongeveer 7,5 x 7 m; kleiner kan, dan passen er minder rijen.
- `subject` bij een lokaal bepaalt de aankleding: `nederlands`, `frans`, `engels`, `duits` (posters in die taal, vlag, boekenkast), `klassieke_talen` (oude kaart, borstbeelden, Latijn en Grieks), `natuurkunde` (demonstratietafel, statief met slinger, Van de Graaff), `scheikunde` (labtafels met spoelbakken en gaskranen, zuurkast, rek met bakken en flessen, nooddouche, labjassen die je met E aantrekt), `aardrijkskunde` (wereldkaart, globe), `geschiedenis` (tijdlijn, oude kaart), `economie` (grafieken), `filosofie` (citaten).
- `number` zet een nummerbordje naast de deur, aan de gangkant.
- `library` (mediatheek): boekenkasten langs de muren en in rijen, balie naast de eerste deur, computerplekken, leestafels.
- `aula`: kluisjeswand met oud metselwerk erboven, witte kolommen, lichtbrug met spots, lichtkoepels, ronde en rechte tafels met gekleurde stoelen.

Boven elke deur aan de kant van een gang, hal of trappenhuis hangt een groen nooduitgangbordje. Het brandt op een noodaccu en blijft dus zwak aan tijdens de stroomstoring. `emergency_lights: false` op een verdieping zet ze uit.

## Deur (`doors[]`)

```json
{ "id": "zolderdeur", "label": "Zolderdeur", "at": [22, 5.5], "axis": "z",
  "locked": true, "kickable": true, "kicks": 3,
  "key": "", "locked_message": "Op slot." }
```

- `axis`: de richting waarin de muur loopt (`x` of `z`). De deur snijdt een gat in elke muur die op die lijn ligt.
- `kickable`: intrappen met E (kost stamina, maakt lawaai voor docenten).
- `key`: sleutel-id; de deur gaat open als de speler een sleutel met die id heeft opgepakt.
- `exit: true`: uitgang naar buiten; openen is ontsnappen.
- `opening: true`: alleen een gat in de muur (boog, doorgang), geen deurblad.
- `height`: hoogte van de deur of opening (standaard `defaults.door_height`).
- `double: true`: dubbele deur, twee bladen van elk de halve breedte.
- `hinge`: `start` (standaard, scharnier aan de lage kant: links bij `axis: x`, boven bij `axis: z`) of `end`.
- `swing`: `1` (standaard, draait open naar -z of -x: boven of links op de kaart) of `-1`.

- `style`: uiterlijk: `lokaal` of `glas_2x2` (crème, 2 x 2 glas, panelen), `voordeur` (groen), `admin` (groene dubbele deur met bovenlicht), `glas` (glazen deur in een stalen kader), `zwart` (dichte zwarte deur). Zonder `style`: groen bij `material: deur_groen` of een uitgang, admin naast een ruimte met naam "Administratie", anders lokaal.
- `arch`: `none` of `round`. Een deur of doorgang in een muur van de hal krijgt vanzelf een halfrond bovenlicht (of een rondboog als dat niet past).

## Raam (`windows[]`)

```json
{ "at": [25.2, 2.2], "axis": "z", "count": 7, "step": 2.6,
  "width": 1.4, "sill": 1.25, "top": 3.4, "frame": "kozijn", "glass": "nachtglas" }
```

`count` en `step` maken een rij ramen. Ramen in de hal en in een groot trappenhuis krijgen vanzelf een rondboog (trappenhuis: glas-in-lood); `arch` (`none`, `round` of een pijlhoogte) gaat voor. Glas werpt geen schaduw, dus het maanlicht valt erdoor naar binnen.

## Lamp (`lights[]`)

```json
{ "at": [23.6, 9.5, 2.85], "fixture": "dome", "state": "on", "group": "blackout",
  "energy": 1.0, "range": 8, "hang": 0.9, "rot": 0, "shadow": true, "color": "#ffd194" }
```

- `fixture`: `bulb` (peertje aan snoer), `dome` (hangende koepellamp zoals in de gangen), `tube` (tl-balk), `globe`.
- `state`: `on`, `flicker`, `dead`.
- `group: "blackout"`: valt uit bij de stroomstoring aan het begin.

## Materiaal (`materials`)

Alles is procedureel (shader `shaders/surface.gdshader`), dus er zijn geen textures en geen UV's nodig.

| veld | betekenis |
|---|---|
| `pattern` | `plaster`, `paint`, `stone`, `brick`, `planks`, `wainscot` (tegellambrisering met motief), `checker`, `cross` (cementtegels met kruismotief), `hall`, `marble` (zwart-wit stroken), `hal_tegel` (grijs-wit marmer), `gang_tegel` (crème met oker), `lood` (glas-in-lood), `muurschildering` |
| `motif_kind` | motief van `wainscot`: `rond`, `ster` (gangen), `delfts` (hal, trappenhuis) |
| `base`, `accent`, `grout` | hoofdkleur, tegelkleur, voegkleur |
| `motif`, `motif_strength` | kleur en sterkte van het tegelmotief |
| `rail` | kleur van de lijst boven de lambrisering |
| `tile_size`, `wainscot_height` | tegelmaat en hoogte van de lambrisering |
| `roughness`, `grime`, `emission` | glans, vuil, eigen gloed |
| `cast_shadow: false` | voor glas |

## Markeringen (`markers[]` per verdieping)

Uit de plattegrond-editor. Het spel gebruikt ze nog niet; ze zijn de opdracht voor latere mijlpalen.

```json
{ "id": "beeld_tweede", "type": "beeld", "at": [x, z], "label": "Godin met helm" }
{ "id": "notitie_tweede", "type": "notitie", "at": [x, z], "text": "Hier staat het muurschilderij" }
```

`type`:
- `beeld`: gipsen beeld (3D-scan van een antiek afgietsel) op een groene houten sokkel. `model` kiest het beeld: `discuswerper`, `augustus`, `venus_van_milo`, `sofokles`, `demeter_zittend`, `sileen_met_kind`, `penelope_zittend`, `athena_giustiniani`; zonder `model` gaan ze in die volgorde van noord naar zuid.
- `sleutel`: met `key` (de sleutel-id van een deur) en `label`.
- `verstopplek`: kast, met `yaw` in graden (de deur wijst die kant op).
- `docent`: startplek, met `who` (id uit `data/characters.json`). Docenten zonder markering patrouilleren op hun `home_level`.
- `notitie`: alleen voor de editor.

## Trappen (`stairs[]`)

Getekend in de editor, gebouwd vanaf mijlpaal 2.

```json
{ "id": "grote_trap", "type": "switchback", "level": "begane_grond", "to": "eerste", "rect": [x, z, b, d], "label": "" }
{ "id": "wenteltrap", "type": "spiral", "level": "tweede", "to": "zolder", "rect": [x, z, b, d] }
```

`level` is de onderste verdieping, `to` de bovenste. `start` is de kant waar je onderaan opstapt (`north`, `south`, `west`, `east`); bij een wenteltrap is `end` de kant waar je bovenaan uitstapt. De vloer erboven krijgt vanzelf een gat.

- `switchback`: twee steekbomen langs de lange muren met een open trapgat ertussen en een bordes over de volle breedte aan de overkant. `flight_width` is de breedte van een steekboom (standaard hooguit 2,4 m; de rest is trapgat). Dichte treden met een neus, een schuine onderplaat, stenen balustrades met trappalen langs het trapgat en een houten leuning op beugels langs de muur. Staat er aan de buitenkant geen muur, dan komt daar ook een balustrade. Op de verdieping erboven staat een balustrade rond het trapgat waar de vloer doorloopt (niet tegen een muur). Trappen in dezelfde rechthoek op elkaar vormen één trappenhuis; de bovenste begint op een opstapbordes.
- Bordestrap: `pillars` (standaard aan) zet stenen pijlers bij het bordes, `vault` (standaard aan) een kruisgewelf boven het bovenste trappenhuis, `mural` (standaard alleen bij `grote_trap`) een muurschilderij op de bordesmuur.
- `spiral`: treden rond een achthoekige kolom binnen een ronde muur, met een doorgang bij `start`. Houten leuning langs de muur en een touwleuning rond de kolom. Bovenaan een ronde balustrade, open aan de uitstapkant `end`, en een dwarse balustrade voorbij de bovenste tree.

Let op: de deur naar een trappenhuis op een hogere verdieping moet uitkomen op het bovenbordes. Dat is het stuk tussen de opstapkant en het begin van de dalende steekboom, aan de kant `v = breedte` (rechts als je bij `start` naar binnen kijkt). Beneden kom je binnen waar je wilt.

## Buiten

Ruimtes met `type: "outdoor"` hebben geen plafond (tuin, plein). Met `"garden": true` is zo'n ruimte de meisjestuin; hoe die eruitziet, staat in `outside.garden` (hieronder).

Een trappenhuis met `"round": true` (en `open_sides` op alle vier de kanten) is rond: dat is het torentje met de wenteltrap. `scripts/building/tower_builder.gd` zet om de wenteltrap een ronde muur, binnen gepleisterd en buiten van baksteen, met doorgangen naar de deuren. Waar een andere ruimte tegen het trappenhuis ligt, blijft de muur binnen de rechthoek; aan de vrije kanten bolt de toren naar buiten. Boven het dak loopt de toren door tot `top`, met een kroon van torentjes, een lantaarn, een koepel en een spits.

`scripts/building/outside_builder.gd` maakt de rest vanzelf uit de ruimtes:

- Gevels: elke buitenmuur krijgt aan de buitenkant donkerrode baksteen, met natuurstenen verdiepingsbanden, een hardstenen plint, doorlopende banden op vensterbank- en kozijnhoogte, lekdorpels en lateien bij de ramen, smeedijzeren gevelankers, zinken regenpijpen (alleen waar op geen verdieping een raam zit) en een kroonlijst.
- Daken: de bovenste ruimtes krijgen een steil leien dakvlak met dakkapellen, de zolder een zadeldak met trapgevels en schoorstenen. Steekt een ruimte uit boven een plek zonder ruimte eronder, dan komt er metselwerk onder.
- Rondom: plein en stoep van klinkers, asfalt met stoepranden en tramrails, een stoep met bomen aan de overkant en daarachter een rij huizen (een deel van de ramen brandt). Lantaarns langs het plein.

```json
"outside": {
  "street_side": "all", "margin": 22, "lamp_spacing": 18,
  "walls": [[x0, z0, x1, z1]],                       // tuinmuren met penanten (open waar de poort staat)
  "wall_doors": [[x, z, "x"]],                        // groene deur met rondboog in een tuinmuur (decor)
  "gate": { "at": [x, z], "axis": "x", "width": 4.5, "depth": 7 },   // poortgebouw met gewelf, hekken en zandstenen portaal aan de straat
  "bike_shed": [x, z, lengte, diepte],               // fietsenstalling met fietsen
  "bike_sheds": [{ "id", "at": [x, z], "length", "depth", "axis", "bikes", "abandoned" }],
  "cars": [[x, z, yaw]],                             // geparkeerde auto's
  "tower": { "stair": "school_wenteltrap_west", "radius": 2.8, "top": 20.5 },
  "garden": { "room": "ruimte_begane_grond", "extra": [[x, z, b, d]], "sunken": 0.3,
              "walls": [[x0, z0, x1, z1]], "gaps": [[x0, z0, x1, z1]], "blocks_at": [x, z] },
  "houses": [{ "from": [x, z], "to": [x, z], "depth": 5.5, "seed": 24 }],   // woonhuizen in de rooilijn
  "fence": { "offset": 3.5, "front": z },             // hek om het terrein; "front" is de lijn aan de straatkant
  "tram": { "side": "north", "pole_spacing": 24 },    // bovenleiding boven de tramrails
  "railings": ["kelder_buiten_n"]                     // zwart hekje rond een keldertrap (open aan de bovenkant)
}
```

- `garden`: grindveld over de tuinruimte plus `extra`, `sunken` meter lager dan het plein, met zeventien zitblokken in blauw, groen, crème en roze in de opstelling van foto 36 rond `blocks_at` (sommige gestapeld; je kunt erop staan), een bankje, tuinmuren met een haag ervoor, doorgangen met een tree, en bij elke deur die op de tuin uitkomt een bordesje met leuningen. Waar later een lokaal tegen een tuinmuur wordt getekend, vervalt dat stuk muur.
- `fence`: bakstenen pijlers, een lage voet en smeedijzeren spijlen op `offset` van het gebouw, aan de straatkant op `front`, vast aan het poortgebouw en de huizen. Je komt alleen door de poort op straat.

`python tools/school_patch.py` zet het oude blok, de lokalen met vak en bordmuur, de 1e en 2e verdieping, de aula en het oostelijke trappenhuis. `python tools/ronde10_buiten_patch.py` zet de velden van ronde 10 (torentje, tuin, huizen, hek, tram, hekjes); opnieuw draaien is veilig.

## Materialen

De echte materialen staan in `data/materials.json` (met CC0-textures uit `assets/textures`). Die gaan voor wat in `building.json` onder `materials` staat.

## Editor (`editor`)

De plattegrond-editor (`Plattegrond.bat`, `tools/plattegrond/`) kent alles uit dit document:

- Deuren: soort (deur, dubbel, opening), breedte, hoogte, scharnier, draairichting, uitgang, op slot, intrappen, sleutel uit de lijst van bestaande sleutels of een nieuwe (legt de sleutel naast de deur), melding. "Deur ernaast" zet een tweede deur direct naast de gekozen deur op dezelfde muur.
- Deuren en ramen houden bij het slepen en bij een nieuwe breedte 10 cm muur vrij tussen elkaar. Liggen ze toch over elkaar, dan kleurt de editor ze rood en staat er een waarschuwing in het paneel.
- Ruimtes: soort, vak, bordmuur, plafondhoogte (leeg is die van de verdieping), inrichting vanzelf of leeg, tuin, plafond, muren, vloer, open kanten.
- Trappen: soort, van en naar, opstap, uitstap, breedte van een steek, maten. Lampen: hoogte, bereik, sterkte, kleur, schaduw. Verstopplekken: waar de kastdeur naartoe wijst. Verdieping: noodverlichting aan of uit, verdieping kopiëren.
- Shift+klik of Shift+slepen op een leeg stuk kiest meer onderdelen tegelijk; slepen, pijltjes (Shift is 1 m), Ctrl+D en Delete werken dan op allemaal.
- G zet uitlijnen op het raster aan of uit, M toont de maten van alle ruimtes, Ctrl+F zoekt een lokaal op nummer of naam over alle verdiepingen (Enter springt naar het volgende).
- Een gekozen ruimte toont haar maten; een gekozen deur of raam toont de afstand tot de hoeken van zijn muur.

`editor.underlays.<verdieping-id>` = `{ "file", "x", "z", "width", "opacity" }`: de foto die in de editor onder een verdieping ligt. De bestanden staan in `docs/plattegrond/`. Het spel negeert dit blok.
