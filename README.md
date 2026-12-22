# Haganum's Horrors

Intern prototype van een first-person horrorspel in een oud schoolgebouw. Niet openbaar delen.

## Het spel

Je zit op een stoel op de examenzolder en wordt wakker, in kleur. De deuren zitten op slot. Trap de zolderdeur in (de bolletjes tonen hoe ver je bent). Kort daarna valt het licht uit; alleen de groene nooduitgangbordjes blijven zwak branden. Neem de wenteltrap, de grote deur en de trappen naar beneden. Zoek vier sleutels, één per verdieping (kelder, begane grond, 1e, 2e; elke ronde op een andere plek): de hoofdingang en de kelderdeuren naar de binnenplaats gaan pas open als je ze alle vier hebt. Buiten ben je pas ontsnapt als je door de poort of de straat op gaat. Na de stroomstoring loopt de tijd: een klok slaat en zegt hoe lang nog. Na 20 minuten (`gate_closes_after` in `data/settings.json`, in seconden) draaien de hekken in de poort dicht, en ben je dan nog niet buiten, dan komt het monster je halen.

Er lopen geen docenten meer rond: je bent alleen met het monster.

**Hoe het monster je vindt.** Het weet niet waar je bent; het ziet en hoort je. Zien: met je lamp aan van veel verder (16 m, zonder licht ongeveer 7 m), gebukt of liggend slechter. Schijn je het aan, dan merkt het dat ook als het de andere kant op kijkt. Horen: lopen, rennen (hard), landen na een sprong, deuren, een wekker, de radar. Tijdens een jacht volgt het je op het gehoor, ook om een hoek.

**Verstoppertje.** De Nablijver is een leerling die nooit naar huis mocht. Soms staat er in een gang of lokaal een kind in een oud schooluniform, met het gezicht naar de muur, fluisterend tot tien te tellen. Loop er in het donker met een boog omheen, gebukt en stil. Schijn je erop, hoort het je of kom je te dichtbij, dan vouwt het zich open: dat duurt bijna drie seconden, en dat is je voorsprong. Bij tien doet het dat ook vanzelf. Soms staat het alleen maar aan het eind van een lange gang, en is het weg als je wegkijkt.

**Nabootsen.** Hoor je een kind dat "hallo?" roept, een sleutelbos of een piepende deur, dan is het het monster. Soms zet het een tijdje een stap na elke stap van jou, en nog twee als jij stilstaat. En soms wordt het ineens stil, ook je hartslag, terwijl het juist dichtbij is.

**Deuren.** Het monster opent zelf alleen deuren tussen gangen, hallen en trappenhuizen. Een dichte deur naar een lokaal of kamer laat het dicht: het blijft er even voor staan snuiven en luisteren. Maak je dan geluid achter die deur, of zit het je achterna, dan ramt het hem open. Laat je een deur open staan, dan kan het gewoon naar binnen.

**Kasten.** Het monster ziet niet in een kast, maar hoort het als er geluid uit komt (schuifelen, een blikje, het piepen van de radar) en duwt hem dan langzaam open; tot die tijd kun je er nog uit. Het allerkleinste geluid hoort het niet. Zit je een tijdje in een kast, dan komt het soms langs en snuift wat rond. Gluren (Q of rechtermuisknop) zet de deur op een kier: staat het monster vlak voor de kast en kijkt het ernaar, dan kan het je oog zien, met je lamp aan veel sneller en van verder. Licht aan in een dichte kast schijnt door de spleten.

**Geluid.** Je hoort je eigen hart en adem. Al vanaf ongeveer 45 m, voordat je het monster kunt horen, begint je hart zacht te bonzen; hoe dichterbij, hoe sneller en harder, en je adem gaat haperen en hijgen. Het monster zelf hoor je pas van ongeveer 35 m: eerst dof gerommel en zware stappen, dan ademhaling en grommen, vlakbij natte klikken en raspende adem, en een gil als het je ziet. Na rennen hijg je ook. Sommige ramen staan open: daar hoor je regen en wind. Lampen springen soms even aan of uit.

In het gebouw liggen elke ronde op andere plekken hulpmiddelen: een radar (toont het monster; het monster hoort het piepen, ook in een kast), wekkers om te gooien (als hij afgaat komt het monster kijken), energiedrank (een tijd rennen zonder moe te worden) en een zaklamp (die kan niemand afpakken). Een labjas uit scheikundelokaal 109 maakt je minder opvallend. In schaaklokaal 006 staat een schaakpartij op het digibord. De Nablijver (een monster) zwerft rond; aan het geluid hoor je meestal hoe dichtbij hij is. Met de loper of een passende sleutel doe je deuren op slot (L).

