import * as THREE from "three";
import { BuildingBuilder, LampDef, SignDef, Rng } from "../build/builder";
import { Dict } from "../data";
import { MAX_FOG_LAMPS, lightBoxUniforms, renderConfig, volumeUniforms } from "./volumetric";
import { withVolume } from "./materials";

/**
 * Lampen. Het gebouw heeft honderden lampen, maar de GPU rekent er maar een paar per pixel:
 * een vaste "pool" van echte lichtbronnen springt steeds naar de lampen die er het meest toe
 * doen (dichtbij, fel). Elke lamp schijnt alleen in zijn eigen ruimte (een doos in de shader),
 * zodat er geen licht door muren lekt; daar zijn geen schaduwkaarten voor nodig.
 * De rest van de lampen is alleen hun gloeiende armatuur (één InstancedMesh per soort).
 */
export interface Lamp extends LampDef {
  id: number;
  box: THREE.Box3;
  lit: number; // 0..1 nu
  dead: boolean;
  flickerT: number;
  glowIndex: number;
  glowMesh: THREE.InstancedMesh | null;
  sign?: boolean;
}

const FIXTURE_GLOW: Record<string, THREE.BufferGeometry> = {
  dome: new THREE.CylinderGeometry(0.17, 0.17, 0.02, 16).translate(0, -0.16, 0),
  tube: new THREE.BoxGeometry(1.2, 0.04, 0.08).translate(0, -0.06, 0),
  globe: new THREE.SphereGeometry(0.2, 16, 10),
  bulb: new THREE.SphereGeometry(0.05, 8, 6),
  sign: new THREE.PlaneGeometry(0.34, 0.12),
};
const FIXTURE_HOUSING: Record<string, THREE.BufferGeometry> = {
  dome: new THREE.CylinderGeometry(0.05, 0.2, 0.18, 16, 1, true).translate(0, -0.07, 0),
  tube: new THREE.BoxGeometry(1.26, 0.06, 0.16),
  globe: new THREE.CylinderGeometry(0.03, 0.03, 0.12, 6).translate(0, 0.24, 0),
  bulb: new THREE.CylinderGeometry(0.02, 0.02, 0.06, 6).translate(0, 0.06, 0),
};

export class LampSystem {
  lamps: Lamp[] = [];
  pool: THREE.PointLight[] = [];
  group = new THREE.Group();
  glowMeshes: THREE.InstancedMesh[] = [];
  blackout = false;
  /** vlak voor de stroomstoring: alle lampen van de groep "blackout" flikkeren */
  surge = false;
  private assigned: (Lamp | null)[] = [];
  private timer = 0;
  private tmpColor = new THREE.Color();

