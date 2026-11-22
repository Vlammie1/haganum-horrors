// Dezelfde bestanden als het Godot-spel: één bron voor het gebouw.
import buildingJson from "../../data/building.json";
import materialsJson from "../../data/materials.json";
import settingsJson from "../../data/settings.json";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Dict = Record<string, any>;

export const building = buildingJson as Dict;
export const materialLibrary = materialsJson as Dict;
export const settings = settingsJson as Dict;

export const num = (v: unknown, fallback: number): number => (typeof v === "number" && isFinite(v) ? v : fallback);
export const str = (v: unknown, fallback: string): string => (typeof v === "string" ? v : fallback);