## Starten

- Dubbelklik `Start.bat` om te spelen.
- Dubbelklik `Verkennen.bat` (of kies **Gebouw verkennen** op het titelscherm) om door het gebouw te lopen zonder monster: het licht blijft aan, je hebt alle sleutels, F3 vliegt.
- Dubbelklik `Editor.bat` om het project in Godot te openen. Daar start **F5** het spel.
- Godot 4.7.2 zit in `tools/godot/`; installeren is niet nodig.

## Speelbare versie en website

Dubbelklik `Exporteren.bat`. Dat maakt:

- `export/windows/HaganumsHorrors.exe`: het spel zoals het nu is, in volle kwaliteit, zonder internet. Kopieer of zip het bestand; er hoeft niets bij.
- `export/web/`: een website. Zet de hele map op een webserver (bijvoorbeeld GitHub Pages, Netlify of Vercel) en open `index.html`. In de browser gebruikt Godot de eenvoudigere renderer: geen volumetrische mist, geen lichtweerkaatsing en eenvoudigere schaduwen. Eenmaal geladen werkt de site ook offline (hij installeert zich als app). Lokaal testen kan niet door `index.html` dubbel te klikken; dubbelklik daarvoor `Webtest.bat` (start een klein servertje en opent je browser). Het eerste keer laden duurt even (ongeveer 140 MB).

De website is licht gemaakt voor zwakke computers (ook chromebooks): geen fototextures (de muren krijgen hun berekende patroon), geluid als OGG, geen schaduwen en geen mist, lampen ver weg uit, en geen extra pixels op schermen met een hoge pixeldichtheid. Over het netwerk is hij ongeveer 15 MB. Op Vercel zetten: `cd export/web` en `npx vercel deploy --prod` (de map bevat al een `vercel.json`).

Daarvoor moeten de Godot-exportbestanden (export templates 4.7.2) geïnstalleerd zijn in `%APPDATA%\Godot\export_templates.7.2.stable`.

## Webversie (three.js, om te vergelijken)

In `web/` staat een tweede versie die rechtstreeks in de browser draait (ook op chromebook en
in de browser van de Quest, zonder pc). Hij leest dezelfde `data/building.json` en laat het
Godot-spel ongemoeid. Dubbelklik `Webversie.bat` (nodig: Node.js en Python 3). Wat er wel en
niet in zit: `web/README.md`.

## VR (Meta Quest 3)

Het spel is ook in VR te spelen, via de pc: Meta Quest 3 (of een andere pc-VR-bril) met Quest Link, Air Link, Steam Link of Virtual Desktop. Het spel zelf is hetzelfde; je kijkt met de bril, loopt met de linker stick, houdt je telefoon (zaklamp) in je linkerhand, wijst met rechts naar deuren en sleutels en hebt de radar om je pols. Menu's hangen als scherm in de ruimte.

- `Exporteren.bat` maakt ook `export/windows-vr/HaganumsHorrorsVR.exe` (met `LEESMIJ.txt` voor spelers).
- `Start-VR.bat` start het spel in VR vanuit het project.
- Installeren, verbinden, Steam en besturing: `docs/VR_INSTALLEREN.md`.

## Besturing

Het spel start met het titelscherm "Haganum's Horrors": Spelen, Gebouw verkennen, Instellingen (muisgevoeligheid, stijl, volume), Besturing, Afsluiten. Instellingen worden bewaard in `user://instellingen.json`.

| toets | actie |
|---|---|
| WASD + muis | lopen en kijken |
| Shift | rennen (kost stamina) |
| Ctrl of C | bukken (vasthouden) |
| Z of X | liggen of weer opstaan: heel laag, heel traag, bijna geruisloos; je past onder tafels en wordt slecht gezien (onder een tafel nog slechter) |
| Spatie | springen (landen maakt geluid); in de sprong klim je over een stoel of bank |
| F | zaklamp van je telefoon, of de gevonden zaklamp (even breed, maar schijnt veel verder) |
| 1 | radar aan of uit |
| 2 | wekker gooien |
| 3 | energiedrank |
| E | deur openen of intrappen, sleutel oppakken, in of uit een kast kruipen, labjas aantrekken, digibord gebruiken, op een stoel gaan zitten of opstaan (opstaan kan ook met WASD) |
| L | deur op slot of van het slot, met de sleutel van die deur of de loper (ligt in een lokaal op de 1e of 2e). Het monster ramt hem na een paar seconden eruit |
| G | examenbril af of op, zodra je hem hebt (zonder bril zie je kleur) |
| Esc | pauzemenu (Verder, Besturing, Naar titelscherm) |
| R | opnieuw beginnen (zonder titelscherm) |

