import * as THREE from "three";
import { G, clampf } from "../engine/core";
import type { Dict } from "../engine/pack";
import { srgb, surfaceUniforms } from "../render/materials";
import { ambientConfig } from "../render/lightmap";
import { lightBoxUniforms, volumeUniforms } from "../render/volumetric";
import type { PostChain } from "../render/post";

/**
 * scripts/world/look.gd: beeldstijl, tijd van de dag en de examenbril op één plek.
 *   style "realistisch": AgX, automatische belichting, SSAO en glow (globale belichting benaderd
 *                        met wat extra omgevingslicht), dynamische resolutie.
 *   style "eng":         lage resolutie met harde pixels, wiebelende hoekpunten, dithering,
 *                        VHS-storing, dichte mist.
 *   time "dag" of "nacht"; bril: alles zwart-wit.
 * De Environment van Godot staat hier in `env` (zelfde namen); de nabewerking (post.ts), de mist
 * (volumetric.ts) en de lichten van three.js krijgen die waarden in apply().
 */

/** Richting waarin een DirectionalLight3D schijnt (zijn -Z) bij rotation_degrees (x, y), volgorde YXZ. */
function lightDir(xDeg: number, yDeg: number): THREE.Vector3 {
  const e = new THREE.Euler(THREE.MathUtils.degToRad(xDeg), THREE.MathUtils.degToRad(yDeg), 0, "YXZ");
  return new THREE.Vector3(0, 0, -1).applyEuler(e).normalize();
}

/** Halve breedte van het schaduwvak van zon en maan (m) en hoe ver de speler mag lopen voor het meeschuift. */
const SHADOW_HALF = 24;
const SHADOW_STEP = 4;

export class Look {
  settings: Dict = {};
  style = "realistisch";
  time = "nacht";
  bril = false;
  /** Pas waar als Mevrouw Kraai je de bril heeft opgezet; daarvoor kun je hem niet op of af zetten. */
  bril_owned = false;
  worklight = false;
  builder: unknown = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  player: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hud: any = null;

  /** Godot: Environment (alleen wat de webversie gebruikt), gezet in apply() */
  env = {
    tonemap_mode: "agx" as "agx" | "filmic",
    tonemap_exposure: 1.15,
    ssao_enabled: true,
    ssao_intensity: 1.6,
    ssao_radius: 1.4,
    ssao_light_affect: 0.15,
    glow_enabled: true,
    glow_intensity: 0.35,
    glow_bloom: 0.02,
    glow_hdr_threshold: 1.0,
    adjustment_saturation: 1.0,
    adjustment_contrast: 1.0,
    background_color: new THREE.Color(0, 0, 0),
    ambient_light_color: new THREE.Color(1, 1, 1),
    ambient_light_energy: 0.05,
    fog_enabled: true,
    fog_light_color: new THREE.Color(0, 0, 0),
    fog_density: 0.02,
    volumetric_fog_enabled: true,
    volumetric_fog_density: 0.015,
    volumetric_fog_length: 40,
    volumetric_fog_albedo: 0.85,
  };
  /** Godot: CameraAttributesPractical.auto_exposure_* */
  cam_attr = { auto_exposure_enabled: true, auto_exposure_scale: 0.35, auto_exposure_speed: 1.2, auto_exposure_min: undefined as number | undefined };

  sun!: THREE.DirectionalLight;
  moon!: THREE.DirectionalLight;
  /** omgevingslicht: overdag de lucht (boven blauw, onder de grond), 's nachts één kleur */
  ambient!: THREE.HemisphereLight;
  private sunDir = lightDir(-38, 150);
  private moonDir = lightDir(-55, 35);
  /** volumetric_fog_energy van zon en maan */
  private sunFog = 1.0;
  private moonFog = 2.0;
  private shadowCenter = new THREE.Vector3(1e9, 0, 0);
  private visRestore: boolean | null = null;
  private visFrame = 0;
  private eyeTmp = new THREE.Vector3();
  private shadowSize = 0;
  private skyTop = srgb([0.36, 0.52, 0.78]);
  private skyHorizon = srgb([0.78, 0.82, 0.86]);
  private groundHorizon = srgb([0.6, 0.6, 0.58]);
  private groundBottom = srgb([0.25, 0.24, 0.22]);

  /** globale belichting benaderd: vulling per lamp en wat er van het omgevingslicht overblijft */
  static GI_FILL = 0.45;
  static GI_AMBIENT = 0.15;
  /** Lichtkaart: net genoeg om 's nachts vormen te zien waar geen lamp of maan komt. */
  static NIGHT_AMBIENT = 0.012;

  constructor() {
    G.look = this;
  }

