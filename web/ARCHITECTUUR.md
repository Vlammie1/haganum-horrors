# Webversie: opbouw

De webversie is een één-op-één kopie van het Godot-spel in de browser (three.js, TypeScript).
Godot blijft de bron: de school wordt niet in JavaScript nagebouwd, maar door Godot zelf opgebouwd
en weggeschreven, en de spellogica is een regel-voor-regel vertaling van de GDScript-klassen.

## 1. De wereld: Godot bakt, de browser speelt af

- `scripts/tools/web_export.gd` (start: `Godot --path . --rendering-driver opengl3 -- --webexport --verkennen`)
  bouwt de school met precies dezelfde code als het spel en schrijft `web/public/world/world.bin`
  (alle geometrie, materialen, botsvormen, lampen, teksten, objecten met spellogica, navigatienet,
  en de scriptvariabelen van bouwer, inrichting en regie onder `extra`).
- `web/tools/pack_world.mjs` pakt dat in met meshopt tot `world.pack` (~4 MB voor de hele school).
- `src/engine/pack.ts` laadt en pakt uit; `src/engine/world.ts` maakt er three.js van:
  - vaste geometrie in een paar `BatchedMesh`es (multi-draw), één shader voor alles
    (`src/render/materials.ts`: het patroon van `shaders/surface.gdshader` per materiaal in een
    tabeltextuur; gewone Godot-materialen zijn patroon 20, lampgloed patroon 21);
  - objecten met spellogica (`ObjInstance`): een boompje van `Object3D`'s met dezelfde opbouw als in
    Godot (`nodes[i]`, `recs[i]` met klasse, naam, scriptvariabelen). Verwijzingen in
    scriptvariabelen zijn `{node: i}` binnen het object. Bewegende delen staan in een eigen
    BatchedMesh: **roep `inst.touch()` aan na elke verandering** van positie, draaiing of
    zichtbaarheid van knopen, anders ziet niemand het.
- `src/engine/physics.ts`: botsing en kijkstralen. Vaste wereld in een BVH met per driehoek de
  Godot-botslaag; beweeglijke dozen (`DynBox`) hangen aan een `Object3D` (deurbladen, kastdeuren).
  Lagen zijn bitmaskers zoals in Godot (laag 1 = 1, laag 2 = 2, laag 3 = 4, laag 4 = 8).
  `raycast`, `pushCapsule`, `overlapSphere`. `DynBox.owner` wijst naar het object dat erbij hoort
  (na het maken van de vertaling: de vertaling zelf, zodat de kijkstraal van de speler
  `get_prompt`/`interact` vindt).
- `src/engine/labels.ts`: Label3D (vaste teksten op atlasbladen, `DynamicLabel` voor teksten die veranderen).
- `src/render/lights.ts`: de 314 lampen (FlickerLight) en een pool van echte lichtbronnen.
- `src/render/lightmap.ts`: het licht dat vooraf is uitgerekend door `tools/bake_light.mjs`
  (straalberekening op de processor, geen videokaart nodig):
  - elk plat vlak heeft een kaartje in een plaat van 2048 pixels breed; elk hoekpunt weet zijn plek
    daarin (`aLm`). Twee toestanden: A alle lampen aan, B na de stroomstoring, plus hoe vrij een plek
    ligt (donkere hoeken). `updateBaked` mengt A en B en zet de lampen die nu anders branden dan in
    de kaart (flikkeren, aanspringen, uitvallen) er als losse lichten bij;
  - de zaklamp blijft echt licht, met schaduw en met het licht dat de verlichte plek terugkaatst
    (`updateTorch`);
  - `licht.pack` bevat ook per mesh de driehoeken die je ooit kunt zien; de rest (een derde) tekent
    de webversie nooit. Een derde persoon of een vliegende camera (F3) kan dus gaten zien;
  - het bestand kent een vingerafdruk van de wereld. Klopt die niet (nieuwe export), dan staat er een
    waarschuwing in de console en rekent het spel de lampen per beeld uit, zoals vroeger
    (`materials.ts`, `volumetric.ts`; ook met `?lamp=1`, en altijd in VR).

Een wijziging aan het gebouw in Godot: `npm run wereld` (exporteren, inpakken, zichtbaarheid, licht).
Extra gegevens nodig uit Godot? Voeg ze toe in `web_export.gd` (klein en los van de rest) en exporteer opnieuw.

## 2. Spellogica: één op één vertaald

- Elke GDScript-klasse `X` in `scripts/` wordt een TypeScript-klasse `X` met **dezelfde namen voor
  velden, functies en constanten (snake_case)** en dezelfde getallen. Zo is de code naast elkaar te
  lezen en kunnen de onderdelen elkaar aanroepen zonder afspraken vooraf (`player.keys`,
  `director.spread_keys()`, `hud.set_fade(0)`).
