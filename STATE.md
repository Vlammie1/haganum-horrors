# STATE: Nablijven (intern prototype)

Dit bestand is de overdracht tussen sessies. Werk het bij aan het eind van elke stap.

## Stand (ronde 13): De Nablijver is een kind dat zich openvouwt

- **Lichaam** (Godot en web hetzelfde bestand): `tools/maak_nablijver.py` (draaien met Blender 5.2, zie de kop) maakt `assets/models/nablijver/nablijver.glb`, een kopie in `web/public/models` en `data/nablijver.json`. Elk bot heeft een korte en een lange plek; de huid rekt mee, kleren hangen aan een enkel bot en blijven kindermaat. Vormen worden bewaard in de tijdelijke map, dus alleen kleuren of gewichten wijzigen gaat snel.
- **Houdingen**: `scripts/enemies/monster_body.gd` en `web/src/game/enemies/monster_body.ts` zijn regel voor regel gelijk; pas ze samen aan. `unfold` 0 is het kind, 1 is lang; `counting`, `reach` (hand om de kastdeur) en `screaming` zijn losse standen.
- **Verstoppertje** (`Teacher.hide_as_child`, `_fold_tick`): op een patrouillepunt en uit het zicht, om de 70 tot 130 s; de eerste keer meteen. Merkt je bij 0,8 s licht binnen 13 m, binnen 2,6 m, of door geluid. Openvouwen duurt `UNFOLD_TIME` 2,7 s.
- **Staren** (`_stare_tick`): stil aan het eind van een gang op 15 tot 34 m; kijk je weg, dan verplaatst het zich ver weg.
- **Nabootsen** (`MonsterVoice`): echo van je stappen (`Events.player_step`), lokgeluiden en stiltes (`hush`; de angst in `Director._update_fear` zakt dan mee). Alleen tijdens rondzwerven en niet als je in een kast zit.
- **Kast**: `HideSpot.creep_open` duwt de deur in 2,4 s open; stap je er op tijd uit, dan ben je niet gepakt.
- **Stem**: `tools/make_nablijver_stem.py`, daarna `tools/maak_ogg.py` en de ogg-bestanden naar `web/public/snd` kopieren.
- **Bekijken**: `res://scenes/monster_studio.tscn` maakt foto's van alle houdingen in `shots/studio`. In het gebouw: `--monster=4.2 --unfold=0 --flash --blackout --pos=34,4.75,22 --look=-90,-3`.
- **Test**: `--monstertest` en `node web/tools/speltest.mjs kind`.

## Stand (ronde 12): licht vooraf uitgerekend, monster gaat weg bij de kast

- **Webversie, licht**: `web/tools/bake_light.mjs` rekent lampen, maan en weerkaatsing vooraf uit (`web/src/render/lightmap.ts`). Mooier, en minder werk per beeld (hoogste stand 2,3 tot 3,5 keer, laagste 1,4 tot 1,9 keer, gemeten zonder videokaart). Na een nieuwe export van de wereld opnieuw draaien (`npm run wereld` doet het vanzelf). Zelfde programma maakt nu ook `pvs.bin`; de oude miste plafonds van gangen.
- **Webversie, stijl**: start in "Realistisch" (`web_style` in `data/settings.json`); Godot blijft "eng".
- **Snelheid**: de kwaliteit is een bovengrens, `PostChain.updateScale` regelt vanzelf bij. Niet gemeten op een echte chromebook.
- **Monster bij de kast** (Godot en web gelijk): na het zoeken loopt het minstens 20 m weg (`Teacher._leave_here`, `LEAVE_TIME`, `LEAVE_DIST`); langskomen (`Director._closet_visits`) kan pas als het 45 s verder dan 12 m weg was, en dan om de 80 tot 140 s. Gemeten over 25 kasten: weg na ongeveer 9 s, was 9 s tot nooit.
- **Fouten die dat veroorzaakten**: het gebeuk van het monster op een deur telde als geluid uit de kast ernaast; het bleef luisteren bij elke deur waar het langsliep (nu kijkt `path_crosses` of het pad er echt door gaat); het kon een kamer niet meer uit als de deur dichtviel (`Director.door_out`); en het zat soms de hele ronde opgesloten in een hoek van de begane grond (`classify_doors` telt doorloopkamers en de mediatheek nu mee).
- **Uitgangen**: het monster deed deuren op slot open als het erlangs liep; dat kan niet meer (`Door.teacher_pass`). Het grijpt ook niet meer door een muur heen (`_can_grab`).
- **Sleutels en hulpmiddelen**: alleen nog waar je er lopend bij kunt (`Director._within_reach`); een op de acht lag op een onbereikbare tafel.
- **Hoe dichtbij is het**: de hartslag zakt nu in 9 tot 12 s als het monster weg is (was ruim 20 s), en in de webversie kloppen de randen van het beeld mee, ook zonder geluid.
- **Alleen web**: het monster klimt over tafels als je daarachter staat (`Teacher._climb_tick`). Nog niet in Godot.
- **Test**: `node web/tools/speltest.mjs` (web), `tools/check.sh` (Godot).

## Stand (ronde 11): spanning, deuren, monster, aulatrap

- **Hartslag en adem** (`scripts/game/body_sounds.gd`, geluiden uit `tools/make_spanning.py`): elke slag en ademteug is een losse opname, de regie stuurt tempo en volume met `Director.fear` (vanaf `FEAR_FAR` 45 m, door een vloer telt afstand x1,5; jagen = bijna vol) en inspanning (stamina). Het monster zelf is pas vanaf ongeveer 35 m te horen (`MonsterVoice`, stappen in `Teacher._ready`), dus je hart waarschuwt eerst.
- **Muziek**: rust opnieuw (`make_music.py rust`): geen melodie, laag bed, -27 dB RMS en in het spel -21 dB. Spanning mengt mee als de angst boven 0,4 komt.
- **Monster en deuren**: `Director.classify_doors` zet `Door.monster_route` (beide kanten gang, hal, trappenhuis, kluisjes, bankjesruimte, aula, kantine of buiten). Andere dichte deuren opent het monster niet zelf: patrouillepunten achter zo'n deur vallen af (`path_door`), en loopt het er toch tegenaan, dan luistert het 2,5 tot 4,5 s (`_listen_door`). Geluid achter de deur (vanaf 2,5) of jagen/kast: `Door.monster_force` (twee klappen, dan open).
- **Gluren**: vlak voor de kast en kijkend ernaar ziet het monster je oog (5,5 m, met licht 11 m); licht in een dichte kast schijnt tot 3 m door de spleten. De zichtstraal negeert dan de kast zelf (`HideSpot.body_rid`). Zaklamp op het monster: het merkt het ook van achteren (`_lit_by_flashlight`).
- **Langs je kast**: na 6 s verstoppen stuurt de regie het monster soms (om de 45 tot 90 s) naar een plek vlak bij de kast (`Teacher.visit`); het snuift en loopt door.
- **Lampen**: `FlickerLight.flare` (dode lamp sputtert even aan) en `outage` (even uit), gekozen door `Director._light_events`, vaker bij meer angst, liefst een lamp die je kunt zien. Na de stroomstoring is al het licht kil (`FlickerLight.COLD`): warm goudgeel licht door een muur leek op een sleutel.
- **Sleutels en hulpmiddelen** geven geen licht meer (een OmniLight scheen door muren), alleen een schittering die achter muren verdwijnt (`Pickup.sparkle`).
- **Open ramen** (`BuildingBuilder._window_open`, ongeveer 1 op 12 van de ramen aan de buitenkant, vast per raam): onderste glas blijft, het bovenlicht klapt 28 graden naar binnen, `OpenWindow` geeft regen, wind, druppels en regenstrepen (alleen binnen 26 m actief).
- **Deuren**: bladen botsen niet tijdens het draaien en pas weer als er niemand in staat (`Door._set_solid`, laag 4 zodat E de deur nog vindt).
- **Springen**: 4,3 m/s; na een sprong klim je over iets tot 0,62 m boven je voeten (`Player._vault`, alleen na een echte sprong).
- **Zaklamp**: telefoon reikt 30 m (eng 26 m) met minder afval; de gevonden zaklamp even breed, 1,6 keer zo ver en sterk.
- **Aulatrap**: de kantinebalie stond voor de voet van de trap naar het balkon (botsing); de balie zoekt nu een stuk muur zonder trap, met 1,4 m loopruimte rond de voet (`Furnisher._stair_foot`). Op het balkon stond een wit wandpaneel dwars over de open kant naar de trap; panelen komen alleen nog tegen echte muren.
- **Test**: `--monstertest` (in `tools/check.sh`). Navigatienet opnieuw gebakken. Webversie: wereld opnieuw geëxporteerd (`npm run wereld -- --zonder-pvs`), spellogica overgezet in `web/src`.