  setup(p_settings: Dict): void {
    this.settings = p_settings;
    const scene = G.scene;
    this.shadowSize = Number(G.quality?.moonShadow ?? 1024);

    // zon (overdag) en maan (nacht): vallen alleen binnen via ramen en dakramen.
    // Beide met dezelfde schaduwinstelling: wisselen tussen dag en nacht bouwt dan geen shaders opnieuw.
    const dirLight = (name: string, color: number[], energy: number) => {
      const l = new THREE.DirectionalLight(srgb(color), energy * Math.PI);
      l.name = name;
      const sc = l.shadow.camera;
      sc.left = sc.bottom = -SHADOW_HALF;
      sc.right = sc.top = SHADOW_HALF;
      sc.near = 1;
      sc.far = 160;
      l.shadow.bias = -0.0008;
      l.shadow.normalBias = 0.04;
      l.shadow.autoUpdate = false;
      this._shadow_quality(l, G.quality?.softShadows !== false);
      scene.add(l, l.target);
      return l;
    };
    this.sun = dirLight("Sun", [1.0, 0.95, 0.86], 3.0);
    this.moon = dirLight("Moon", [0.55, 0.65, 0.95], Number(p_settings.moon ?? 0.45));
    this.ambient = new THREE.HemisphereLight(0xffffff, 0xffffff, 0);
    this.ambient.name = "Omgevingslicht";
    scene.add(this.ambient);

    // de schaduw van zon en maan volgt de speler; elk beeld de bundel in de mist bijwerken
    G.add({ always: true, process: () => this._process() });
  }

  /** Schaduw van zon of maan volgens shadowSize (0 = geen schaduw). */
  private _shadow_quality(l: THREE.DirectionalLight, soft: boolean): void {
    l.castShadow = this.shadowSize > 0;
    if (l.shadow.map && l.shadow.mapSize.x !== this.shadowSize) {
      l.shadow.map.dispose();
      l.shadow.map = null;
    }
    if (this.shadowSize > 0) l.shadow.mapSize.set(this.shadowSize, this.shadowSize);
    l.shadow.radius = soft ? 1 : 0;
  }

  /** Andere kwaliteit tijdens het spel (src/render/apply_quality.ts): schaduw van zon en maan. */
  set_quality(size: number, soft: boolean): void {
    this.shadowSize = size;
    this._shadow_quality(this.sun, soft);
    this._shadow_quality(this.moon, soft);
    // de volgende _process maakt een nieuwe schaduwkaart rond de speler
    this.shadowCenter.set(1e9, 0, 0);
  }

  /**
   * 3D-resolutie in de enge stijl precies gelijk aan het pixelraster van de nabewerking.
   * Twee net verschillende rasters gaven ongelijke pixels: randen en lampen rafelden tot trapjes.
   */
  _eng_scale(): number {
    const h = innerHeight;
    if (h <= 0) return Number(this.settings.eng_scale ?? 0.3);
    return clampf(Number(this.settings.eng_pixel_h ?? 200) / h, 0.1, 1.0);
  }