- `src/engine/core.ts` vervangt de scèneboom: `G.player`, `G.director`, `G.hud`, `G.look`,
  `G.main`, `G.world`, `G.physics`, `G.lamps`, `G.settings` (data/settings.json),
  `G.building` (data/building.json), `G.extra` (bouwer/inrichting/regie uit de export),
  `G.args` (URL-parameters, zoals de commandoregel van Godot: `?verkennen`, `?nointro`).
  - `_process`/`_physics_process`: `G.add({ process(dt) {...}, physics_process(dt) {...} })`.
  - `await get_tree().create_timer(t).timeout` wordt `await G.timer(t)`.
  - `get_tree().paused`: `G.paused`; `always: true` voor wat door moet lopen.
  - Signalen: `Signal` (connect/disconnect/emit). `Events` is `scripts/events.gd`.
  - `G.ref(r)` maakt van een verwijzing uit `G.extra` (`{obj, node}` of `{lamp}`) het object
    (de vertaling als die in `inst.root.userData.port` staat) of de lamp.
  - Godot-hulpjes: `randf_range`, `clampf`, `move_toward`, `lerp_angle`, `pick_random`, `gpos`, ...
- Coördinaten zijn gelijk aan Godot (rechtshandig, y omhoog, -z vooruit): geen omrekening nodig.
  Een Godot-`Transform3D` uit de export (`xf`: basis x, y, z, oorsprong) wordt met `xfToMatrix`
  een `Matrix4`.
- Geluid: `src/engine/audio.ts` (`AudioStreamPlayer`, `AudioStreamPlayer3D` met de afval van
  Godot, bussen Master en World met galm) en `src/game/sfx.ts` (`Sfx.get_stream`, `Sfx.play_at`).
  Bestanden: `loadStream("res://assets/sounds/x.ogg")` (alles staat plat in `public/snd`).
- Teksten in beeld, menu's en de HUD zijn HTML/CSS boven het canvas (`src/ui/`), met hetzelfde
  uiterlijk als de Godot-schermen (fonts in `public/fonts`).

## 3. Indeling

| map | wat |
|---|---|
| `src/engine/` | laden, wereld, fysica, geluid, teksten, kern (G), zichtbaarheid, navigatie |
| `src/render/` | materialen, lampen, mist, nabewerking, kwaliteit; `warm.ts` (shaders klaarzetten bij het laden), `apply_quality.ts` (kwaliteit wisselen tijdens het spel), `shadows.ts` (goedkopere schaduw in de shaders van three.js) |
| `src/game/` | `main_game.ts` (main.gd), `player.ts`, `director.ts`, `look.ts`, `sfx.ts` |
| `src/game/world/` | deur, kast, sleutel, hulpmiddelen, telefoon, wekker, poort, stoelen, labjas, schaakbord, benoembord |
| `src/game/enemies/` | docenten, monster, modellen, stemmen |
| `src/ui/` | HUD (met de klok van de poort), titelscherm, pauzemenu (stijl en kwaliteit), radar, `loader.ts` (laadscherm in `index.html`) |
| `src/xr/` | VR, alleen met `?vr` of `?vrsim` (VR is een eigen Godot-versie voor de bril; de website laadt dit niet) |

## 4. Testen

- `node tools/speltest.mjs` speelt het spel na zonder beeld (dev-server aan): liggen alle sleutels en
  hulpmiddelen waar je erbij kunt, gaan de uitgangen pas open met vier sleutels, volgt je hartslag de
  afstand tot het monster, komt het op de wekker af, zwerft het rond, en is het na een jacht binnen
  25 seconden weg bij elke kast. Draai dit na elke wijziging aan de regie of het monster.
- `npm run dev` (vite). Screenshots en metingen met de echte GPU: `node tools/shot.mjs <naam> "<query>"`
  en `node tools/bench.mjs "<query>"` (gebruiken de headless shell van Playwright; een gewone
  chrome.exe wordt op deze pc door een blokkeerprogramma afgesloten).
- Snelheid eerlijk vergelijken: `node tools/ab.mjs "<query>"` meet de vorige versie (een git
  worktree met `npx vite --port 5198`) en de huidige om en om, tegen het warm worden van de laptop.
  `tools/fps.mjs` (echte spellus zonder fps-limiet, met JavaScript-tijd), `tools/perf.mjs` (vaste
  resolutie, vaste plekken) en `tools/profile.mjs` (zwaarste functies). Onderdelen apart:
  `?qset=bump:0,pool:4` (zie `src/render/quality.ts`) en `?uit=vast,objecten,glas,teksten,schaduw`.
- Vergelijken met Godot: `tools/godot/Godot_v4.7.2-stable_win64_console.exe --path . --rendering-driver opengl3 -- --shot=shots/x.png --pos=x,y,z --look=yaw,pitch` (zie de opties bovenaan `scripts/main.gd`).
