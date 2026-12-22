import * as THREE from "three";
import { G } from "../engine/core";
import { UiKit } from "../ui/ui_kit";
import { loadTextureArrays, surfaceUniforms } from "./materials";
import { QUALITIES, QUALITY_ORDER, withLightmap, type Quality } from "./quality";
import { bakedConfig } from "./lightmap";
import { renderConfig, volumeDefines } from "./volumetric";
import { warmUp } from "./warm";

/**
 * Kwaliteit wisselen tijdens het spel (pauzemenu, F7). Lampen, schaduw, mist en reliëf horen bij
 * de shaders, dus die compileren opnieuw; dat gebeurt hier meteen (warmUp), achter de melding
 * "Beeld aanpassen", en niet later midden in het spel. De keuze blijft bewaard (instellingen).
 */

let texturesLoading = false;

/** Textures laden als de kwaliteit ze wil en ze er nog niet zijn (bij "laag" laden ze niet). */
export function loadTexturesFor(q: Quality): void {
  if (!q.textures || texturesLoading || !G.world) return;
  texturesLoading = true;
  void loadTextureArrays(G.world.reg, () => undefined);
}

export function nextQuality(name: string, dir = 1): string {
  const i = QUALITY_ORDER.indexOf(name);
  return QUALITY_ORDER[(Math.max(0, i) + dir + QUALITY_ORDER.length) % QUALITY_ORDER.length];
}

let busy: Promise<void> | null = null;

export async function applyQuality(name: string): Promise<void> {
  let q = QUALITIES[name];
  if (q && G.world?.light) q = withLightmap(q);
  if (!q || G.quality?.name === name) return;
  // twee keer snel achter elkaar: eerst de vorige afmaken
  while (busy) await busy;
  busy = (async () => {
    G.quality = q;
    renderConfig.poolSize = q.pool;
    renderConfig.fogLamps = q.fogLamps;
    volumeDefines.VOL_STEPS = q.volSteps;
    volumeDefines.VOL_SHADOW = q.volShadow;
    volumeDefines.HH_BUMP = q.bump ? 1 : 0;
    volumeDefines.HH_FINE = q.fine ? 1 : 0;
    for (const t of [surfaceUniforms.uTexAlbedo.value, surfaceUniforms.uTexNormal.value]) {
      t.anisotropy = q.fine ? 4 : 1;
      if (surfaceUniforms.uTexReady.value) t.needsUpdate = true;
    }
    bakedConfig.spec = q.glans;
    for (const m of [G.world.surface, G.world.surface2]) if ("HH_BUMP" in (m.defines ?? {})) Object.assign(m.defines!, { HH_BUMP: volumeDefines.HH_BUMP, HH_FINE: volumeDefines.HH_FINE });
    G.post.setQuality(q);
    G.lamps.resize(q.pool, q.lampShadows, q.lampShadowSize, q.softShadows);
    G.player?.flashlight?.set_quality?.(q.flashShadowSize, q.softShadows);
    G.look?.set_quality?.(q.moonShadow, q.softShadows);
    loadTexturesFor(q);
    G.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => (x.needsUpdate = true));
      else if (m) m.needsUpdate = true;
    });
    const prefs = UiKit.load_prefs();
    prefs.quality = name;
    UiKit.save_prefs(prefs);
    await warmUp(G.renderer, G.scene, G.camera, G.post, G.vis);
  })();
  try {
    await busy;
  } finally {
    busy = null;
  }
}