  apply(): void {
    const real = this.style === "realistisch";
    const day = this.time === "dag";
    const s = this.settings;
    const env = this.env;
    const vr = !!G.vr?.active;

    if (real) {
      surfaceUniforms.uPsxSnap.value = 0;
      surfaceUniforms.uPsxVertex.value = 0;
    } else {
      surfaceUniforms.uPsxSnap.value = Number(s.eng_texels_per_meter ?? 28);
      // wiebelende hoekpunten rekenen op een raster per scherm; in een bril wiebelt dan elk oog
      // anders, en dat maakt misselijk
      surfaceUniforms.uPsxVertex.value = vr ? 0 : Number(s.eng_vertex_grid ?? 120);
    }

    env.tonemap_mode = real ? "agx" : "filmic";
    env.tonemap_exposure = real ? 1.15 : 1.25;
    env.ssao_enabled = !!(s.ssao ?? true);
    env.ssao_intensity = real ? 1.6 : 2.0;
    // realistisch: bredere schaduw in hoeken en onder meubels
    env.ssao_radius = real ? 1.4 : 1.0;
    env.ssao_light_affect = real ? 0.15 : 0.0;
    env.glow_intensity = real ? 0.35 : 0.4;
    env.glow_bloom = 0.02;
    env.glow_hdr_threshold = real ? 1.0 : 1.4;
    env.adjustment_saturation = 1.0;
    env.adjustment_contrast = real ? 1.0 : 1.1;
    this.cam_attr.auto_exposure_scale = 0.35;
    this.cam_attr.auto_exposure_min = undefined;
    if (real && G.world?.light) {
      // het licht klopt nu zelf: minder bijregelen, zodat donker ook echt donker blijft
      this.cam_attr.auto_exposure_scale = 0.25;
      this.cam_attr.auto_exposure_min = 0.11;
      env.adjustment_contrast = 1.07;
      env.adjustment_saturation = 1.08;
    }
    this.cam_attr.auto_exposure_enabled = real;

    // met de lichtkaart zit de maan al in het licht van elke plek; de zon (alleen om rond te kijken)
    // is dan licht van alle kanten
    const baked = !!G.world?.light;
    this.sun.visible = day && !baked;
    this.moon.visible = !day && !baked;
    let ambEnergy: number;
    if (day) {
      // Godot: omgevingslicht uit de lucht (ProceduralSkyMaterial): boven vooral de blauwe top,
      // onder de donkere grond (ground_curve 0,02: bijna meteen ground_bottom_color)
      ambEnergy = real ? 1.0 : 0.35;
      this.ambient.color.copy(this.skyHorizon).lerp(this.skyTop, 0.7);
      this.ambient.groundColor.copy(this.groundBottom).lerp(this.groundHorizon, 0.15);
      env.background_color.copy(this.skyHorizon);
    } else {
      ambEnergy = Number(s.ambient ?? 0.05) * (real ? 1.0 : 0.6);
      this.ambient.color.copy(srgb([0.45, 0.48, 0.6]));
      this.ambient.groundColor.copy(this.ambient.color);
      env.background_color.setRGB(0, 0, 0);
    }
    if (this.worklight) {
      this.ambient.color.setRGB(1, 1, 1);
      this.ambient.groundColor.setRGB(1, 1, 1);
      ambEnergy = 1.2;
    }
    env.ambient_light_color.copy(this.ambient.color);
    env.ambient_light_energy = ambEnergy;
    // Godot realistisch: SDFGI met occlusie. Binnen komt het omgevingslicht dan grotendeels niet
    // aan, en kaatst het lamplicht terug van muren en vloer. Benaderd: minder omgevingslicht en
    // een schaduwloze vulling per lamp (lightBoxUniforms.uGIFill).
    const gi = real && !!(s.gi ?? true) && !this.worklight;
    lightBoxUniforms.uGIFill.value = gi ? Look.GI_FILL : 0;
    // Godot: omgevingslicht = albedo x kleur x energie (three deelt het nog door pi)
    this.ambient.intensity = ambEnergy * Math.PI * (gi ? Look.GI_AMBIENT : 1);

    const amb = ambientConfig.night;
    if (this.worklight) amb.set(1.1, 1.1, 1.1);
    else if (day) amb.set(0.55, 0.62, 0.72);
    else amb.set(0.45, 0.52, 0.7).multiplyScalar(real ? Look.NIGHT_AMBIENT : Look.NIGHT_AMBIENT * 1.4);

    env.fog_enabled = !this.worklight;
    env.fog_light_color.copy(day ? srgb([0.7, 0.72, 0.75]) : srgb([0.015, 0.015, 0.02]));
    env.fog_density = real ? (day ? 0.002 : 0.02) : day ? 0.02 : 0.05;
    env.volumetric_fog_enabled = !!(s.volumetric_fog ?? true) && !this.worklight;
    env.volumetric_fog_density = real ? (day ? 0.004 : 0.015) : 0.045;
    env.volumetric_fog_length = real ? 40.0 : 18.0;

    // de lucht: overdag de mistkleur (Godot mengt de lucht helemaal naar de mist), 's nachts zwart
    G.scene.background = day ? (env.fog_enabled ? env.fog_light_color.clone() : env.background_color.clone()) : new THREE.Color(0, 0, 0);

    const u = volumeUniforms;
    u.uFogColor.value.copy(env.fog_light_color);
    u.uFogDensity.value = env.fog_enabled ? env.fog_density : 0;
    u.uVolDensity.value = env.volumetric_fog_enabled ? env.volumetric_fog_density : 0;
    u.uVolAlbedo.value = env.volumetric_fog_albedo;
    u.uFogMax.value = env.volumetric_fog_length;
    u.uBw.value = this.bril ? 1 : 0;

    G.world?.reg?.setDaylight(day);

    const post = G.post as PostChain | null;
    if (post) {
      post.styled = true;
      Object.assign(post.env, {
        tonemap: env.tonemap_mode,
        exposure: env.tonemap_exposure,
        auto_exposure: this.cam_attr.auto_exposure_enabled,
        auto_exposure_scale: this.cam_attr.auto_exposure_scale,
        auto_exposure_speed: this.cam_attr.auto_exposure_speed,
        auto_exposure_min: this.cam_attr.auto_exposure_min,
        sky: !day && real && G.world?.light ? this.moonDir.clone().negate() : null,
        glow: env.glow_enabled,
        glow_intensity: env.glow_intensity,
        glow_bloom: env.glow_bloom,
        glow_hdr_threshold: env.glow_hdr_threshold,
        contrast: env.adjustment_contrast,
        saturation: env.adjustment_saturation,
        ssao: env.ssao_enabled,
        ssao_intensity: env.ssao_intensity,
        ssao_radius: env.ssao_radius,
        ssao_light_affect: env.ssao_light_affect,
        // SSAO dempt in Godot alleen het omgevingslicht (en ssao_light_affect van de rest):
        // overdag is dat een groot deel van het licht, 's nachts weinig
        ssao_ambient_share: this.worklight ? 0.9 : day ? 0.6 : 0.25,
      });
      Object.assign(post.params, {
        scary: !real,
        pixel_h: Number(s.eng_pixel_h ?? 200),
        levels: 18.0,
        saturation: real ? 1.0 : 0.95,
        tint: real ? [1, 1, 1] : [1.0, 0.97, 0.92],
        grain: real ? 0.015 : 0.07,
        vignette: real ? 0.25 : 0.45,
        vhs: real ? 0.0 : 1.0,
        bw: this.bril ? 1.0 : 0.0,
      });
      // vignet en korrel van overlay.gdshader: de HUD tekent ze zelf; zonder HUD de nabewerking
      if (this.hud?.set_overlay) {
        this.hud.set_overlay(real ? 0.2 : 0.55, real ? 0.0 : 0.05);
        Object.assign(post.overlay, { vignette: 0, grain: 0 });
      } else Object.assign(post.overlay, { vignette: real ? 0.2 : 0.55, grain: real ? 0.0 : 0.05 });
    }
    if (this.player?.set_style) this.player.set_style(real);
    // nieuw zichtbaar licht: schaduw opnieuw tekenen
    this.shadowCenter.set(1e9, 0, 0);
    this._process();
  }