## Stand (ronde 10): plattegrond, benoembord en zitten

- **Filmpjes van het monster**: `--film=achtervolging` of `--film=verscheuren` met de Movie Maker van Godot (`--write-movie film.avi --fixed-fps 30`), zie `scripts/game/film.gd`. De bestrating ligt niet meer onder het gebouw door; die lag 2 cm onder de vloer en liet de gang flikkeren.
- **Plattegrond** (`tools/ronde10_plattegrond_patch.py`, opnieuw draaien is veilig, ids met `r10_`), naar de foto's en schetsen in `docs/referentie/`.
- **Aula**: 20,25 x 13,5 m, geen podium. Het balkon loopt over de hele breedte achterin, de kantine zit er helemaal onder (open naar de aula). De trap naar het balkon ligt rechts op het balkon tegen de achtermuur. De oude gevel is de noordmuur (`"facade": "north"`), met de deur in het midden en twee ramen van de docentenkamer erin. Ingangen: gevel, trappenhuis, balkon (gang en mediatheek). Waar de kantine naast het trappenhuis doorliep, ligt nu een gang.
- **Gymzaal** op kelderniveau, 21 x 11,5 m en 7,5 m hoog. Achter de deur in de korte westmuur gaat de trap naar links omhoog; links hoog in die muur drie ramen op de hoogte van de begane grond. Lichtstraat in de lange noordmuur. De WC zit nu aan het eind van de gang bij de kleedkamers.
- **Westvleugel**: vanaf de grote trap (begane grond) een gang naar links met aan het eind het muzieklokaal (`subject: muziek`, buitendeur met alle sleutels), de docentenkamer (verhuisd; de oude plek is nu de conciërge) met twee spreekkamers (`meeting_room`). Boven de gang een hoog blok: langs de noordmuur de trap naar de 1e (opstap west bij muziek, boven oost), daarnaast een vrij stuk vloer met een vide erboven. Boven loop je over de overloop terug naar het westen, naar het tekenlokaal (`subject: tekenen`, kap met spanten) en het dramalokaal (`subject: drama`, zwarte deur). Tussen tekenlokaal en overloop zit een dikke muur, zodat de dakgoot niet in de overloop steekt.
- **1e verdieping**: de overloop van de grote trap is vrije ruimte met een tegelvloer, met bogen naar de gang met 107 en 108, naar de korte gang oost en naar de westvleugel. De trap zelf is niet gedraaid: de foto's 73, 74 en 87 kloppen met de huidige richting.
- **Mediatheek** 20 x 12 m met glazen pui; ernaast een gang naar de bankjes, de sfinxkamer (`showcase`), een studiecel en een studieruimte. Frans 008 heeft een glazen deur met glazen zijpaneel naar de bankjes; 108 is ook scheikunde.
- **Buitenkant**: de examenzolder (nu z 12,75 tot 20,75, knieschot 1,5 m) steekt niet meer uit boven de meisjestuin, dus er zweeft geen metselwerk meer. Onder de toiletten en de toren zit een dichte technische ruimte naast de keldertrap. De hoofdingang is een dubbele deur van 3,2 m hoog, en rector, bestuurders, administratie en conciërge hebben ramen aan de straatkant. De aula heeft weer baksteen (geen `brick: false`).
- **Bouwer**: een rechte trap kan `"balustrade": "right"` hebben (balustrade rechts als je omhoog loopt), voor de trap in de westvleugel.
- Velden die de bouwer nog niet leest: `facade` (aula, mediatheek) en `style` bij deuren (`glas`, `glas_2x2`, `zwart`).
- **Benoembord** (`scripts/world/annotate_board.gd`, `board_canvas.gd`) in 103 (Grieks: Xenophon, Anabasis 1.1.1-2, 3 pagina's, polytoon) en 104 (Latijn: Caesar, BG 1.1.1-4, 4 pagina's). Teksten letterlijk vergeleken met Perseus en The Latin Library. Koppeling via het lokaalnummer (`AnnotateBoard.ROOMS`), aangemaakt in `Furnisher._board`.
- Vormgeving naar het echte programma (docs/referentie/78): wit vlak, dunne titelbalk met "Pagina 1 van 4", smalle kolom links met nom/gen/dat/acc/abl/voc plus bruin ("overig"), Marker of Pen, pijlen, "Wis pagina". Font Palatino Linotype (SystemFont met terugval); de test controleert dat het font elk teken heeft.
- E zet het bord **groot in beeld** (in de enge stijl is de 3D-wereld te grof om te lezen), tekenen met de muis, Esc of E stopt, spel loopt door, je loopt niet weg. Strepen per pagina bewaard en zichtbaar op het bord in het lokaal (SubViewport). VR: tekenen met wijsstraal en trekker, trekker naast het bord stopt (niet getest met een echte bril).
- **Zitten** (`scripts/world/seat.gd`, `Player.sit` en `stand_up`): E op een stoel, oog op 1,15 m, rondkijken kan, WASD of E staat op naast de stoel (geen plek door een muur). Lokaalstoelen, mediatheek, aula, kantine, lerarenkamer; examentafels niet. Je blijft zichtbaar.
- Stoelregistratie: één regel per plek in `furnish.gd` (`SeatSet.add_desks`/`add_at`), met `SeatSet.DESK_CHAIR` (0,46 m) als afstand tafel-stoel. Verandert die afstand in `_desk_chair_mesh`, pas dan deze constante aan.
- **Test**: `--boardtest` in `tools/check.sh`. Screenshots: `--bordproef` (voorbeeldstrepen), `--bordscherm --bordpagina=N`, `--zit`.
- **Open**: op de linkervleugel van het bord in 103 staat nog "Hodie: Caesar DBG I, 1" (`_board_text`, hoort bij Latijn); in de Godot-webexport werken systeemfonts niet, daar ontbreekt het polytone Grieks waarschijnlijk (niet getest).
## Stand (ronde 10): inrichting naar de foto's
- **Lokalen** (`scripts/building/furnish.gd`, foto's 28, 42, 76 tot 79): bordwand met een gekleurd paneel (blauwgrijs, geel bij klassieke talen, Frans en muziek), whiteboards links en rechts van het digibord (zelfde plek en maat), luidsprekers, een rij witte kastjes over de hele muur met posters en lijstjes erboven, rechts een houten paneel met de klok en een telefoonhotel. Geen beamer meer. Tafels en stoelen per vak (`_style_for`): licht blad op grijs, wit op rood (Grieks), grijs (talen), lichtblauw (scheikunde), hout op donker (geschiedenis, filosofie), lichthout (muziek); stoelen met beukenhouten zitting op een stalen frame. Lamellen half neergelaten voor de ramen. Alleen geschiedenis houdt een krijtbord; 103 heeft Grieks op het bord.
- **108** krijgt via het kamernummer (building.json heeft geen vak) de scheikunde-inrichting van foto 39: lichtblauwe tafels, reageerbuisrekjes, zwarte docententafel met wit front en spoelbak, periodiek systeem, zwarte ventilatiekoker. Labjassen blijven in 109.
- **Gymzaal**: blauwe sportvloer met witte, gele, lichtblauwe en rode lijnen, grijze zachte wandbekleding tot 2 m, lichte steen erboven, lichtstraat bovenin (licht overdag op, net als de ramen), vier basketbalborden, rode wandrekken, touwnetten en ringen, banken, tafeltennistafels, matten. Alles uit de room-rect, dus ook op kelderniveau.
- **Mediatheek** (opnieuw, per foto vergeleken met 43 tot 46): blauwgrijs linoleum met lichtgeel hout onder de kasten; twee lijnen witte open kasten (2,2 m) met oranje pijlers tot het plafond en lichtblauwe of lichtgroene pijlers met een nis en een buste; de muur zonder ramen is oude baksteen met een stenen band, raampjes en donkerblauwe kasten; één houten leestafel en één lijn tafel, wit blok, tafel; een witte balie met boeken en vijf stoelen; vitrines met bustes en schilderijen tegen de voormuur; een glazen kamer met een liggende sfinx; langs de ramen een verhoging (0,25 m, oranjebruin hout) met witte hoekige tafels, een lange witte tafel, een roestbruine en een bordeauxrode bank, een witte vakkenkast, een lamellenwand, rolgordijnen en een pui van witte stijlen en glas tussen de ramen; lichtgele verlaagde plafondranden met spots. Volgens de foto's is de zaal kleiner dan de 31 x 12 m in building.json: ongeveer 20 x 12 m.
- **Betalab**: lange grijze practicumtafels in de lengte met microscopen en kruken, vitrines met schedels, schelpen, skeletjes en een opgezet dier erop, ladekasten langs de ramen, hoge witte kasten en een zuurkast achterin, skelet in een hoek, huiden en een gewei aan de muur, witte spanten en een luchtkoker. Labjassen en nooddouche blijven.
- **Aula, balkon, kantine**: kluisjes in vijf rijen tot 2,1 m met witte band en metselwerk erboven, losse witte tafels per twee tegen elkaar, lichthouten ronde tafels, kuipstoelen in blauw, grijs en oranje. Het balkon wordt vanuit `aula()` ingericht (een ruimte boven of naast de aula met een balustrade of "balkon" in de naam): grijze vloer, hoge witte tafels langs de balustrade met grijze barstoelen, lage witte kast, truss met spots, lichtkoepels; trapaankomsten en gaten in de balustrade blijven vrij. Kantine: automaten met verlicht front, balie laat een doorgang vrij.
- **Grieks lokaal en Frans 008**: grote oude wandkaarten hoog aan de muur en collages in klassieke talen; geel-zwarte tape op de vloer voor het bord (klassieke talen, Frans, muziek); in 008 staat het bureau op een grijze verhoging bij de ramen.
- **Muzieklokaal**: tafels in groepjes van vier (`_music_groups`, eigen opstelling; de stoelen gaan via `_register_chair` naar `Furnisher.chair_spots` voor het zitten), een rij gitaren aan de achtermuur, keyboards op standaards langs de ramen, piano, congas. **Tekenlokaal**: de witte U staat los van de muren met krukken aan de muurkant, een lange smalle houten tafel in het midden, hoge witte kasten achterin. **108**: rolrek met labjassen (alleen om te zien). **Mediatheek**: drie kastlijnen met smalle paden.
- **Vierde ronde** (per foto nagelopen): gymzaal met lichte stenen blokken op de korte wanden en zachte panelen met gladde wand erboven op de lange, één bord op een zwenkarm per lange wand; betalab met een gewelfd plafond (werpt geen schaduw, zodat de lampen erboven blijven werken), witte ribben en twee luchtkokers; aula met groengrijze vloer, grote reproducties en akoestische panelen hoog, en raampjes en een buste in de oude gevel (alleen als de aula `brick` heeft; nu staat `"brick": false`); alle scheikundelokalen (ook 109) met lichtblauwe tafels en stoelen, groot periodiek systeem en een lange practicumtafel met krukken achterin (109 houdt de echte labjassen en de nooddouche); balkon met witte wanden.
- **Kantine**: staat met de rug naar de muur tegenover de open kant (schets 90): balie en automaten tegen de achtermuur, tafels naar de aula toe.
- **Nieuwe kamers**: vak `tekenen` (witte werktafels met open planken in een U, grote houten tafel, ladekast, gipsen beeld, schilderijen, spanten), `muziek` (piano, drumstel, keyboards en gitaren waar plek is; in een lokaal van 7,5 m passen piano en drumstel niet naast de tafels), `drama` (lege vloer, zwart toneelgordijn, spiegelwand, stoelen langs de wand). Overlegkamer: `Furnisher.meeting_room()` (ronde tafel, drie stoelen); ook een `office` met "overleg" in de naam krijgt die. Voor type `meeting_room` moet `building_builder.gd` nog naar `meeting_room()` doorverwijzen.
- **Materialen** van de inrichting staan in `scripts/building/furnish_materials.gd` en komen bij de bibliotheek van de bouwer als `data/materials.json` ze niet kent.
- De kast om je in te verstoppen en het bureau houden hun plek vrij voor latere aankleding (`_keep_clear`).
## Stand (ronde 10): hal, deuren, ramen, trappenhuis
- **Hal** (`hall_builder.gd`): ronde zandstenen zuilen met kapiteel op hoge grijze hardstenen sokkels, gladde rondbogen met witte lijst (`_arch_fill`), consoles waar de boog op de muur rust, balken met consoles, lange banken voor de radiatoren. Vloer grijs-wit marmer (`hal_tegel`), Delftse tegels tot 1,3 m (`motif_kind: delfts`). Ramen in de hal zijn rondboogramen met vakken van ongeveer 30 x 40 cm.
- **Beelden** (`marker_builder.gd`): 3D-scans van de echte afgietsels (SMK Kopenhagen, publiek domein, `assets/models/beelden/BRONNEN.md`), verkleind tot ongeveer 18.000 driehoeken met `tools/beelden_verkleinen.py` (Blender). In de hal van noord naar zuid: discuswerper (bij de administratie), Augustus, Venus van Milo, Sofokles, zittende Demeter, Silenus met kind; een los beeld elders is Athena. Groene houten sokkel naar de maat van het beeld, één gipsmateriaal; `model` bij de markering kiest zelf een beeld.
- **Hoofdingang**: wit tochtportaal (paneelwerk, glas in roeden, schuine hoeken, kroonlijst, bovenlicht) met een echte groene deur aan de halkant (`<id>_portaal`), deurmatten. De voordeur blijft de uitgang met alle sleutels.
- **Doorgangen uit de hal**: halfrond bovenlicht met waaier en opengeslagen groene dubbele deuren; lage bogen (naar de trap) krijgen een rondboog in de opening. Achter de bogen naar de trap: kruisgewelven van gele baksteen met ribben.
- **Deuren** (`door.gd`, stijl uit `style` of het materiaal): lokaal of `glas_2x2` (crème, 2 x 2 glas, twee panelen, rondboognis aan de gang), `zwart` (dicht, vier panelen), voordeur (groen, lichtgroene panelen, messing, deurdranger), admin (groene dubbele deur, 2 x 3 glas, recht bovenlicht, opschrift ADMINISTRATIE; vanzelf bij een ruimte met naam "Administratie"), glas (`"style": "glas"`). Meshes en materialen worden gedeeld.
- **Ramen** (`building_builder.gd`): smal kozijn in het hart van de muur met diepe nis en brede vensterbank; gang/lokaal: twee ruiten onder, bovenlicht in twee; hal: rondboog met roeden; groot trappenhuis: rondboog met glas-in-lood (`lood`). Veld `arch` (`none`, `round`, getal) gaat voor.
- **Gangen**: crème tegels met okerkleurige ster (`motif_kind: ster`), vloer crème met oker in schuine banen (`gang_tegel`). Trappenhuisvloer idem.
- **Grote trap** (`stair_builder.gd`): balustrade helemaal van grijze zandsteen (ronde balusters met buik, brede stenen handregel), koperen leuning alleen aan de muur, Delftse tegels lopen schuin mee met de trap, vierkante pijlers met geprofileerde voet en kapiteel bij het bordes, kruisgewelf van gele baksteen boven het bovenste trappenhuis, vaag muurschilderij (eigen ontwerp) met Griekse spreuk op de bordesmuur (`mural`, standaard alleen `grote_trap`).
- **Lampen bij trappen**: geen hanglamp meer boven een trap of trapgat (`_over_stair`); elke trap krijgt wandlampen (`fixture: wall`) 2,3 m boven de neuslijn langs de muur, boven het bordes, langs de rechte trappen en langs de ronde muur van de wenteltrap.
- **Data**: `tools/ronde10_hal_patch.py` (borstwering hal 1,3 m, halramen 2 m breed en opnieuw verdeeld, keldertrappen buiten met buitenklinkers); opnieuw draaien is veilig.
- **Let op**: openingen met een bovenlicht hebben in `_collect_openings` `y1` = bovenkant van het gat en `door_h` = deurhoogte. Losse meshes die in de onderdelen gaan moeten geïndexeerd zijn (`append_from` laat anders driehoeken weg).
## Stand (ronde 10): buitenkant, torentje, meisjestuin, poort
- **Data**: alles in `tools/ronde10_buiten_patch.py` (na de plattegrond-patch draaien; opnieuw draaien is veilig). Uitleg van de velden: `docs/GEBOUW_FORMAAT.md`, kop Buiten.
- **Torentje** (`scripts/building/tower_builder.gd`, foto 20 en 37): het trappenhuis met de wenteltrap is rond van de kelder tot de 2e (`"round": true`, geen rechte muren). Binnen gepleisterd, buiten donkerrode baksteen met dunne lichte banden en verspringende raampjes; doorgangen naar elke deur; boven het dak een kroon met consoles, acht torentjes, lantaarn, koepel en spits (top op 20,5 m). Het navigatienet loopt door de toren van de kelder tot de 2e.
- **Meisjestuin** (foto 36): zandkleurig grind 0,3 m lager dan het plein, zeventien zitblokken in de opstelling van de foto (blauw, groen, crème, oudroze; sommige gestapeld; met botsing), tuinmuren met haag, bankje, bordesjes met leuning bij de deuren, doorgang in de zuidmuur. De oude tuinmuur van 2,6 m stond dubbel op de gevel van de hal en is weg.
- **Poort** (foto 25 en 27): zandstenen portaal aan de straatkant met pilasters, boogvelden met medaillons, fries met GYMNASIUM en HAGANUM, reliëf met twee liggende figuren en een fronton; het poortgebouw is hoger met ramen aan beide kanten. De hekken (`CourtyardGate`) zijn ongewijzigd.
- **Hoofdingang** (foto 51): zandstenen omlijsting met rondboog en gedenksteen, halfrond bordes met zwarte leuningen, boogstenen om en om licht en rood boven de ramen, halfzuilen, hekjes voor de lichtschachten.
- **Gevels en straat** (foto 23, 24, 52 tot 54): donkerrode baksteen, doorlopende lichte banden op vensterbank- en kozijnhoogte, gevelankers, regenpijpen; hek met bakstenen pijlers om het hele terrein (alleen de poort leidt naar de straat); woonhuizen in de rooilijn naast de poort met een tuinmuur en groene deur aan de binnenplaats; roodbruine klinkers; bomen aan de schoolkant; bovenleiding van de tram; zwarte hekjes rond de keldertrappen. De extra roeden in het glas zijn weg (de kozijnen zelf hebben roeden); rondboogramen van de bouwer (`rise`, `top`) krijgen ook buiten een rond gat.
- **Gevonden in de plattegrond (niet aangepast)**: de examenzolder steekt 7,25 m uit boven de meisjestuin (x 0 tot 7,25, z 9,75 tot 12,75); `_masses` zet daar een zwevend blok metselwerk onder vanaf 4,6 m. Dat is vermoedelijk "de muur in de meisjestuin". Ook de toiletten op de 1e (x 22 tot 28, z 12,75 tot 17,25) zweven boven de binnenplaats, en de hoofdingang is 2,15 m hoog (op foto 51 ruim 3 m).

## Stand (ronde 9): webversie om te vergelijken

- **`web/`**: het gebouw in three.js, uit dezelfde `data/building.json`, naast het Godot-spel (niets in Godot veranderd). Start: `Webversie.bat` of `cd web && npm run dev`. Uitleg en wat ontbreekt: `web/README.md`.
- Overgezet: bouwer (ruimtes, muren, ramen, radiatoren, plafonds, zadeldak), alle drie de trapsoorten, lokalen en examentafels, noodbordjes, deuren (intrappen), stroomstoring, zaklamp, eng en realistisch, examenbril, geluid, WebXR.
- Niet overgezet: docenten, monster, verhaal, menu's, overige inrichting, buitenkant.
- Getest in headless Chromium (software-GPU): speelbaar na 1,2-2,1 s, geen shaderfouten, lopen en traplopen werken. **Niet getest** op een echte chromebook, pc-GPU of Quest.

## Stand (ronde 8): VR

- **VR via de pc** (OpenXR): Meta Quest 3 met Quest Link, Air Link, Steam Link of Virtual Desktop. Code in `scripts/vr/`, uitleg in `docs/VR_INSTALLEREN.md`. Aan met de export "Windows VR" (custom feature `vr`, zet `xr/openxr/enabled.vr` aan), `Start-VR.bat` (`--xr-mode on -- --vr`) of `--vrsim` (zonder bril).
- **Spel ongewijzigd**: de rig drukt dezelfde acties in als het toetsenbord; `player.camera` is het hoofd. Haakjes in `main.gd`, `player.gd`, `hud.gd`, `look.gd`, `title.gd`, `pause.gd`, `ui_kit.gd`.
- **Lichaam en hoofd**: lichaam draait mee met het hoofd, echt rondlopen verplaatst het lichaam met botsing (hoofd max. 0,16 m uit het midden, in een muur wordt het zwart), ooghoogte = echte hoogte maar nooit boven die van het spel, echt bukken bukt mee (staand), lengte gemeten bij Spelen of opnieuw centreren.
- **Handen** (`assets/vr/hands`, CC0/MIT uit Godot XR Tools): telefoon of zaklamp in de lamphand, interactie door te wijzen (anders kijken), wekker uit de hand, grip bij je ogen = examenbril. Zonder tracking: terug naar het hoofd.
- **Schermen**: HUD rustig volgend op 1,45 m, menu vast in de ruimte met laserstraal, radar en hulpmiddelen om de pols; zwart/oogleden/flitsen/vignet als bol om de ogen.
- **Comfort en beeld**: stap- of vloeiend draaien, comfortrand, staand of zittend, lopen naar kijk- of handrichting, linkshandig, kwaliteit Laag tot Ultra, 72/90/120 Hz. Stijl Eng of Realistisch (eigen keuze `vr_style`; eng in VR zonder wiebelende hoekpunten en zonder schermpixels), geen TAA/SSR/automatische belichting. Pauze als de sessie de focus verliest (bril af, Meta-menu).
- **Test**: `--vrsim --vrtest` in `tools/check.sh`. Ook gedraaid met Monado (open-source OpenXR, gesimuleerde bril en WMR-controllers, software-Vulkan): stereo, tracking, geen fouten; ook de geëxporteerde VR-data start OpenXR vanzelf. **Niet getest op een echte Quest 3**: gevoel, prestaties, knoppen.

## Stand (ronde 7)

- **Poort**: als de tijd om is, springt het monster je in je gezicht (`Director._gate_shut`).
- **Gebouw** (`tools/ronde7_patch.py`, opnieuw draaien is veilig): de wenteltrap begint in de kelder aan de oostkant (daar zit de deur; de opening wees naar een dichte muur); de trap naar de kelder is één rechte, steile trap langs de westmuur van het trappenhuis (eerst over de vloer, dan bij de hoek omlaag, geen bocht), met een bordes van 1,2 m bovenaan (`top_landing`); de doorgang uit de kluisjesgang schuift naar de voet van die trap; fietsenstalling met achtergelaten fietsen op het plein (`outside.bike_sheds`, draaibaar met `axis`) waar een auto stond.
- **Bouwer**: een bordestrap boven een gat in de vloer krijgt altijd een opstapbordes; muurmassa's die voor een raam zouden staan vervallen helemaal (geen inkepingen meer).
- **Inrichting**: rijen kluisjes rug aan rug in brede kluisjesgangen; rectorkamer, administratie, bestuurskamer (`office`) en lerarenkamer (`teachers_room`).
- **Navigatienet**: de bewaarde versie hangt ook af van de bouwscripts, zodat nieuwe inrichting een nieuw net geeft.
- **Export**: `export_presets.cfg` (Windows en Web), `Exporteren.bat`. Geluiden, textures en JSON worden via `res://` geladen in plaats van via een pad op schijf, zodat ze ook in de .exe en de webversie werken (de rooktest controleert dat ze laden).
- **Export**: het navigatienet wordt vooraf berekend (`--bakenav`, `data/navigatie.res`) en in de .exe en de website gebruikt; de bestandswachter (automatisch herladen) staat in exports uit. De .exe is getest (rooktest, docenttest). De website is gemaakt maar niet in een echte browser getest: de testbrowser hier heeft geen grafische kaart. `Webtest.bat` opent hem lokaal.
- **Open**: de muur in de meisjestuin (onduidelijk wat er niet klopt). Zie ronde 10: een zwevend blok onder de examenzolder.

## Stand (ronde 6)

- **Verkennen**: titelmenu "Gebouw verkennen", `Verkennen.bat` of `--verkennen`. Geen docenten of monster, geen verhaal (licht blijft aan), alle sleutels en de loper, naar buiten lopen beëindigt het spel niet. Blijft gelden bij R.
- **Hulpmiddelen** (`scripts/world/tool_pickup.gd`, verspreid door `Director.spread_tools`, elke ronde andere kamers): radar (1, scherm linksonder, `scripts/ui/radar_view.gd`), wekker (2, `scripts/world/alarm_clock.gd`: tikt 3 s, rinkelt 7 s met geluid 24), energiedrank (3: stamina vol, 25 s rennen zonder stamina), zaklamp (F gebruikt hem in plaats van de telefoon, wordt niet afgepakt). Lijstje rechtsonder in de HUD.
- **Kasten**: docenten maken een kast nooit open en pakken je er niet uit. Het monster hoort geluid uit de kast vanaf `Teacher.CLOSET_MIN` (2): het klikken van de kastdeur (3,5), een blikje (3,5), de radar (13 in de kast, 4,5 erbuiten; alleen het monster hoort de radar via `Events.radar_ping`). Dan loopt het erheen en rukt de kast open (`Director.monster_open_closet`, `HideSpot.rip_open`). Kruipen (0,8) hoort het niet. Test: `--closettest` (zit in `tools/check.sh`).
- **Muziek** opnieuw gecomponeerd (`tools/make_music.py`, numpy): 44,1 kHz stereo met galm. Rust 72 s (koor en strijkers in d-klein, ontstemd speeldoosje), spanning 48 s (tremolo, puls, klok, glijdende hoge strijkers), jacht 27 s (taiko, strijkers in zestienden, koper, Shepard-toon). Lussen zijn cyclisch berekend, dus naadloos. `Director.loop_whole` zet de lus goed voor stereo.
- **Geluid**: radar, wekker en blikje in `tools/make_sounds.py`.
- **Echte opnames** (CC0 of publiek domein, bronnen in `assets/sounds/opnames/BRONNEN.md`): `tools/make_recorded.py` maakt daaruit de docentgil (man en vrouw, afgebroken), grommen, gil en schrikmoment van het monster, het scheuren bij het opeten en de kastdeur. `make_sounds.py` schrijft die namen niet meer.
- **Gebouwreparaties** (`tools/ronde6_patch.py`, opnieuw draaien is veilig): gat naast 101 dicht, losse ramen weg, zij-uitgangen alleen met alle sleutels, grote trap gespiegeld (begint rechts) en breder, balkontrap als rechte trap langs de aulamuur (eerst het balkon af, dan bij de hoek naar beneden), overlappende gangvloeren (flikkeren) recht, gymzaal met sportvloer, 006 is het schaaklokaal.
- **Bouwer**: ramen hebben botsing (niet meer naar buiten springen); muurmassa onder uitstekende verdiepingen laat ramen vrij (baksteen voor 207); geen dak boven open keldertrappen; trapgevel van de zolder niet meer door de zolderdeur; hanglampen in een trapgat hangen aan het eerste echte plafond; muurleuning van de wenteltrap stopt bij de bovenkant van de muur; inrichting laat trappen vrij; lokaal zonder bord (betalab) had de achtermuur midden in de klas.
- **Inrichting**: gymzaal (lijnen, basketbalborden, wandrekken, banken, matten, touwen), kleedkamers (banken, kapstokken, douchewand), bankjesruimte (banken langs de ramen, tafeltjes), schaaklokaal 006 (schaakborden op tafels, laptop, digibord met een echte partij: `scripts/world/chess_display.gd`) met Meneer Toren die achter zijn laptop zit ("seat" in `characters.json`; ziet je alleen van dichtbij, staat dan op).
- **Sleutels** liggen elke ronde ergens anders, één per verdieping (`Director.spread_keys`); plekken komen uit `_surface_in_room`, die niet meer onder of in kasten kijkt en vrije vloer op het navigatienet eist.
- **Overig**: uit de kast kom je op de plek waar je erin kroop (of een vrije plek ernaast); verkennen blijft zonder docenten en monster, ook na F2 of automatisch herladen; het navigatienet wordt bewaard in `user://navigatie_*.res` en hergebruikt zolang het gebouw niet verandert; "Naar titelscherm" toont eerst zwart met "Laden..."; alleen de 6 dichtstbijzijnde lampen werpen schaduw (te veel schaduwlampen liet schaduwen springen en flikkeren), en knipperende lampen knipperen minder vaak; zachte schaduwen en meer omgevingsschaduw in de realistische stijl.
- **Test**: de rooktest controleert ook dat posters tegen een muur hangen.
- **Poort met tijdslimiet**: `Director.start_gate_clock` start bij de stroomstoring (`gate_closes_after`, standaard 1200 s). De klok slaat bij het begin en bij 10, 5 en 2 minuten; in de laatste minuut draaien de hekken hoorbaar dicht (`scripts/world/courtyard_gate.gd`, met botsing). Dicht en niet buiten: het monster springt je in je gezicht (`jumpscare`; is er nog geen monster, dan verschijnt het), daarna opnieuw. Niet in verkennen. Test: `--gatetest` (zit in `tools/check.sh`); screenshot met `--gateopen=0..1`.

## Stand (ronde 5)

- **Titelscherm** "Haganum's Horrors" (`scripts/ui/title.gd`), pauzemenu met Esc. Liggen (Z/X), springen (spatie), deuren op slot (L, met sleutel of de loper), dubbele deuren, scharnierkant en draairichting uit de editor.
- **Gebouw**: kelder (-1) met aula (twee verdiepingen hoog, witte muren, kluisjes), kantine onder het balkon, kluisjesgang naar de wenteltrap, en twee rechte keldertrappen naar de binnenplaats. De gang links van de mediatheek is een balkon met balustrade boven de aula, met aan het eind een trap naar beneden. De grote trap en de wenteltrap gaan door tot de kelder. De wenteltrap is één toren van kelder tot 2e met een uitgang op elke verdieping.
- **1e en 2e verdieping** zijn met de hand getekend in de editor (westvleugel met 107-110 en 207-210, betalab 111 op de 1e). `tools/verdieping_patch.py` en `tools/kelder_patch.py` draaien daarom niet meer zonder `--force`: ze zouden die tekening overschrijven. `tools/school_patch.py` idem.
- **Lokalen**: inrichting per vak (`scripts/building/furnish.gd`), met `board` (ook `none`), `desk`, `cabinet`, `middle`, `sides`; vak `practicum` voor het betalab. Kantine (`canteen`) en kluisjesgang (`lockers`) hebben eigen inrichting.
- **Einde**: vier sleutels, één per verdieping (`tools/eindspel_patch.py`); uitgangen met `keys` gaan pas open met alle sleutels. Ontsnapt ben je op straat of door de open poort (`director._off_grounds`). De looptest loopt nu door de poort naar buiten.
- **Docenten**: patrouilleren over alle verdiepingen, lopen weg na een straf, leggen een afgepakte telefoon ergens neer. Geriggde CC0-modellen (Quaternius, `assets/models/`). Labjas en liggen maken je minder zichtbaar (`Player.stealth_factor`).
- **Monster** "De Nablijver" (`scripts/enemies/monster_body.gd`, `monster_voice.gd`): geluid per afstand, schrikmoment als hij je pakt, eet soms een docent op. Geluiden uit `tools/make_sounds.py`; beluisteren met `Geluiden.bat`.
- **Beeld**: de enge stijl rendert op precies het pixelraster van de nabewerking en heeft geen constante lijnverspringing meer; dat gaf rafelende randen en strepen bij lampen.

## Stand (ronde 4)

- **Begin:** je zit op een stoel en wordt wakker (oogleden, hoofd komt omhoog), in kleur, alleen. WASD om op te staan. Achter je zit een afgesloten achterdeur met een bergruimte erachter.
- **Na het intrappen:** 3 s later gaan alle lampen flikkeren, 4,5 s later valt de stroom uit. `back_door_after` seconden later (standaard 35, in `data/settings.json`) komt Mevrouw Kraai (`start: "achterdeur"`) uit de achterdeur en gaat zoeken.
- **Bril:** de eerste keer dat Mevrouw Kraai je pakt, zet ze de bril op (`look.bril_owned`). Pas daarna kan G hem afzetten en is zonder bril gepakt worden dodelijk.
- **Intrappen:** 4 trappen, voortgang als bolletjes in de actietekst, splinters, barsten, de deur geeft steeds verder mee en het geluid wordt zwaarder.
- **Docenten:** gelede mensfiguren (`scripts/enemies/humanoid.gd`) met kleding, haar, bril en een verzonnen gezicht; uiterlijk per docent onder `look` in `data/characters.json`.
- **Hal** (`scripts/building/hall_builder.gd`): zuilengang op stenen sokkels met bogen langs de beelden, balkenplafond met consoles, wit tochtportaal rond de groene hoofdingang. Beelden zijn gedrapeerde figuren. Grote trap heeft balusters.
- **Muziek:** `tools/make_music.py` componeert drie lussen (rust, spanning, jacht) in `assets/sounds`; ze mengen mee met de dreiging.
- **Tests:** `tools/check.sh` draait nu ook `--storytest` (stoel, licht blijft aan tot het intrappen, uitval, achterdeur, bril, dood zonder bril).

## Stand (ronde 3)

**Het spel is van begin tot eind te spelen.** Intro in kleur, surveillant zet de bril op en sluit je op, stroomstoring, zolderdeur intrappen, wenteltrap, grote deur, grote trap via de 1e naar de begane grond, boog naar de hal, sleutel bij de rector, hoofdingang, buiten. `bash tools/check.sh` laat de speler die route echt lopen (looptest) en test of een docent jaagt en pakt.

- **Stijl:** standaard "eng" (realistisch gebouw met de enge laag). F4 wisselt.
- **Docenten** (`scripts/enemies/teacher.gd`, regie in `scripts/game/director.gd`): navigatienet, patrouille binnen het gebouw, horen (`Events.noise`), zien (veel verder met zaklamp aan, minder bij bukken, niet in een kast), jagen, zoeken op de laatst geziene plek, deuren gaan voor ze open. Straffen: telefoon afpakken, strafwerk (trager), pakken (game over met schrikmoment). Telefoonverbod: wie je met zaklamp aan pakt, neemt de telefoon in beslag.
- **Examenbril:** Mevrouw Kraai (`bril: true`) zet hem in de intro op; G zet hem af. Pakt zij je zonder bril, dan ben je dood. Sleutels glanzen goud, wat zonder bril beter opvalt.
- **Oud-rector** (`giant: true`): reuzenstappen die door verdiepingen heen klinken, beeld trilt en hartslag versnelt als hij dichtbij is.
- **Geluid:** opnames van Kenney (CC0) in `assets/sounds/kenney`: voetstappen per vloersoort (tegel, hout, gras), deuren, kraken, intrappen. Hartslag en drone berekend.
- **Gebouw:** trappen (grote trap en wenteltrap) met gaten in vloer en plafond en balustrades, buitenwereld met straatlantaarns, doorzichtig glas, automatische lampen per ruimte, automatisch ingerichte lokalen, beelden, kasten, sleutels.
- **Route:** `python tools/route_patch.py` zet de route in `building.json`. Alles wat het toevoegt heeft een id met `route_`, plus de zolderverdieping. Opnieuw draaien is veilig.
- **Editor:** nieuwe items Docent en Buiten, sleutel-id, opstap- en uitstapkant van trappen, Uitgang en Alleen opening bij deuren. Laadt vanzelf opnieuw als het bestand buiten de editor verandert; het servertje weigert verouderde opslag en bewaart die als `data/.backup/conflict-*.json`.

## Stand (eerder)

**Mijlpaal 1 is speelbaar.** Je wordt wakker op de examenzolder, de lampen vallen na ongeveer 13 seconden uit, je pakt de zaklamp van je telefoon (F), trapt de zolderdeur in (3 keer E) en loopt de gang in. De deur naar het trappenhuis zit nog op slot: daar eindigt mijlpaal 1.

## Besluiten tweede ronde (nog niet gebouwd)

- **Locatie:** het project staat in `C:\Users\danva\horrorschool`.
- **Stijl:** de huidige look is "niet realistisch en ook niet lowpoly/ruis". Er moet een duidelijke keuze komen. Plan: één testgang in twee uitgewerkte stijlen bouwen en dan kiezen.
- **Examenbril:** je begint in kleur. Een docent komt langs en verplicht je een bril op te zetten; daarna zie je zwart-wit. Zet je de bril later af en pakt die docent je, dan ga je dood.
- **Telefoon:** in het donker haal je je telefoon uit je zak voor de zaklamp. De school heeft een telefoonverbod: een docent die je met je telefoon ziet, pakt hem af.
- **Indeling gangen:** op elke verdieping liggen links de 6 lokalen, rechts de ramen, en aan het eind is een deur naar een trappenhuis.
- **Route zolder:** waar je op de 2e verdieping van de grote trap komt, zit rechts een grote deur. Daarachter is een wenteltrap omhoog naar de deur van de examenzolder. De huidige gang op zolderniveau vervalt dus.

## Stijlvergelijking (klaar, keuze ligt bij de opdrachtgever)

- Twee stijlen in `scripts/world/look.gd`, te wisselen met F4: **realistisch** (CC0-fototextures van ambientCG in `assets/textures/`, SDFGI, SSIL, SSR, TAA, AgX, automatische belichting, plinten, lambriseringslijst, vensterbanken, radiatoren) en **eng** (3D op 30% met harde pixels, wiebelende hoekpunten, dithering, VHS-storing, dichte mist, smalle zaklamp; `shaders/post.gdshader`).
- F6 wisselt dag en nacht, G zet de examenbril op (zwart-wit).
- Testgebouw `data/stijltest.json` (gang, lokaal 101 ingericht, examenzolder), los van `building.json`. Starten: `Stijltest.bat`.
- `python tools/vergelijk.py` maakt `docs/vergelijking/{gang,lokaal,zolder}.png`: foto, realistisch dag, realistisch nacht, eng nacht.
- Nieuw in de bouwer: textures per materiaal (`pbr`, `pbr_scale`, `pbr_mode`, `pbr_strength`, `normal_strength`, `pbr2`), ingebouwde materialen (kozijn, plint, lijst, radiator, digibord, duotafel), prop `classroom` (digibord, 4 x 4 duotafels, docententafel).
- Textures ophalen: `python tools/fetch_textures.py` (CC0, bronnen in `assets/textures/CREDITS.md`).
- Bekende verschillen met de foto's: ramen in de gang en het lokaal zijn kleiner en hebben geen roedeverdeling of lamellen; geen buizen aan het plafond, prikborden, klok of kaarten; de zoldervloer is roder dan op de foto; personages ontbreken.

## Plattegrond-editor (klaar)

- `Plattegrond.bat` start `tools/plattegrond/server.py` (Python, alleen 127.0.0.1:8765) en opent `tools/plattegrond/index.html`.
- De editor leest en schrijft `data/building.json` direct, met een reservekopie per minuut in `data/.backup/`. Getallenlijsten blijven op één regel.
- Het spel kijkt elke halve seconde of `building.json` veranderd is en bouwt dan opnieuw op (`auto_reload` in `data/settings.json`). Bij een kapot bestand blijft het oude gebouw staan.
- Onderleggers (foto's van schetsen) staan in `docs/plattegrond/` en in `building.json` onder `editor.underlays`.
- Nieuwe velden die het spel nog niet gebruikt: `markers` per verdieping (beeld, sleutel, verstopplek, notitie), `stairs` met `level`, `to` en `rect`, `note`, `name` en `number` per ruimte.
- Getest: neerzetten, slepen, vergroten, deur en raam op de muur, keuzelijst, opslaan, en dat het spel de getekende ruimte bouwt.

## Hoe starten en testen

- `Start.bat`: spel direct starten. `Editor.bat`: Godot-editor openen (F5 start het spel).
- Godot 4.7.2 staat in `tools/godot/` (officiële build, niet geïnstalleerd, alleen uitgepakt).
- `bash tools/check.sh` (of `Check.bat`): rooktest zonder beeld. Controleert scripts, gebouwdata, vallen op de vloer, lopen, deur intrappen en de stroomstoring.
- Screenshot zonder te spelen:
  `tools/godot/Godot_v4.7.2-stable_win64_console.exe --path . -- --shot=shots/x.png --pos=23.6,13.05,1 --look=180,0 [--blackout] [--flash] [--worklight] [--style=clean]`
- In het spel: **F1** debug (fps, positie), **F2** gebouw herladen uit JSON, **F3** vliegen, **F4** pixel/scherp, **F5** werklicht, **R** opnieuw beginnen, **Esc** muis los.

## Aannames (allemaal aan te passen in `data/building.json`)

| onderwerp | aanname | reden |
|---|---|---|
| Verdiepingshoogtes | bg 0 m (4,4 hoog), 1e 4,6 m, 2e 8,8 m, zolder 13,0 m | oud schoolgebouw met hoge plafonds; geen maten gevonden |
| Examenzolder | 22 x 11 m, nok langs de lengte, knie 1,0 m, nok 5,0 m, spanten om de 2,5 m, dakramen in elk tweede vak | naar foto 07; maat geschat |
| Gang op zolderniveau | 3,2 m breed, 20 m lang, ramen aan de oostkant, deuren aan de westkant, 3,8 m hoog | stijl van de gang linkervleugel (foto 05); of er echt een gang op zolderniveau is, weten we niet |
| Biologielokaal B3 | naast de gang op zolderniveau, op slot met sleutel | bronnen noemen biologie op de zolder; plek verzonnen |
| Tegels gang | crème met oranjebruin motief, witte lijst op 1,25 m | foto 05 |
| Vloer gang | crème cementtegels met bruin kruismotief | foto 05 |
| Standaardlokaal | 4 rijen x 4 duotafels (32 plekken), wit blad met bordeauxrood frame | opdracht + foto 06; instelbaar in `defaults.classroom` |
| Trappen | hoofdtrap is een **bordestrap rond een open trapgat** (foto 03), de **toren** heeft een stenen wenteltrap | monumentbeschrijving en foto's; nog te bevestigen |
| Hoofddeur | groene deur in wit tochtportaal in de hal, van binnen op slot | foto 10 en opdracht |
| Poort | doorgang met ribgewelf en smeedijzeren hekken die langzaam sluiten | foto 15, voor mijlpaal 5 |
| Beeldstijl | standaard "pixel": 3D op 40% resolutie met harde pixels, scherpe HUD; F4 schakelt naar scherp | zie Stijlkeuze |
| Docenten | verzonnen namen in `data/characters.json`, geen gezichten of stemmen | harde regel |

## Stijlkeuze (voorstel)

Herkenbaar, niet exact. Indeling, verhoudingen, materialen en lichtval kloppen met het echte gebouw, zodat je het herkent en weet waar je bent. Dat herkennen is juist eng. Het detail is grof (pixels, procedurele oppervlakken, donker), zodat het vervreemd voelt in plaats van een fotokopie. Met F4 vergelijk je beide.

## Klaar

- Data-gedreven bouwer: ruimtes, muren met deur- en raamopeningen, vlakke plafonds, zadeldak met spanten en dakramen, deuren, ramen, lampen, examentafels (MultiMesh).
- Procedurele materialen in één shader: pleister, verf, baksteen, planken, tegellambrisering met motief, cementtegels met kruismotief, zwart-wit marmer (voor de hal), nachtglas.
- Speler: WASD, muis, sprint met stamina, bukken (Ctrl/C), zaklamp met vertraging, voetstappen, hoofdbeweging, camerabeving.
- Flikkerende lampen met brom, stroomstoring met knal, maanlicht door ramen en dakramen, volumetrische mist.
- Deur intrappen (3 trappen, stamina, lawaai), gewone deuren openen, deuren op slot met eigen melding, sleutel-id klaar voor mijlpaal 3.
- Geluid: alles berekend bij het opstarten (voetstap, trap, krak, brom, drone, kraak). Galm op een eigen bus. Een bestand in `assets/sounds/<naam>.ogg` vervangt een berekend geluid automatisch.
- `Events.noise` wordt al uitgezonden bij voetstappen, deuren en trappen, zodat docenten in mijlpaal 4 kunnen luisteren.
- Onderzoek in `docs/ONDERZOEK.md`, referentiefoto's in `docs/referentie/`, formaat in `docs/GEBOUW_FORMAAT.md`.

## Volgende (mijlpaal 2)

1. Trappen: `switchback` (bordestrap rond trapgat) en `spiral` (toren) in de bouwer, met gaten in de vloeren erboven.
2. Begane grond, 1e en 2e verdieping invullen: linkervleugel met 001-006, 101-106, 201-206, hal met zuilengang en beelden, aankomst 1e (schilderijvlak) en 2e (beeld, tongewelf).
3. Lokaal-prop `classroom` met digibord en 4 x 4 duotafels.
4. Hal: zwart-witte vloer (`marble`), zuilen op sokkels, beelden (eigen lowpoly), groene deur in tochtportaal.
5. Daarna mijlpaal 3 (sleutels, verstopplekken), 4 (docenten met NavMesh), 5 (oud-rector en de poort), 6 (geluid).

## Volgende

1. De 1e en 2e verdieping verder tekenen (nu alleen trapportalen en de torenkamer van de route).
2. De oud-rector als eindbaas in de hal.
3. Meer sleutels en afgesloten lokalen langs de route.
4. Muziek die oploopt bij gevaar (nu hartslag en drone).

## Open vragen aan de opdrachtgever

- Bedoel je met "wendeltrappen" de grote stenen trap rond het trapgat (foto 03), de torentrap, of allebei?
- Waar ligt de examenzolder: boven welke vleugel, en via welke trap kom je er?
- Een ruwe schets per verdieping (foto van papier is genoeg) maakt de indeling veel beter.

## Bekende problemen en niet getest

- Geluid is gegenereerd en niet beluisterd: het kan te hard, te zacht of te kaal zijn.
- Muisgevoel, sprintduur en de duur van de stroomstoring zijn niet door een mens getest.
- Prestaties alleen getest op deze ontwikkelmachine. Op een zwakke laptop: `volumetric_fog`, `ssao` of `shadows` uitzetten in `data/settings.json`.
- Achter de deur naar het trappenhuis zit nog niets (hij zit op slot).
- Buiten de ramen is het zwart met een blauwe gloed in het glas; er is nog geen buitenkant.