**Benoembord.** In lokaal 103 (Grieks, Xenophon, Anabasis 1.1.1-2) en 104 (Latijn, Caesar, De Bello Gallico 1.1) staat een tekst op het digibord die je zelf benoemt in de schoolnotatie. Kijk naar het bord en druk E: het bord komt groot in beeld en je tekent met de muis. In de kolom links kies je een kleur (nominativus blauw, genitivus oranje, dativus geel, accusativus groen, ablativus roze, vocativus paars, of bruin), marker (brede stift over het woord) of pen (dunne streep), en blader je met de pijlen; "Wis pagina" wist alleen de pagina die je ziet. Sneltoetsen: 1 tot 7 kleur, M marker, P pen, pijltjes of muiswiel bladeren. Esc of E stopt. Wat je tekent blijft per pagina staan en is ook in het lokaal op het bord te zien. Het spel loopt intussen door. In VR teken je met de wijsstraal en de trekker; de trekker naast het bord stopt.

**Zitten.** Kijk naar een stoel (lokalen, mediatheek, kantine, aula, lerarenkamer) en druk E. Je kijkt op zithoogte naar de tafel en het bord en kunt rondkijken; WASD of E en je staat op naast de stoel.

Testtoetsen: F1 debug, F2 gebouw herladen, F3 vliegen, F4 realistisch of eng, F5 werklicht, F6 dag of nacht, G examenbril (zwart-wit).

`Stijltest.bat` start een testgebouw (gang, lokaal, examenzolder) om de twee stijlen te vergelijken.

## Plattegrond tekenen

Dubbelklik `Plattegrond.bat`. De editor opent in je browser op http://127.0.0.1:8765/ en schrijft elke wijziging meteen naar `data/building.json`. Staat het spel open, dan bouwt het het gebouw vanzelf opnieuw op.

- Sleep een lokaal, gang, hal, trappenhuis, deur, raam, lamp, trap, beeld, sleutel, verstopplek, notitie of startpunt van links op het vel.
- Sleep om te verplaatsen, trek aan de hoekjes om de maat te veranderen. Deuren en ramen springen vanzelf op de dichtstbijzijnde muur en houden afstand van elkaar; liggen ze toch over elkaar, dan worden ze rood.
- Rechts pas je alles aan: nummer, naam, vak, bordmuur, maten, plafondhoogte, materiaal, en bij een deur de soort (deur, dubbel of opening), scharnier, draairichting, slot en sleutel. "Deur ernaast" zet een tweede deur direct naast de eerste.
- Shift+klik of Shift+slepen kiest meer dingen tegelijk. Ctrl+D kopieert, pijltjes schuiven (met Shift een meter), G zet het raster aan of uit, M toont alle maten, Ctrl+F zoekt een lokaal.
- Een hele verdieping kopieer je met de knop rechts als er niets gekozen is.
- Met de fotoknop bovenin leg je een foto van een schets onder een verdieping. Met "IJken" klik je twee punten aan en vul je de echte afstand in, dan staat de schets op schaal.
- Ctrl+Z maakt ongedaan. Elke minuut wordt een reservekopie bewaard in `data/.backup/`.

Python 3 is nodig voor het servertje.

## Geluiden beluisteren

Dubbelklik `Geluiden.bat`: alle geluidsbestanden van het spel op een pagina in je browser.

De muziek komt uit `tools/make_music.py` (vereist numpy): drie stereolussen (rust, spanning, jacht) die in het spel meemengen met de dreiging. De rust is zacht en vlak, zonder melodie. Geluiden van het monster en de hulpmiddelen komen uit `tools/make_sounds.py`; hartslag, ademhaling, het snuiven van het monster, regen, wind en druppels uit `tools/make_spanning.py`. De kinderstem is een synthetische stem die hoger is gestemd (`tools/make_nablijver_stem.py`); er is geen kind opgenomen.

## Snel aanpassen

Het gebouw staat in `data/building.json` (uitleg in `docs/GEBOUW_FORMAAT.md`). Pas het aan, ga terug naar het spel en druk op **F2**: binnen een seconde staat het nieuwe gebouw er, op de plek waar je stond. Instellingen staan in `data/settings.json`, personages in `data/characters.json`.

Voortgang, aannames en open vragen: `STATE.md`.