  /**
   * 3D-resolutie (deel van het scherm). De nabewerking regelt die zelf (dynamisch in de
   * realistische stijl, het pixelraster in de enge); dit is alleen om af te lezen.
   */
  get render_scale(): number {
    const post = G.post as PostChain | null;
    if (this.style !== "realistisch") return this._eng_scale();
    return post ? post.scale : 1;
  }

  /** Het licht dat nu schijnt: zon overdag, maan 's nachts. */
  dir_light(): THREE.DirectionalLight {
    return this.time === "dag" ? this.sun : this.moon;
  }

  /** Elk beeld: schaduwvak van zon of maan naar de speler (in stappen) en de bundel in de mist. */
  _process(): void {
    const l = this.dir_light();
    const day = this.time === "dag";
    const dir = day ? this.sunDir : this.moonDir;
    // wereldpositie: de camera hangt aan het hoofd van de speler (position is lokaal)
    const eye = G.camera ? G.camera.getWorldPosition(this.eyeTmp) : null;
    // het beeld na een nieuwe schaduwkaart: de zichtbaarheid per vak (PVS) weer aan
    if (this.visRestore !== null && G.renderer.info.render.frame !== this.visFrame) {
      if (G.vis) G.vis.enabled = this.visRestore;
      this.visRestore = null;
    }
    if (eye && this.shadowSize > 0 && this.shadowCenter.distanceToSquared(eye) > SHADOW_STEP * SHADOW_STEP) {
      // naar een raster van schaduwtexels afronden, anders kruipen de randen
      const step = (SHADOW_HALF * 2) / this.shadowSize;
      this.shadowCenter.set(Math.round(eye.x / step) * step, Math.round(eye.y / SHADOW_STEP) * SHADOW_STEP, Math.round(eye.z / step) * step);
      l.target.position.copy(this.shadowCenter);
      l.position.copy(this.shadowCenter).addScaledVector(dir, -80);
      l.target.updateMatrixWorld();
      l.updateMatrixWorld();
      l.shadow.needsUpdate = true;
      // de schaduwkaart ziet ook wat de speler niet ziet (daken, verdiepingen erboven): één beeld
      // zonder de zichtbaarheid per vak, anders valt de zon dwars door verborgen plafonds
      if (G.vis) {
        if (this.visRestore === null) this.visRestore = G.vis.enabled;
        G.vis.enabled = false;
        this.visFrame = G.renderer.info.render.frame;
      }
    } else if (this.shadowSize <= 0) {
      l.target.position.set(0, 0, 0);
      l.position.copy(dir).multiplyScalar(-80);
    }
    const u = volumeUniforms;
    if (l.castShadow && l.visible && l.shadow.map) {
      u.uMoonShadow.value = l.shadow.map.texture;
      u.uMoonShadowMat.value.copy(l.shadow.matrix);
      u.uMoonOn.value = 1;
      u.uMoonDir.value.copy(dir);
      // kleur (lineair) x energie x volumetric_fog_energy
      u.uMoonCol.value.set(l.color.r, l.color.g, l.color.b).multiplyScalar((l.intensity / Math.PI) * (day ? this.sunFog : this.moonFog));
    } else {
      u.uMoonOn.value = 0;
    }
  }
}