  constructor(builder: BuildingBuilder, private poolSize: number, private shadowSlots: number, shadowSize: number) {
    this.group.name = "lampen";
    let id = 0;
    const rooms = new Map<string, Dict[]>();
    for (const l of builder.levels) rooms.set(String(l.id), l.rooms || []);
    const boxFor = (p: THREE.Vector3): THREE.Box3 => {
      // de ruimte (op de verdieping waar de lamp hangt) waar de lamp in zit, iets ruimer
      for (const l of builder.levels) {
        const e = Number(l.elevation || 0);
        if (p.y < e - 0.2 || p.y > e + 9) continue;
        for (const r of l.rooms || []) {
          const rc = r.rect || [0, 0, 0, 0];
          const h = Number(r.height ?? l.height ?? 3.6);
          if (p.y > e + h + 1.5) continue;
          if (BuildingBuilder.inRect(rc, p.x, p.z)) {
            return new THREE.Box3(new THREE.Vector3(rc[0] - 0.3, e - 0.3, rc[1] - 0.3), new THREE.Vector3(rc[0] + rc[2] + 0.3, e + h + 0.6, rc[1] + rc[3] + 0.3));
          }
        }
      }
      return new THREE.Box3(p.clone().subScalar(8), p.clone().addScalar(8));
    };
    for (const def of builder.lamps) {
      this.lamps.push({ ...def, id: id++, box: boxFor(def.pos), lit: def.state === "dead" ? 0 : 1, dead: def.state === "dead", flickerT: Math.random() * 5, glowIndex: -1, glowMesh: null });
    }
    for (const s of builder.signs) this.addSign(s, boxFor(s.pos.clone().addScaledVector(s.normal, 0.5)), id++);
    this.buildFixtures();
    for (let i = 0; i < poolSize; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 8, 2);
      pl.castShadow = i < shadowSlots;
      if (pl.castShadow) {
        pl.shadow.mapSize.set(shadowSize, shadowSize);
        pl.shadow.bias = -0.002;
        pl.shadow.normalBias = 0.03;
        pl.shadow.camera.near = 0.1;
      }
      this.pool.push(pl);
      this.group.add(pl);
      this.assigned.push(null);
      lightBoxUniforms.uLightBoxMin.value.push(new THREE.Vector3(-1e5, -1e5, -1e5));
      lightBoxUniforms.uLightBoxMax.value.push(new THREE.Vector3(1e5, 1e5, 1e5));
    }
  }

  private addSign(s: SignDef, box: THREE.Box3, id: number): void {
    this.lamps.push({
      pos: s.pos.clone().addScaledVector(s.normal, 0.25).setY(s.pos.y - 0.1), fixture: "sign", state: s.works ? "on" : "dead", group: "",
      color: new THREE.Color(0.35, 1.0, 0.55), energy: 0.16, range: 2.6, rot: Math.atan2(s.normal.x, s.normal.z), hang: 0, shadow: false,
      id, box, lit: s.works ? 1 : 0, dead: !s.works, flickerT: 0, glowIndex: -1, glowMesh: null, sign: true,
    });
    (this.lamps[this.lamps.length - 1] as Lamp & { face: THREE.Vector3 }).face = s.pos.clone().addScaledVector(s.normal, 0.006);
  }

  private buildFixtures(): void {
    const byType = new Map<string, Lamp[]>();
    for (const l of this.lamps) {
      const k = FIXTURE_GLOW[l.fixture] ? l.fixture : "bulb";
      if (!byType.has(k)) byType.set(k, []);
      byType.get(k)!.push(l);
    }
    const housingMat = withVolume(new THREE.MeshStandardMaterial({ color: 0x2c3a33, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }), "armatuur");
    const cordMat = withVolume(new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }), "snoer");
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (const [type, list] of byType) {
      const glowMat = withVolume(new THREE.MeshBasicMaterial({ color: 0xffffff, side: type === "sign" ? THREE.FrontSide : THREE.DoubleSide }), "gloed");
      const glow = new THREE.InstancedMesh(FIXTURE_GLOW[type], glowMat, list.length);
      glow.name = "gloed_" + type;
      const housing = FIXTURE_HOUSING[type] ? new THREE.InstancedMesh(FIXTURE_HOUSING[type], housingMat, list.length) : null;
      const cords = type === "dome" || type === "bulb" ? new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 1, 0.012).translate(0, 0.5, 0), cordMat, list.length) : null;
      list.forEach((l, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), type === "sign" ? l.rot : (l.rot * Math.PI) / 180);
        const p = type === "sign" ? (l as Lamp & { face: THREE.Vector3 }).face : l.pos;
        m4.compose(p, q, new THREE.Vector3(1, 1, 1));
        glow.setMatrixAt(i, m4);
        housing?.setMatrixAt(i, m4);
        if (cords) {
          m4.compose(l.pos.clone().setY(l.pos.y + 0.02), q, new THREE.Vector3(1, Math.max(0.01, l.hang), 1));
          cords.setMatrixAt(i, m4);
        }
        l.glowIndex = i;
        l.glowMesh = glow;
      });
      glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      for (const im of [glow, housing, cords]) {
        if (!im) continue;
        im.computeBoundingSphere();
        im.frustumCulled = false;
        im.castShadow = false;
        this.group.add(im);
      }
      this.glowMeshes.push(glow);
    }
    for (const l of this.lamps) this.writeGlow(l);
  }

  private writeGlow(l: Lamp): void {
    if (!l.glowMesh) return;
    const k = l.sign ? 1.6 : 2.5;
    this.tmpColor.copy(l.color).multiplyScalar(0.04 + l.lit * k * l.energy);
    if (l.sign && l.dead) this.tmpColor.setRGB(0.05, 0.08, 0.06);
    l.glowMesh.setColorAt(l.glowIndex, this.tmpColor);
    l.glowMesh.instanceColor!.needsUpdate = true;
  }

  setBlackout(on: boolean): void {
    this.blackout = on;
    for (const l of this.lamps) {
      if (l.group !== "blackout") continue;
      l.dead = on || l.state === "dead";
      if (on) l.lit = 0;
      else l.lit = l.dead ? 0 : 1;
      this.writeGlow(l);
    }
  }

  /** Flikkeren, en de pool naar de lampen die er nu het meest toe doen. */
  update(dt: number, eye: THREE.Vector3, t: number): void {
    for (const l of this.lamps) {
      if (l.dead || (l.state !== "flicker" && !(this.surge && l.group === "blackout"))) continue;
      l.flickerT -= dt;
      if (l.flickerT <= 0) {
        const rng = new Rng(Math.floor(t * 1000) + l.id);
        const off = l.lit > 0.5;
        l.lit = off ? (rng.next() < 0.6 ? 0.05 : 0.4) : 1;
        l.flickerT = off ? 0.04 + rng.next() * 0.25 : 0.3 + rng.next() * 3.5;
        this.writeGlow(l);
      }
    }
    this.timer -= dt;
    if (this.timer > 0) {
      this.applyPool();
      return;
    }
    this.timer = 0.15;
    const cand: [number, Lamp][] = [];
    for (const l of this.lamps) {
      if (l.dead || l.lit <= 0.01) continue;
      const d2 = l.pos.distanceToSquared(eye);
      if (d2 > 26 * 26) continue;
      // bonus als je zelf in de ruimte van de lamp staat
      const inside = l.box.containsPoint(eye) ? 4 : 1;
      cand.push([(l.energy * inside * (l.sign ? 0.5 : 1)) / (1 + d2), l]);
    }
    cand.sort((a, b) => b[0] - a[0]);
    const picks = cand.slice(0, Math.max(this.poolSize, MAX_FOG_LAMPS)).map((c) => c[1]);
    // schaduwplekken voor de lampen die het dichtst bij zijn (niet de bordjes)
    const pool = picks.slice(0, this.poolSize);
    const shadowFirst = [...pool.filter((l) => !l.sign && l.shadow).slice(0, this.shadowSlots)];
    const rest = pool.filter((l) => !shadowFirst.includes(l));
    const ordered: (Lamp | null)[] = [];
    for (let i = 0; i < this.shadowSlots; i++) ordered.push(shadowFirst[i] || null);
    for (const l of rest) ordered.push(l);
    while (ordered.length < this.poolSize) ordered.push(null);
    // houd lampen op hun plek als ze al een plek hadden (minder springen)
    this.assigned = ordered.slice(0, this.poolSize);
    // mist: de belangrijkste lampen, afgesneden aan hun ruimte
    const fog = picks.filter((l) => !l.sign).slice(0, renderConfig.fogLamps);
    volumeUniforms.uLampCount.value = fog.length;
    fog.forEach((l, i) => {
      volumeUniforms.uLampPos.value[i].set(l.pos.x, l.pos.y - 0.2, l.pos.z, l.range);
      volumeUniforms.uLampBoxMin.value[i].copy(l.box.min);
      volumeUniforms.uLampBoxMax.value[i].copy(l.box.max);
    });
    this.fogLamps = fog;
    this.applyPool();
  }

  private fogLamps: Lamp[] = [];

  private applyPool(): void {
    this.pool.forEach((pl, i) => {
      const l = this.assigned[i];
      if (!l) {
        pl.intensity = 0;
        lightBoxUniforms.uLightBoxMin.value[i].set(1e5, 1e5, 1e5);
        lightBoxUniforms.uLightBoxMax.value[i].set(-1e5, -1e5, -1e5);
        return;
      }
      pl.position.copy(l.pos).setY(l.pos.y - (l.fixture === "dome" ? 0.2 : 0.1));
      pl.color.copy(l.color);
      pl.intensity = l.sign ? l.lit * 0.6 : l.lit * l.energy * 4.5;
      pl.distance = l.range * (l.sign ? 1.2 : 1.6);
      lightBoxUniforms.uLightBoxMin.value[i].copy(l.box.min);
      lightBoxUniforms.uLightBoxMax.value[i].copy(l.box.max);
    });
    this.fogLamps.forEach((l, i) => {
      volumeUniforms.uLampCol.value[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.lit * l.energy);
    });
  }
}
