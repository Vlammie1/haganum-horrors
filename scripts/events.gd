extends Node
## Globale gebeurtenissen. Vijanden (mijlpaal 4) luisteren naar `noise`.

## Geluid in de wereld. loudness is ongeveer de straal in meters waarop een docent het hoort.
signal noise(position: Vector3, loudness: float)
## Het piepje van de radar. Alleen het monster hoort het (het reageert op de radar).
signal radar_ping(position: Vector3, loudness: float)
## De speler zet een stap op deze ondergrond (een geluidsbank van Sfx). Het monster bootst hem na.
signal player_step(bank: String)
## Een wekker gaat af: het monster komt erop af, waar het ook is (Teacher.lure).
signal lure(position: Vector3)
## Korte tekst in beeld.
signal message(text: String, duration: float)
## Alle lampen met groep "blackout" vallen uit.
signal blackout()
## De speler is door een uitgang naar buiten.
signal escaped()
## Een docent pakt de speler: punishment "phone", "homework", "catch" of "kill".
signal caught(teacher_name: String, punishment: String)


func say(text: String, duration := 3.5) -> void:
	message.emit(text, duration)


func make_noise(pos: Vector3, loudness: float) -> void:
	noise.emit(pos, loudness)
