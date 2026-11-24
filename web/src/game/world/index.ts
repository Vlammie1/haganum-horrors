import { G } from "../../engine/core";
import type { DynBox } from "../../engine/physics";
import type { ObjInstance } from "../../engine/world";
import { AlarmClock } from "./alarm_clock";
import { AnnotateBoard } from "./annotate_board";
import { ChessDisplay } from "./chess_display";
import { get_nodes_in_group } from "./common";
import { CourtyardGate } from "./courtyard_gate";
import { Door } from "./door";
import { LabCoat } from "./furnish_labcoat";
import { HideSpot } from "./hide_spot";
import { OpenWindow } from "./open_window";
import { PhonePickup } from "./phone_pickup";
import { Pickup } from "./pickup";
import { SeatSet } from "./seat";
import { ToolPickup } from "./tool_pickup";

/**
 * De vertalingen van alle objecten met spellogica uit world.pack (door.gd, hide_spot.gd,
 * pickup.gd, open_window.gd, ...). Elke vertaling komt in inst.root.userData.port, zodat G.ref(...) uit
 * G.extra (builder.doors, builder.hides, builder.pickups, builder.gate) de vertaling geeft, en
 * de botsdozen van het object wijzen ernaar (DynBox.owner), zodat de kijkstraal van de speler
 * get_prompt en interact vindt.
 *
 * Objecten die tijdens het spel ontstaan: Pickup.spawn, ToolPickup.spawn, PhonePickup.spawn,
 * AlarmClock.spawn. Godot-groepen: get_nodes_in_group("tool_pickup"), "phone_pickup",
 * "zitplekken", "benoemborden", "alarm_clock", "debris".
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const MAKERS: Record<string, (inst: ObjInstance) => any> = {
  "door.gd": (i) => new Door(i),
  "hide_spot.gd": (i) => new HideSpot(i),
  "pickup.gd": (i) => new Pickup(i),
  "furnish_labcoat.gd": (i) => new LabCoat(i),
  "courtyard_gate.gd": (i) => new CourtyardGate(i),
  "seat.gd": (i) => new SeatSet(i),
  "chess_display.gd": (i) => new ChessDisplay(i),
  "annotate_board.gd": (i) => new AnnotateBoard(i),
  "open_window.gd": (i) => new OpenWindow(i),
  // tijdens het spel gemaakt, maar mochten ze ooit in de export staan: dan als bij Godot
  "tool_pickup.gd": () => null,
  "phone_pickup.gd": () => null,
  "alarm_clock.gd": () => null,
};

export function create_world_objects(): void {
  for (const inst of G.world.objects) {
    // al gemaakt (twee keer aanroepen mag)
    if (inst.root.userData.port) continue;
    const make = MAKERS[inst.script];
    if (!make) continue;
    const port = make(inst);
    if (!port) continue;
    inst.root.userData.port = port;
    // alle botsdozen van het object horen bij de vertaling
    for (const n of inst.nodes) {
      const b = n.userData.box as DynBox | undefined;
      if (b) b.owner = port;
    }
  }
}

/** Alle vertalingen met een bepaald script (bijv. "door.gd"). */
export function ports(script: string): any[] {
  return G.objects(script).map((o) => o.root.userData.port).filter(Boolean);
}

export { AlarmClock, AnnotateBoard, ChessDisplay, CourtyardGate, Door, HideSpot, LabCoat, OpenWindow, PhonePickup, Pickup, SeatSet, ToolPickup, get_nodes_in_group };
