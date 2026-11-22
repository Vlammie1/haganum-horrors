# VR: Haganum's Horrors op de Meta Quest 3

Het spel draait op een Windows-pc en de Quest 3 is het scherm (pc-VR). Zo blijft alle
grafische kwaliteit van de realistische stijl (globale belichting, volumetrische mist,
schaduwen van lampen) behouden; de Quest zelf kan dat niet rekenen.

Het spel zelf verandert niet: zelfde gebouw, docenten, monster, verhaal, sleutels, tijd,
snelheden en regels. Alleen kijken, bewegen, de besturing en waar teksten staan zijn
aangepast aan VR.

## Snel: spelen

1. Maak de VR-versie: dubbelklik `Exporteren.bat`. Dat maakt nu ook
   `export\windows-vr\HaganumsHorrorsVR.exe` met een `LEESMIJ.txt` erbij.
2. Verbind de Quest 3 met de pc (zie hieronder).
3. Start `HaganumsHorrorsVR.exe`, of tijdens het bouwen `Start-VR.bat` (gebruikt de Godot in
   `tools\godot\`, zonder exporteren).

Voor vrienden: zip de map `export\windows-vr` en stuur die. In `LEESMIJ.txt` staat alles
voor de speler (ook in `tools/windows/LEESMIJ_VR.txt`).

## De bril met de pc verbinden

Het spel gebruikt **OpenXR**, de standaard voor VR op de pc. Daardoor werkt het met elke
manier om de Quest aan de pc te hangen. Er is altijd één "actieve OpenXR-runtime"; die moet
horen bij de verbinding die je gebruikt.

| manier | kosten | wat je nodig hebt | actieve OpenXR-runtime |
|---|---|---|---|
| **Quest Link** (kabel) | gratis | Meta Horizon Link-app, USB-C-kabel (USB 3) | Meta Horizon Link |
| **Air Link** (wifi) | gratis | Meta Horizon Link-app, 5 GHz- of wifi 6-router, pc met kabel aan de router | Meta Horizon Link |
| **Steam Link** (wifi, nieuwere versies ook kabel) | gratis | Steam + SteamVR op de pc, app Steam Link op de Quest | SteamVR |
| **Virtual Desktop** (wifi) | betaald | Virtual Desktop op de Quest, Streamer op de pc | VDXR (in Virtual Desktop) |

**Meta Horizon Link** (de pc-app die eerder Oculus en Meta Quest Link heette):
installeer de app van meta.com, voeg de Quest 3 toe en zet hem onder
*Instellingen > Algemeen > OpenXR-runtime* als actief (je moet beheerder zijn). Kabel: USB-C in
pc en bril, in de bril Link inschakelen. Draadloos: in de bril *Instellingen > Systeem > Link*,
Air Link, je pc kiezen.

**Steam Link**: installeer Steam en SteamVR, de app Steam Link op de Quest, start hem en
koppel met de code. SteamVR wordt dan meestal vanzelf de OpenXR-runtime; zo niet:
*SteamVR > Instellingen > OpenXR > SteamVR instellen als OpenXR-runtime*.

**Virtual Desktop**: in de Streamer-app op de pc de OpenXR-runtime "VDXR" kiezen.

Krijg je "Geen VR-bril gevonden" in het spel, dan staat de verbinding niet aan of is de
verkeerde runtime actief.

## Via Steam?

Twee verschillende dingen:

- **Het spel in je eigen Steam-bibliotheek zetten** kan meteen en is handig met Steam Link:
  *Steam > Games > Een niet-Steam-game aan je bibliotheek toevoegen > Bladeren >
  HaganumsHorrorsVR.exe*. Dan start je het in de bril vanuit je bibliotheek. Elke vriend doet
  dit zelf met de zip.
- **Het spel in de Steam-winkel zetten** kan ook (Steamworks: een ontwikkelaarsaccount,
  belastinggegevens, 100 dollar per spel, een winkelpagina en een controle door Valve). Dat
  raad ik nu af: dit is een intern prototype ("niet openbaar delen" in de README), en het
  speelt zich af in een bestaande school met de naam erop. Voor openbaar uitbrengen zou je
  eerst de school om toestemming moeten vragen of naam en gebouw veranderen.

## Waarom geen versie die alleen op de Quest draait?

Kan wel (Godot exporteert naar Android met de Meta OpenXR-plugin, installeren via de Meta
Quest Developer Hub of SideQuest), maar de Quest 3 heeft een telefoonchip. Het gebouw heeft
253 lampen, globale belichting, volumetrische mist en tot 6 lampen met schaduw; dat moet dan
grotendeels uit (de "Mobile"-renderer). Het spel zou er veel minder realistisch uitzien dan
via de pc. Als losse "lichte" versie is het later te maken.

## Hoe het werkt (voor ontwikkelaars)

Alles staat in `scripts/vr/`:

| bestand | wat |
|---|---|
| `vr.gd` | aanzetten (`--vr`, `--vrsim`, export-feature `vr`), instellingen, kwaliteit, knopnamen, teksten met knoppen |
| `vr_rig.gd` | hoofd (XRCamera3D), handen, lichaam volgt hoofd, echt rondlopen met botsing, ooghoogte, sticks en knoppen naar de bestaande acties, menu's met laserstraal, trillen |
| `vr_late.gd` | draait na de speler: zaklamp in de hand, HUD, overlay |
| `vr_panel.gd` | 2D (HUD, menu, radar) op een scherm in de wereld, met wijzen en klikken |
| `vr_hand.gd` | handmodellen met vingers die trekker en grip volgen (`assets/vr/hands`, CC0/MIT) |
| `shaders/vr_overlay.gdshader` | zwart, oogleden, vignet, uitputting, flitsen, comfortrand, hoofd-in-muur als bol om je ogen |
| `shaders/vr_panel*.gdshader` | de schermen |

Het spel merkt er bijna niets van. De speler (`Player`) houdt zijn botsvorm, snelheden,
stamina, geluid en zichtbaarheid. De rig drukt dezelfde acties in als het toetsenbord
(`move_forward`, `interact`, `flashlight`, ...). `player.camera` wordt het hoofd, zodat docenten,
het monster en het schrikmoment gewoon werken. Wat in het spel veranderde:

- `main.gd`: VR starten, de rig maken, menu's via `_add_ui`, `shadow_lights` als variabele, F4 uit in VR, `--vrtest`.
- `player.gd`: geen muiskijken in VR (`vr`), wekker uit de hand (`aim_node`).
- `hud.gd`: `interact_key`, `tool_keys` en `text_filter` (toetsen in teksten worden knoppen).
- `look.gd`: geen nabewerkingslaag in VR, daarna `VR.apply_look` (de examenbril via de verzadiging van de omgeving).
- `title.gd`: geen glijdende camera in VR, eigen instellingenpagina.
- `ui_kit.gd`, `pause.gd`: besturing en hints met controllerknoppen.

VR staat aan via `project.godot`: `xr/openxr/enabled.vr=true` en `xr/shaders/enabled.vr=true`
(alleen voor de export met custom feature `vr`), of met `--xr-mode on` op de commandoregel.
Zo start de gewone .exe nooit SteamVR. De knoppen staan in `openxr_action_map.tres` (standaard
van Godot, plus Windows Mixed Reality-controllers).

De stijl kies je in VR apart (Instellingen > Stijl, sleutel `vr_style`, standaard
Realistisch). De enge stijl is in VR iets anders dan op het scherm: de pixelige textures,
dichte mist, smalle felle zaklamp, korrel en het zware vignet blijven, maar de wiebelende
hoekpunten en het grove pixelraster van het scherm gaan eruit. Die rekenen per scherm, dus
in een bril per oog anders, en dat maakt misselijk. Altijd uit in VR:
TAA (veegt bij elke hoofdbeweging), SSR (verschilt per oog) en automatische belichting. De
kwaliteit (Laag, Middel, Hoog, Ultra) zet resolutie, MSAA, globale belichting, mist, SSAO,
SSIL, het aantal lampen met schaduw en vaste foveatie (VRS).

### Testen

- `bash tools/check.sh` draait nu ook `--vrsim --vrtest`: lichaam volgt hoofd, lopen, echt
  opzij stappen, tegen een muur lopen, stapdraai, bukken (knop en echt), kast, wekker uit de
  hand, teksten met knoppen, pauzemenu met de laserstraal.
- `--vrsim` (zonder bril, muis is je hoofd) met `--shot=...` maakt screenshots van de VR-weergave.
- `--vrdebug` drukt elke 3 s de stand van hoofd, handen en overlay af.
- Getest met de open-source OpenXR-runtime Monado (gesimuleerde bril en controllers) en
  software-Vulkan: het spel start in stereo, zonder fouten, met hoofd- en handtracking. Niet
  getest op een echte Quest 3: gevoel, prestaties en de knoppen in de hand moeten nog door
  een mens bekeken worden.
