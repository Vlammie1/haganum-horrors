// Rekent het licht van de school vooraf uit (lichtkaart): lampen en maan met zachte schaduw, het
// licht dat muren, vloeren en meubels terugkaatsen, en hoe ingesloten elke plek is (donkere hoeken).
//   node tools/bake_light.mjs [stralen]      (standaard 96 stralen per plek; 16 is een snelle proef)
// Leest public/world/world.pack en schrijft public/world/licht.pack en licht_*.webp.
// Opnieuw doen na elke nieuwe export van de wereld (na pack_world.mjs); past licht.pack niet bij de
// wereld, dan rekent het spel de lampen weer per beeld uit (de oude, tragere manier).
//
// Hoe het werkt:
// 1. Elk plat vlak van de geometrie wordt een kaartje (chart) met een raster van meetpunten, om de
//    25 cm, met de buitenste punten precies op de rand (dan is er geen marge tussen kaartjes nodig).
// 2. Per meetpunt: schaduwstralen naar elke lamp in de buurt en naar de maan, en daarna in twee
//    rondes stralen in alle richtingen die het licht van wat ze raken meenemen.
// 3. Twee toestanden in een keer: A alle lampen aan, B na de stroomstoring (alleen de noodlampen,
//    kil en bleek, en de maan).
// 4. Kaartjes waar het licht overal bijna gelijk is, krimpen (meestal tot een punt); vlakken die
//    helemaal in een ander voorwerp zitten, vervallen: die hoeft de videokaart nooit te tekenen.
// 5. Uit dezelfde kijkstralen komt ook pvs.bin: welke vakken je vanaf elke plek kunt zien.
// Alleen Node nodig, plus Python met Pillow voor de plaatjes (net als make_textures.py).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const TEXEL = 0.25;
/** Lichtsterkte die 255 wordt in de plaatjes (opgeslagen als wortel, zodat donker genoeg stappen houdt). */
const RANGE_A = 4.0;
const RANGE_B = 1.0;
const EPS = 0.012;

const shared = (Type, n) => new Type(new SharedArrayBuffer(Math.max(4, n * Type.BYTES_PER_ELEMENT)));

// ------------------------------------------------------------------ stralen (in elke worker)

function makeTracer(S) {
  const { nb, ni, tv, tn } = S;
  const stack = new Int32Array(96);
  const hit = { t: 0, tri: -1 };
  /** Dichtste (any = false) of een willekeurige (any = true) driehoek tot afstand tmax. */
  function trace(ox, oy, oz, dx, dy, dz, tmax, any) {
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let sp = 0, node = 0, best = tmax, tri = -1;
    for (;;) {
      const cnt = ni[node * 2 + 1];
      if (cnt > 0) {
        const first = ni[node * 2];
        for (let i = first; i < first + cnt; i++) {
          const o = i * 9;
          const e1x = tv[o + 3], e1y = tv[o + 4], e1z = tv[o + 5];
          const e2x = tv[o + 6], e2y = tv[o + 7], e2z = tv[o + 8];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-10 && det < 1e-10) continue;
          const inv = 1 / det;
          const sx = ox - tv[o], sy = oy - tv[o + 1], sz = oz - tv[o + 2];
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < 0 || u + v > 1) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (t > 1e-4 && t < best) {
            best = t;
            tri = i;
            if (any) {
              hit.t = t;
              hit.tri = i;
              return true;
            }
          }
        }
      } else {
        const l = ni[node * 2], r = l + 1;
        let o = l * 6;
        let a = (nb[o] - ox) * ix, b = (nb[o + 3] - ox) * ix;
        let n0 = a < b ? a : b, f0 = a < b ? b : a;
        a = (nb[o + 1] - oy) * iy; b = (nb[o + 4] - oy) * iy;
        if (a < b) { if (a > n0) n0 = a; if (b < f0) f0 = b; } else { if (b > n0) n0 = b; if (a < f0) f0 = a; }
        a = (nb[o + 2] - oz) * iz; b = (nb[o + 5] - oz) * iz;
        if (a < b) { if (a > n0) n0 = a; if (b < f0) f0 = b; } else { if (b > n0) n0 = b; if (a < f0) f0 = a; }
        o = r * 6;
        a = (nb[o] - ox) * ix; b = (nb[o + 3] - ox) * ix;
        let n1 = a < b ? a : b, f1 = a < b ? b : a;
        a = (nb[o + 1] - oy) * iy; b = (nb[o + 4] - oy) * iy;
        if (a < b) { if (a > n1) n1 = a; if (b < f1) f1 = b; } else { if (b > n1) n1 = b; if (a < f1) f1 = a; }
        a = (nb[o + 2] - oz) * iz; b = (nb[o + 5] - oz) * iz;
        if (a < b) { if (a > n1) n1 = a; if (b < f1) f1 = b; } else { if (b > n1) n1 = b; if (a < f1) f1 = a; }
        const h0 = f0 >= (n0 > 0 ? n0 : 0) && n0 < best;
        const h1 = f1 >= (n1 > 0 ? n1 : 0) && n1 < best;
        if (h0 && h1) {
          if (n0 <= n1) { stack[sp++] = r; node = l; } else { stack[sp++] = l; node = r; }
          continue;
        }
        if (h0) { node = l; continue; }
        if (h1) { node = r; continue; }
      }
      if (sp === 0) break;
      node = stack[--sp];
    }
    hit.t = best;
    hit.tri = tri;
    return tri >= 0;
  }
  return { trace, hit, tn };
}

// ------------------------------------------------------------------ worker

if (!isMainThread) {
  const { S, lamps, moon, sky } = workerData;
  const { trace, hit, tn } = makeTracer(S);
  const { ch, chI, chTri, tChart, tAlb, seen } = S;
  let texP, texN, texOK, dA, dB, gA, gB, ao;
  // lampen per vak van 4 m
  const grid = new Map();
  lamps.forEach((l, i) => {
    const r = l.range;
    for (let x = Math.floor((l.pos[0] - r) / 4); x <= Math.floor((l.pos[0] + r) / 4); x++)
      for (let y = Math.floor((l.pos[1] - r) / 4); y <= Math.floor((l.pos[1] + r) / 4); y++)
        for (let z = Math.floor((l.pos[2] - r) / 4); z <= Math.floor((l.pos[2] + r) / 4); z++) {
          const k = `${x},${y},${z}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(i);
        }
  });
  let seed = 1;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
  const NONE = [];

  /** Meetpunten van een kaartje: plek en normaal, en of het punt vrij ligt (niet in iets anders). */
  function place(c) {
    const o = c * 16, w = chI[c * 6], h = chI[c * 6 + 1], off = chI[c * 6 + 2], t0 = chI[c * 6 + 3], tc = chI[c * 6 + 4], curved = chI[c * 6 + 5];
    const ox = ch[o], oy = ch[o + 1], oz = ch[o + 2], ux = ch[o + 3], uy = ch[o + 4], uz = ch[o + 5], vx = ch[o + 6], vy = ch[o + 7], vz = ch[o + 8];
    const a = ch[o + 9], b = ch[o + 10], nx = ch[o + 11], ny = ch[o + 12], nz = ch[o + 13], full = ch[o + 14] > 0.97;
    const ia = Math.min(0.02, a * 0.15), ib = Math.min(0.02, b * 0.15);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = w > 1 ? ia + ((a - 2 * ia) * i) / (w - 1) : a / 2;
        const y = h > 1 ? ib + ((b - 2 * ib) * j) / (h - 1) : b / 2;
        const k = off + j * w + i;
        let px = ox + ux * x + vx * y, py = oy + uy * x + vy * y, pz = oz + uz * x + vz * y;
        let qx = nx, qy = ny, qz = nz;
        let ok = 1;
        if (!full || curved) {
          // binnen welke driehoek (in het vlak van het kaartje)? anders de dichtstbijzijnde
          let bd = 1e9;
          for (let t = t0; t < t0 + tc; t++) {
            const tri = chTri[t] * 9, tvv = S.tv;
            const p0x = tvv[tri] - ox, p0y = tvv[tri + 1] - oy, p0z = tvv[tri + 2] - oz;
            const x0 = p0x * ux + p0y * uy + p0z * uz, y0 = p0x * vx + p0y * vy + p0z * vz;
            const x1 = tvv[tri + 3] * ux + tvv[tri + 4] * uy + tvv[tri + 5] * uz, y1 = tvv[tri + 3] * vx + tvv[tri + 4] * vy + tvv[tri + 5] * vz;
            const x2 = tvv[tri + 6] * ux + tvv[tri + 7] * uy + tvv[tri + 8] * uz, y2 = tvv[tri + 6] * vx + tvv[tri + 7] * vy + tvv[tri + 8] * vz;
            const det = x1 * y2 - x2 * y1;
            if (Math.abs(det) < 1e-9) continue;
            let s = ((x - x0) * y2 - x2 * (y - y0)) / det, r = (x1 * (y - y0) - (x - x0) * y1) / det;
            const inside = s >= -1e-3 && r >= -1e-3 && s + r <= 1.001;
            let d = 0;
            if (!inside) {
              s = Math.max(0, Math.min(1, s));
              r = Math.max(0, Math.min(1, r));
              if (s + r > 1) { const m = s + r; s /= m; r /= m; }
              d = Math.hypot(x0 + s * x1 + r * x2 - x, y0 + s * y1 + r * y2 - y);
            }
            if (d < bd) {
              bd = d;
              px = tvv[tri] + s * tvv[tri + 3] + r * tvv[tri + 6];
              py = tvv[tri + 1] + s * tvv[tri + 4] + r * tvv[tri + 7];
              pz = tvv[tri + 2] + s * tvv[tri + 5] + r * tvv[tri + 8];
              const m = chTri[t] * 3;
              if (curved) { qx = tn[m]; qy = tn[m + 1]; qz = tn[m + 2]; }
              if (inside && !curved) break;
            }
          }
          if (bd > TEXEL * 0.75 && !curved) ok = 0;
        }
        texP[k * 3] = px + qx * EPS; texP[k * 3 + 1] = py + qy * EPS; texP[k * 3 + 2] = pz + qz * EPS;
        texN[k * 3] = qx; texN[k * 3 + 1] = qy; texN[k * 3 + 2] = qz;
        if (ok) ok = free(k) ? 1 : 0;
        texOK[k] = ok;
      }
    }
    // je kunt het zien, maar elk meetpunt zit ergens in (een lijst die half in de muur steekt): zoek
    // een vrij plekje op het vlak en neem het licht daarvan voor het hele kaartje
    if (seen[c] === 0) return;
    for (let k = off; k < off + w * h; k++) if (texOK[k]) return;
    seed = Math.imul(c + 5, 2654435761) | 0;
    let found = false;
    for (let q = 0; q < 48 && !found; q++) {
      const t = chTri[t0 + Math.floor(rnd() * tc)], a = t * 9, m = t * 3, T = S.tv;
      let s = rnd(), r = rnd();
      if (s + r > 1) { s = 1 - s; r = 1 - r; }
      for (let i = 0; i < 3; i++) {
        texN[off * 3 + i] = tn[m + i];
        texP[off * 3 + i] = T[a + i] + s * T[a + 3 + i] + r * T[a + 6 + i] + tn[m + i] * EPS;
      }
      found = free(off);
    }
    // ook dat niet: het licht van vlak voor het vlak
    for (const d of [0.02, 0.05, 0.1, 0.2, 0.35]) {
      if (found) break;
      for (let i = 0; i < 3; i++) texP[off * 3 + i] += texN[off * 3 + i] * d;
      found = free(off);
    }
    for (let k = off; k < off + w * h; k++) {
      for (let i = 0; i < 3; i++) {
        texN[k * 3 + i] = texN[off * 3 + i];
        texP[k * 3 + i] = texP[off * 3 + i];
      }
      texOK[k] = 1;
    }
  }

  /** Zit dit punt niet in een ander voorwerp? (dan zien bijna alle stralen de achterkant van iets) */
  function free(k) {
    const px = texP[k * 3], py = texP[k * 3 + 1], pz = texP[k * 3 + 2], nx = texN[k * 3], ny = texN[k * 3 + 1], nz = texN[k * 3 + 2];
    seed = Math.imul(k + 1, 2654435761) | 0;
    let back = 0;
    const N = 6;
    for (let i = 0; i < N; i++) {
      dirCos(nx, ny, nz, (i + rnd()) / N, rnd());
      if (trace(px, py, pz, D[0], D[1], D[2], 60, false)) {
        const m = hit.tri * 3;
        if (S.tDouble[hit.tri]) continue;
        if (D[0] * tn[m] + D[1] * tn[m + 1] + D[2] * tn[m + 2] > 0.02) back++;
      }
    }
    return back < N * 0.6;
  }

  const D = new Float64Array(3);
  /** Richting rond n, verdeeld met de cosinus. */
  function dirCos(nx, ny, nz, u1, u2) {
    const r = Math.sqrt(u1), a = 6.283185307 * u2;
    const lx = r * Math.cos(a), ly = r * Math.sin(a), lz = Math.sqrt(Math.max(0, 1 - u1));
    // assen rond n (Duff e.a.)
    const s = nz >= 0 ? 1 : -1, p = -1 / (s + nz), q = nx * ny * p;
    D[0] = (1 + s * nx * nx * p) * lx + q * ly + nx * lz;
    D[1] = s * q * lx + (s + ny * ny * p) * ly + ny * lz;
    D[2] = -s * nx * lx - ny * ly + nz * lz;
  }

  function direct(k) {
    const px = texP[k * 3], py = texP[k * 3 + 1], pz = texP[k * 3 + 2], nx = texN[k * 3], ny = texN[k * 3 + 1], nz = texN[k * 3 + 2];
    seed = Math.imul(k + 7, 2654435761) | 0;
    let ar = 0, ag = 0, ab = 0, br = 0, bg = 0, bb = 0;
    const list = grid.get(`${Math.floor(px / 4)},${Math.floor(py / 4)},${Math.floor(pz / 4)}`) || NONE;
    for (const i of list) {
      const l = lamps[i];
      let dx = l.pos[0] - px, dy = l.pos[1] - py, dz = l.pos[2] - pz;
      const d = Math.hypot(dx, dy, dz);
      if (d > l.range) continue;
      const ndl = (dx * nx + dy * ny + dz * nz) / d;
      if (ndl <= -0.05) continue;
      let vis = 0;
      const N = 4;
      for (let s = 0; s < N; s++) {
        // tl-buis: langs zijn lengte; bol of kap: rond het midden
        const j = l.tube ? (s + rnd()) / N - 0.5 : 0;
        const tx = dx + (l.tube ? l.axis[0] * j * 1.1 : (rnd() - 0.5) * 0.24), ty = dy + (rnd() - 0.5) * 0.05, tz = dz + (l.tube ? l.axis[2] * j * 1.1 : (rnd() - 0.5) * 0.24);
        const td = Math.hypot(tx, ty, tz);
        const c = (tx * nx + ty * ny + tz * nz) / td;
        if (c <= 0) continue;
        // het laatste stukje telt niet: daar zit het armatuur van de lamp zelf
        if (td > l.skip + 0.05 && trace(px, py, pz, tx / td, ty / td, tz / td, td - l.skip, true)) continue;
        vis += c;
      }
      if (vis === 0) continue;
      vis /= N;
      // zelfde afval als in het spel: (1 - (d/r)^4)^2 / d^attenuation
      const f = 1 - (d / l.range) ** 4;
      const e = (f * f * l.energy * vis) / Math.max(d, 0.35) ** l.att;
      if (l.a) { ar += l.color[0] * e; ag += l.color[1] * e; ab += l.color[2] * e; }
      if (l.b) {
        const fb = Math.max(0, 1 - (d / Math.min(6.5, l.range)) ** 4);
        const eb = (fb * fb * l.energy * 0.75 * vis) / Math.max(d, 0.35) ** l.att;
        br += l.cold[0] * eb; bg += l.cold[1] * eb; bb += l.cold[2] * eb;
      }
    }
    // maan: evenwijdig licht, een zachte rand
    let mv = 0;
    for (let s = 0; s < 4; s++) {
      const x = -moon.dir[0] + (rnd() - 0.5) * 0.02, y = -moon.dir[1] + (rnd() - 0.5) * 0.02, z = -moon.dir[2] + (rnd() - 0.5) * 0.02;
      const c = x * nx + y * ny + z * nz;
      if (c > 0 && !trace(px, py, pz, x, y, z, 200, true)) mv += c / 4;
    }
    const o = k * 3;
    dA[o] = ar + moon.color[0] * mv; dA[o + 1] = ag + moon.color[1] * mv; dA[o + 2] = ab + moon.color[2] * mv;
    dB[o] = br + moon.color[0] * mv; dB[o + 1] = bg + moon.color[1] * mv; dB[o + 2] = bb + moon.color[2] * mv;
  }

  /** Teruggekaatst licht: N stralen; elke straal neemt het licht mee van het vlak dat hij raakt. */
  function gather(k, N, last) {
    const px = texP[k * 3], py = texP[k * 3 + 1], pz = texP[k * 3 + 2], nx = texN[k * 3], ny = texN[k * 3 + 1], nz = texN[k * 3 + 2];
    seed = Math.imul(k + 13, 2654435761) | 0;
    const su = rnd(), sv = rnd();
    let ar = 0, ag = 0, ab = 0, br = 0, bg = 0, bb = 0, op = 0;
    for (let i = 0; i < N; i++) {
      // gelijkmatig verdeelde reeks (R2), per punt verschoven
      dirCos(nx, ny, nz, (su + (i + 0.5) / N) % 1, (sv + i * 0.7548776662) % 1);
      if (!trace(px, py, pz, D[0], D[1], D[2], 80, false)) {
        const up = D[1] > -0.05 ? 1 : 0.15;
        ar += sky[0] * up; ag += sky[1] * up; ab += sky[2] * up;
        br += sky[0] * up; bg += sky[1] * up; bb += sky[2] * up;
        op += 1;
        continue;
      }
      const t = hit.t, tri = hit.tri;
      op += t > 2.0 ? 1 : t / 2.0;
      const c = tChart[tri];
      const m = tri * 3;
      if (!S.tDouble[tri] && D[0] * tn[m] + D[1] * tn[m + 1] + D[2] * tn[m + 2] > 0.02) continue; // achterkant
      const o = c * 16, w = chI[c * 6], h = chI[c * 6 + 1];
      let kk = chI[c * 6 + 2];
      if (w * h > 1) {
        const hx = px + D[0] * t - ch[o], hy = py + D[1] * t - ch[o + 1], hz = pz + D[2] * t - ch[o + 2];
        const x = hx * ch[o + 3] + hy * ch[o + 4] + hz * ch[o + 5], y = hx * ch[o + 6] + hy * ch[o + 7] + hz * ch[o + 8];
        const i1 = Math.max(0, Math.min(w - 1, Math.round((x / ch[o + 9]) * (w - 1))));
        const j1 = Math.max(0, Math.min(h - 1, Math.round((y / ch[o + 10]) * (h - 1))));
        kk += j1 * w + i1;
      }
      kk *= 3;
      const am = tAlb[tri] * 6, A = S.alb;
      ar += A[am] * (dA[kk] + gA[kk]) + A[am + 3]; ag += A[am + 1] * (dA[kk + 1] + gA[kk + 1]) + A[am + 4]; ab += A[am + 2] * (dA[kk + 2] + gA[kk + 2]) + A[am + 5];
      br += A[am] * (dB[kk] + gB[kk]) + A[am + 3]; bg += A[am + 1] * (dB[kk + 1] + gB[kk + 1]) + A[am + 4]; bb += A[am + 2] * (dB[kk + 2] + gB[kk + 2]) + A[am + 5];
    }
    const o = k * 3;
    const T = last ? S.hA : gA, U = last ? S.hB : gB;
    T[o] = ar / N; T[o + 1] = ag / N; T[o + 2] = ab / N;
    U[o] = br / N; U[o + 1] = bg / N; U[o + 2] = bb / N;
    ao[k] = op / N;
  }

  /** Vanaf de plekken waar je kunt staan rondkijken: van elk vlak de kleinste afstand (0 = nooit gezien). */
  function look(i, N) {
    const e = S.eyes;
    seed = Math.imul(i + 3, 2654435761) | 0;
    // zes plekken per cel; in de helft staan alle deuren en kasten open (dan kijk je erdoorheen)
    for (let part = 0; part < 6; part++) lookFrom(e, i, Math.ceil(N / 6), part & 1);
  }
  function lookFrom(e, i, N, open) {
    let ex = 0, ey = 0, ez = 0, ok = false;
    for (let q = 0; q < 8 && !ok; q++) {
      ex = e[i * 3] + rnd() * 2; ey = e[i * 3 + 1] + 0.3 + rnd() * 2.2; ez = e[i * 3 + 2] + rnd() * 2;
      let back = 0;
      for (let a = 0; a < 6; a++) {
        const s = a & 1 ? 1 : -1;
        if (!trace(ex, ey, ez, a < 2 ? s : 0.01, a >> 1 === 1 ? s : 0.01, a > 3 ? s : 0.01, 60, false)) continue;
        const m = hit.tri * 3;
        if (!S.tDouble[hit.tri] && (a < 2 ? s * tn[m] : a >> 1 === 1 ? s * tn[m + 1] : s * tn[m + 2]) > 0.02) back++;
      }
      ok = back < 2;
    }
    if (!ok) return;
    for (let k = 0; k < N; k++) {
      const z = 1 - (2 * (k + rnd())) / N, a = k * 2.399963 + rnd(), r = Math.sqrt(Math.max(0, 1 - z * z));
      const dx = r * Math.cos(a), dz = r * Math.sin(a);
      let far = 0, more = open ? 6 : 1;
      while (more-- > 0 && trace(ex + dx * far, ey + z * far, ez + dz * far, dx, z, dz, 120, false)) {
        const c = tChart[hit.tri], d = Math.max(0.01, far + hit.t);
        if (seen[c] === 0 || seen[c] > d) seen[c] = d;
        const vak = S.chunkOf[c];
        if (vak >= 0) S.pvs[i * S.pvsBytes[0] + (vak >> 3)] |= 1 << (vak & 7);
        if (S.tDouble[hit.tri] !== 2) break;
        far += hit.t + 1e-3;
      }
    }
  }

  parentPort.on("message", ({ job, from, to, N, set }) => {
    if (set) {
      ({ texP, texN, texOK, dA, dB, gA, gB, ao } = set);
      Object.assign(S, set);
      return;
    }
    if (job === "title") {
      // de camera van het titelscherm hangt buiten, waar je zelf nooit staat
      for (let i = from; i < to; i++) {
        const [x, y, z] = S.title.subarray((i % (S.title.length / 3)) * 3, (i % (S.title.length / 3)) * 3 + 3);
        seed = Math.imul(i + 11, 2654435761) | 0;
        for (let k = 0; k < N; k++) {
          const u = 1 - 2 * rnd(), a = rnd() * 6.2831853, r = Math.sqrt(1 - u * u);
          if (!trace(x, y, z, r * Math.cos(a), u, r * Math.sin(a), 200, false)) continue;
          const c = tChart[hit.tri], d = Math.max(0.01, hit.t);
          if (seen[c] === 0 || seen[c] > d) seen[c] = d;
          const vak = S.chunkOf[c];
          if (vak >= 0) Atomics.or(S.titlePvs, vak >> 3, 1 << (vak & 7));
        }
      }
      parentPort.postMessage(to - from);
      return;
    }
    if (job === "look") {
      for (let i = from; i < to; i++) look(i, N);
      parentPort.postMessage(to - from);
      return;
    }
    for (let c = from; c < to; c++) {
      if (job === "place") {
        place(c);
        continue;
      }
      const n = chI[c * 6] * chI[c * 6 + 1], off = chI[c * 6 + 2];
      for (let k = off; k < off + n; k++) {
        if (!texOK[k]) continue;
        if (job === "direct") direct(k);
        else gather(k, N, job === "last");
      }
    }
    parentPort.postMessage(to - from);
  });
}

// ------------------------------------------------------------------ hoofdprogramma

/** Kleur uit Godot (sRGB) naar lineair. */
function srgb(v, fb = "#c8bc9c") {
  let c = v;
  if (typeof c !== "string" && !Array.isArray(c)) c = fb;
  if (typeof c === "string") c = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  return c.slice(0, 3).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
}

async function main() {
  const RAYS = Number(process.argv[2]) || 96;
  const t00 = Date.now();
  const log = (s) => console.log(`${((Date.now() - t00) / 1000).toFixed(1).padStart(6)} s  ${s}`);
  const { MeshoptDecoder } = await import("meshoptimizer/meshopt_decoder.module.js");
  const { MeshoptEncoder } = await import("meshoptimizer");
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  const dir = new URL("../public/world/", import.meta.url);
  const packed = fs.readFileSync(new URL("world.pack", dir));
  const raw = zlib.gunzipSync(packed);
  const jlen = raw.readUInt32LE(4);
  const json = JSON.parse(raw.subarray(8, 8 + jlen).toString("utf8"));
  let base = 8 + jlen;
  while (base % 4) base++;
  const blob = raw.subarray(base);
  const settings = JSON.parse(fs.readFileSync(new URL("../../data/settings.json", import.meta.url), "utf8"));

  const decode = (rec) => {
    const d = (s, st) => {
      const o = new Uint8Array(rec.count * st);
      MeshoptDecoder.decodeVertexBuffer(o, rec.count, st, blob.subarray(s[0], s[0] + s[1]));
      return o;
    };
    const ib = new Uint8Array(rec.icount * (rec.i32 ? 4 : 2));
    MeshoptDecoder.decodeIndexBuffer(ib, rec.icount, rec.i32 ? 4 : 2, blob.subarray(rec.idx[0], rec.idx[0] + rec.idx[1]));
    return { pos: new Int16Array(d(rec.pos, 8).buffer), nrm: new Int8Array(d(rec.nrm, 4).buffer), att: new Int16Array(d(rec.att, 8).buffer), idx: rec.i32 ? new Uint32Array(ib.buffer) : new Uint16Array(ib.buffer) };
  };

  // 1. alle meshes op hun plek: vaste vakken, en objecten (deuren, kasten) zoals ze bij de start staan
  const parts = [];
  json.chunks.forEach((c, chunk) => {
    for (const b of c.batches) if (b.kind === "opaque") parts.push({ rec: b, xf: null, chunk });
  });
  const nStatic = parts.length;
  const mul = (a, b) => {
    // Godot Transform3D: kolommen x, y, z en oorsprong
    const r = new Array(12);
    for (let c = 0; c < 4; c++) for (let i = 0; i < 3; i++) r[c * 3 + i] = a[i] * b[c * 3] + a[3 + i] * b[c * 3 + 1] + a[6 + i] * b[c * 3 + 2] + (c === 3 ? a[9 + i] : 0);
    return r;
  };
  const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  for (const o of json.objects) {
    const w = [], vis = [];
    o.nodes.forEach((nd, i) => {
      const l = nd.xf || ID;
      w[i] = nd.parent >= 0 ? mul(w[nd.parent], l) : l;
      vis[i] = nd.visible !== false && (nd.parent >= 0 ? vis[nd.parent] : true);
      if (nd.mesh === undefined) return;
      for (const p of json.meshes[nd.mesh].parts) if (p.kind === "opaque") parts.push({ rec: p, xf: w[i], hidden: !vis[i] });
    });
  }
  let nTri = 0;
  for (const p of parts) nTri += p.rec.icount / 3;
  log(`${parts.length} meshes (${nStatic} vast), ${nTri} driehoeken`);

  // materialen: gemiddelde kleur en gloed, voor het teruggekaatste licht
  const alb = shared(Float32Array, json.materials.length * 6);
  json.materials.forEach((m, i) => {
    let c, e = [0, 0, 0];
    if (m.type === "surface") {
      const d = m.def;
      c = srgb(d.base).map((x) => x * 0.86);
      const mix = (k, f) => srgb(d[k] ?? d.base).forEach((x, j) => (c[j] = c[j] * (1 - f) + x * f * 0.86));
      if ([4, 6, 8, 9, 10].includes(m.pattern)) mix("accent", 0.4);
      if (m.pattern === 2) mix("accent", 0.35);
      if (m.name === "nachtglas" || m.name === "lichtstraat") c = [0.03, 0.03, 0.03];
      const em = Number(d.emission || 0);
      e = srgb(d.base).map((x) => x * em);
    } else if (m.type === "lamp") c = [0.7, 0.68, 0.6];
    else {
      c = srgb(m.color, "#cccccc");
      if (m.emit) e = srgb(m.emit).map((x) => Math.min(1.5, x * Number(m.emit_e ?? 1)));
    }
    alb.set([...c.map((x) => Math.min(0.85, x)), ...e], i * 6);
  });

  // 2. kaartjes: samenhangende driehoeken (de hoekpunten zijn per vlak gescheiden)
  const wp = []; // wereldposities per part
  const charts = [];
  const triMat = new Int32Array(nTri), triChart0 = new Int32Array(nTri), triDouble0 = new Uint8Array(nTri);
  const tv0 = new Float32Array(nTri * 9), tn0 = new Float32Array(nTri * 3);
  let tri = 0;
  for (let pi = 0; pi < parts.length; pi++) {
    const p = parts[pi];
    const m = decode(p.rec);
    const n = p.rec.count, s = p.rec.scale, og = p.rec.origin;
    const P = new Float64Array(n * 3), Nn = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      let x = m.pos[i * 4] * s + og[0], y = m.pos[i * 4 + 1] * s + og[1], z = m.pos[i * 4 + 2] * s + og[2];
      let a = m.nrm[i * 4], b = m.nrm[i * 4 + 1], c = m.nrm[i * 4 + 2];
      if (p.xf) {
        const t = p.xf;
        [x, y, z] = [t[0] * x + t[3] * y + t[6] * z + t[9], t[1] * x + t[4] * y + t[7] * z + t[10], t[2] * x + t[5] * y + t[8] * z + t[11]];
        [a, b, c] = [t[0] * a + t[3] * b + t[6] * c, t[1] * a + t[4] * b + t[7] * c, t[2] * a + t[5] * b + t[8] * c];
      }
      const l = Math.hypot(a, b, c) || 1;
      P.set([x, y, z], i * 3);
      Nn.set([a / l, b / l, c / l], i * 3);
    }
    p.P = P;
    p.N = Nn;
    p.idx = m.idx;
    p.tri0 = tri;
    const par = new Int32Array(n).map((_, i) => i);
    const find = (i) => {
      while (par[i] !== i) {
        par[i] = par[par[i]];
        i = par[i];
      }
      return i;
    };
    for (let i = 0; i < m.idx.length; i += 3) {
      const a = find(m.idx[i]);
      par[find(m.idx[i + 1])] = a;
      par[find(m.idx[i + 2])] = find(a);
    }
    p.vChart = new Int32Array(n).fill(-1);
    const seen = new Map();
    for (let i = 0; i < m.idx.length; i += 3) {
      const r = find(m.idx[i]);
      let c = seen.get(r);
      if (c === undefined) {
        c = charts.length;
        seen.set(r, c);
        charts.push({ part: pi, tris: [], verts: [] });
      }
      charts[c].tris.push(tri);
      triChart0[tri] = c;
      triMat[tri] = m.att[m.idx[i] * 4];
      triDouble0[tri] = p.xf ? 2 : p.rec.double ? 1 : 0;
      const a = m.idx[i] * 3, b = m.idx[i + 1] * 3, d = m.idx[i + 2] * 3;
      tv0.set([P[a], P[a + 1], P[a + 2], P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2], P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]], tri * 9);
      const x = Nn[a] + Nn[b] + Nn[d], y = Nn[a + 1] + Nn[b + 1] + Nn[d + 1], z = Nn[a + 2] + Nn[b + 2] + Nn[d + 2], l = Math.hypot(x, y, z) || 1;
      tn0.set([x / l, y / l, z / l], tri * 3);
      tri++;
    }
    for (let i = 0; i < n; i++) {
      const c = seen.get(find(i));
      if (c === undefined) continue;
      p.vChart[i] = c;
      charts[c].verts.push(i);
    }
  }
  log(`${charts.length} vlakken`);

  // assen en afmetingen per kaartje
  const nC = charts.length;
  const ch = shared(Float64Array, nC * 16), chI = shared(Int32Array, nC * 6), chTriList = shared(Int32Array, nTri);
  let texels = 0, tl = 0;
  for (let c = 0; c < nC; c++) {
    const C = charts[c], p = parts[C.part], P = p.P, N = p.N;
    const v0 = C.verts[0] * 3;
    let n = [N[v0], N[v0 + 1], N[v0 + 2]];
    let curved = false;
    for (const i of C.verts) if (N[i * 3] * n[0] + N[i * 3 + 1] * n[1] + N[i * 3 + 2] * n[2] < 0.995) curved = true;
    let u, v;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const i of C.verts) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], P[i * 3 + k]);
      hi[k] = Math.max(hi[k], P[i * 3 + k]);
    }
    if (curved) {
      // gebogen (buis, bol, gewelf): platslaan langs de kortste kant
      const ext = [0, 1, 2].sort((a, b) => hi[b] - lo[b] - (hi[a] - lo[a]));
      u = [0, 0, 0];
      v = [0, 0, 0];
      u[ext[0]] = 1;
      v[ext[1]] = 1;
    } else {
      // de rand waarlangs de omhullende rechthoek het kleinst is
      let bestA = Infinity;
      const T = tv0;
      for (const t of C.tris.slice(0, 8)) {
        for (const e of [[T[t * 9 + 3], T[t * 9 + 4], T[t * 9 + 5]], [T[t * 9 + 6], T[t * 9 + 7], T[t * 9 + 8]], [T[t * 9 + 6] - T[t * 9 + 3], T[t * 9 + 7] - T[t * 9 + 4], T[t * 9 + 8] - T[t * 9 + 5]]]) {
          const d = e[0] * n[0] + e[1] * n[1] + e[2] * n[2];
          const a = [e[0] - d * n[0], e[1] - d * n[1], e[2] - d * n[2]];
          const l = Math.hypot(...a);
          if (l < 1e-5) continue;
          const uu = a.map((x) => x / l);
          const vv = [n[1] * uu[2] - n[2] * uu[1], n[2] * uu[0] - n[0] * uu[2], n[0] * uu[1] - n[1] * uu[0]];
          let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
          for (const i of C.verts) {
            const x = P[i * 3] * uu[0] + P[i * 3 + 1] * uu[1] + P[i * 3 + 2] * uu[2], y = P[i * 3] * vv[0] + P[i * 3 + 1] * vv[1] + P[i * 3 + 2] * vv[2];
            a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y);
          }
          const area = (a1 - a0) * (b1 - b0);
          if (area < bestA * 0.999) {
            bestA = area;
            u = uu;
            v = vv;
          }
        }
      }
      if (!u) {
        u = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [n[2], 0, -n[0]];
        v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      }
    }
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const i of C.verts) {
      const x = P[i * 3] * u[0] + P[i * 3 + 1] * u[1] + P[i * 3 + 2] * u[2], y = P[i * 3] * v[0] + P[i * 3 + 1] * v[1] + P[i * 3 + 2] * v[2];
      a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y);
    }
    const a = Math.max(1e-4, a1 - a0), b = Math.max(1e-4, b1 - b0);
    const ref = C.verts[0] * 3;
    const d = curved ? 0 : P[ref] * n[0] + P[ref + 1] * n[1] + P[ref + 2] * n[2];
    let area = 0;
    for (const t of C.tris) {
      const T = tv0, o = t * 9;
      area += Math.hypot(T[o + 4] * T[o + 8] - T[o + 5] * T[o + 7], T[o + 5] * T[o + 6] - T[o + 3] * T[o + 8], T[o + 3] * T[o + 7] - T[o + 4] * T[o + 6]) / 2;
    }
    // het aantal meetpunten komt later, als bekend is wat je kunt zien
    const w = 1, h = 1;
    const o = c * 16;
    ch.set([a0 * u[0] + b0 * v[0] + d * n[0], a0 * u[1] + b0 * v[1] + d * n[1], a0 * u[2] + b0 * v[2] + d * n[2], ...u, ...v, a, b, ...n, curved ? 0 : area / (a * b), 0], o);
    if (curved) {
      // de oorsprong in de derde richting: midden van de doos
      for (let k = 0; k < 3; k++) if (u[k] === 0 && v[k] === 0) ch[o + k] = (lo[k] + hi[k]) / 2;
    }
    chI.set([w, h, 0, tl, C.tris.length, curved ? 1 : 0], c * 6);
    for (const x of C.tris) chTriList[tl++] = x;
  }

  // 3. boom van dozen om driehoeken (BVH, SAH met bakken)
  const order = new Int32Array(nTri).map((_, i) => i);
  const cen = new Float32Array(nTri * 3), bb = new Float32Array(nTri * 6);
  for (let i = 0; i < nTri; i++) {
    const o = i * 9;
    for (let k = 0; k < 3; k++) {
      const a = tv0[o + k], b = a + tv0[o + 3 + k], c = a + tv0[o + 6 + k];
      const l = Math.min(a, b, c), h = Math.max(a, b, c);
      bb[i * 6 + k] = l - 1e-5;
      bb[i * 6 + 3 + k] = h + 1e-5;
      cen[i * 3 + k] = (l + h) / 2;
    }
  }
  // wat bij de start niet te zien is, houdt geen licht tegen
  const skip = new Uint8Array(nTri);
  for (const p of parts) if (p.hidden) skip.fill(1, p.tri0, p.tri0 + p.rec.icount / 3);
  const nb = shared(Float32Array, nTri * 2 * 6), ni = shared(Int32Array, nTri * 2 * 2);
  let nodes = 1;
  const live = order.filter((i) => !skip[i]);
  const setBox = (node, a, b) => {
    const m = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) {
      const t = live[i] * 6;
      if (bb[t + k] < m[k]) m[k] = bb[t + k];
      if (bb[t + 3 + k] > m[3 + k]) m[3 + k] = bb[t + 3 + k];
    }
    nb.set(m, node * 6);
  };
  setBox(0, 0, live.length);
  const todo = [[0, 0, live.length]];
  const BINS = 16;
  while (todo.length) {
    const [node, a, b] = todo.pop();
    const n = b - a;
    let split = -1;
    if (n > 4) {
      let best = Infinity, bk = 0, bs = 0;
      const cl = [1e9, 1e9, 1e9], chh = [-1e9, -1e9, -1e9];
      for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) {
        const x = cen[live[i] * 3 + k];
        if (x < cl[k]) cl[k] = x;
        if (x > chh[k]) chh[k] = x;
      }
      for (let k = 0; k < 3; k++) {
        const e = chh[k] - cl[k];
        if (e < 1e-6) continue;
        const cnt = new Int32Array(BINS), box = new Float64Array(BINS * 6);
        for (let i = 0; i < BINS; i++) box.set([1e9, 1e9, 1e9, -1e9, -1e9, -1e9], i * 6);
        for (let i = a; i < b; i++) {
          const t = live[i], q = Math.min(BINS - 1, Math.floor(((cen[t * 3 + k] - cl[k]) / e) * BINS)) * 6;
          cnt[q / 6]++;
          for (let j = 0; j < 3; j++) {
            if (bb[t * 6 + j] < box[q + j]) box[q + j] = bb[t * 6 + j];
            if (bb[t * 6 + 3 + j] > box[q + 3 + j]) box[q + 3 + j] = bb[t * 6 + 3 + j];
          }
        }
        const half = (m) => (m[3] < m[0] ? 0 : (m[3] - m[0]) * (m[4] - m[1]) + (m[4] - m[1]) * (m[5] - m[2]) + (m[5] - m[2]) * (m[3] - m[0]));
        const right = new Float64Array(BINS);
        let m = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], q = 0;
        for (let i = BINS - 1; i > 0; i--) {
          q += cnt[i];
          for (let j = 0; j < 3; j++) { m[j] = Math.min(m[j], box[i * 6 + j]); m[3 + j] = Math.max(m[3 + j], box[i * 6 + 3 + j]); }
          right[i] = half(m) * q;
        }
        m = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
        q = 0;
        for (let i = 0; i < BINS - 1; i++) {
          q += cnt[i];
          for (let j = 0; j < 3; j++) { m[j] = Math.min(m[j], box[i * 6 + j]); m[3 + j] = Math.max(m[3 + j], box[i * 6 + 3 + j]); }
          const cost = half(m) * q + right[i + 1];
          if (q > 0 && q < n && cost < best) {
            best = cost;
            bk = k;
            bs = cl[k] + (e * (i + 1)) / BINS;
          }
        }
      }
      if (best < Infinity) {
        let i = a, j = b - 1;
        while (i <= j) {
          if (cen[live[i] * 3 + bk] < bs) i++;
          else {
            const t = live[i];
            live[i] = live[j];
            live[j--] = t;
          }
        }
        split = i;
      }
      if (split <= a || split >= b) split = n > 8 ? (a + b) >> 1 : -1;
    }
    if (split < 0) {
      ni[node * 2] = a;
      ni[node * 2 + 1] = n;
      continue;
    }
    const l = nodes;
    nodes += 2;
    ni[node * 2] = l;
    ni[node * 2 + 1] = 0;
    setBox(l, a, split);
    setBox(l + 1, split, b);
    todo.push([l, a, split], [l + 1, split, b]);
  }
  // driehoeken in de volgorde van de boom; de verborgen erachteraan (die hebben alleen zelf licht nodig)
  const rest = order.filter((i) => skip[i]);
  const all = new Int32Array(nTri);
  all.set(live);
  all.set(rest, live.length);
  const back = new Int32Array(nTri);
  all.forEach((t, i) => (back[t] = i));
  const tv = shared(Float32Array, nTri * 9), tn = shared(Float32Array, nTri * 3), tChart = shared(Int32Array, nTri), tAlb = shared(Int32Array, nTri), tDouble = shared(Uint8Array, nTri);
  all.forEach((t, i) => {
    tv.set(tv0.subarray(t * 9, t * 9 + 9), i * 9);
    tn.set(tn0.subarray(t * 3, t * 3 + 3), i * 3);
    tChart[i] = triChart0[t];
    tAlb[i] = triMat[t];
    tDouble[i] = triDouble0[t];
  });
  for (let i = 0; i < nTri; i++) chTriList[i] = back[chTriList[i]];
  log(`boom met ${nodes} knopen`);

  // 4. lampen en maan, zoals het spel ze heeft (src/render/lights.ts, src/game/look.ts)
  const COLD = srgb([0.8, 0.9, 0.86]);
  const lamps = json.lamps.map((l) => ({
    pos: l.pos, range: l.range, energy: l.energy, att: l.attenuation, color: srgb(l.color), cold: COLD, tube: l.fixture === "tube", skip: l.fixture === "tube" ? 0.3 : 0.5,
    a: l.state !== "dead", b: l.state !== "dead" && l.group !== "blackout", axis: tubeAxis(l, tv0, triMat, json.materials, nTri),
  }));
  const rad = Math.PI / 180;
  const [mx, my] = [-55 * rad, 35 * rad];
  // zelfde richting als lightDir(-55, 35): -z gedraaid om x en dan om y
  const moonDir = [-Math.sin(my) * Math.cos(mx), Math.sin(mx), -Math.cos(my) * Math.cos(mx)];
  const moon = { dir: moonDir, color: srgb([0.7, 0.78, 0.95]).map((x) => x * Number(settings.moon ?? 0.45)) };
  const sky = srgb([0.5, 0.54, 0.66]).map((x) => x * 0.16);

  const S = {
    nb, ni, tv, tn, tChart, tAlb, tDouble, alb, ch, chI, chTri: chTriList, eyes: eyePoints(dir), title: titlePoints(), seen: shared(Float32Array, nC),
    chunkOf: shared(Int32Array, nC), pvsBytes: shared(Int32Array, 1), pvs: null, titlePvs: null,
  };
  charts.forEach((C, c) => (S.chunkOf[c] = parts[C.part].chunk ?? -1));
  S.pvsBytes[0] = Math.ceil(json.chunks.length / 8);
  S.titlePvs = shared(Uint8Array, S.pvsBytes[0]);
  S.pvs = shared(Uint8Array, (S.eyes.length / 3) * S.pvsBytes[0]);
  const cpus = Math.max(1, os.availableParallelism?.() ?? os.cpus().length);
  const workers = Array.from({ length: cpus }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { S, lamps, moon, sky } }));
  const eyeN = S.eyes.length / 3;
  const hash = crypto.createHash("sha1").update(packed).digest("hex");
  // het kijken duurt het langst en hangt alleen van de wereld af: bewaren voor de volgende keer
  const LOOK = 60000;
  const cache = path.join(os.tmpdir(), `hh-gezien3-${hash.slice(0, 12)}-${LOOK}.bin`);
  if (fs.existsSync(cache)) {
    const buf = new Uint8Array(fs.readFileSync(cache));
    S.seen.set(new Float32Array(buf.buffer, 0, nC));
    S.pvs.set(buf.subarray(nC * 4, nC * 4 + S.pvs.length));
    S.titlePvs.set(buf.subarray(nC * 4 + S.pvs.length));
  } else {
    await run("look", LOOK, eyeN, 4);
    await run("title", 100000, 240, 1);
    fs.writeFileSync(cache, Buffer.concat([Buffer.from(new Uint8Array(S.seen.buffer).slice()), Buffer.from(S.pvs), Buffer.from(S.titlePvs.slice(0, S.pvsBytes[0]))]));
  }
  writeVisibility(dir, json, S);
  let never = 0;
  for (let c = 0; c < nC; c++) {
    const a = ch[c * 16 + 9], b = ch[c * 16 + 10], d = S.seen[c];
    // nooit gezien: een punt. Buiten (straat, tuin, daken) en ver weg mag het grover.
    const big = a * b;
    let t = big > 1500 ? 2.0 : big > 400 ? 0.6 : big > 120 ? 0.35 : TEXEL;
    if (d === 0) never++;
    if (d === 0) t = 1e9;
    else if (d > 14) t *= 2;
    const w = a <= t * 0.8 ? 1 : Math.ceil(a / t) + 1, h = b <= t * 0.8 ? 1 : Math.ceil(b / t) + 1;
    chI[c * 6] = w;
    chI[c * 6 + 1] = h;
    chI[c * 6 + 2] = texels;
    texels += w * h;
  }
  log(`${eyeN} plekken bekeken, ${((100 * never) / nC).toFixed(0)}% van de vlakken zie je nooit; ${(texels / 1e6).toFixed(2)} miljoen meetpunten`);
  Object.assign(S, {
    texP: shared(Float32Array, texels * 3), texN: shared(Float32Array, texels * 3), texOK: shared(Uint8Array, texels),
    dA: shared(Float32Array, texels * 3), dB: shared(Float32Array, texels * 3), gA: shared(Float32Array, texels * 3), gB: shared(Float32Array, texels * 3),
    hA: shared(Float32Array, texels * 3), hB: shared(Float32Array, texels * 3), ao: shared(Float32Array, texels),
  });
  {
    const { texP, texN, texOK, dA, dB, gA, gB, hA, hB, ao } = S;
    for (const w of workers) w.postMessage({ set: { texP, texN, texOK, dA, dB, gA, gB, hA, hB, ao } });
  }
  function run(job, N = 0, total = nC, step = 0) {
    return new Promise((resolve, reject) => {
      // porties van ongeveer evenveel meetpunten
      let c = 0, busy = 0, done = 0, shown = Date.now();
      const next = (w) => {
        if (c >= total) {
          if (busy === 0) resolve();
          return;
        }
        const from = c;
        let sum = 0;
        if (step) c = Math.min(total, c + step);
        else while (c < nC && sum < 6000) {
          sum += chI[c * 6] * chI[c * 6 + 1];
          c++;
        }
        busy++;
        w.postMessage({ job, from, to: c, N });
      };
      for (const w of workers) {
        w.removeAllListeners("message");
        w.removeAllListeners("error");
        w.on("error", reject);
        w.on("message", (n) => {
          busy--;
          done += n;
          if (Date.now() - shown > 15000) {
            shown = Date.now();
            log(`  ${job} ${((100 * done) / total).toFixed(0)}%`);
          }
          next(w);
        });
        next(w);
      }
    });
  }
  // HH_TUSSEN=<bestand>: het uitgerekende licht bewaren en hergebruiken (alleen het inpakken opnieuw)
  const mid = process.env.HH_TUSSEN;
  const saved = [S.hA, S.hB, S.ao, S.texOK, S.dA, S.dB];
  if (mid && fs.existsSync(mid)) {
    const buf = fs.readFileSync(mid);
    let o = 0;
    for (const a of saved) {
      new Uint8Array(a.buffer).set(buf.subarray(o, o + a.buffer.byteLength));
      o += a.buffer.byteLength;
    }
  } else await trace();
  async function trace() {
  await run("place");
  let okN = 0;
  for (let i = 0; i < texels; i++) okN += S.texOK[i];
  log(`${((100 * okN) / texels).toFixed(0)}% van de meetpunten ligt vrij`);
  fillHoles(charts, chI, S.texOK, []);
  await run("direct");
  log("lampen en maan klaar");
  fillHoles(charts, chI, S.texOK, [S.dA, S.dB]);
  await run("first", Math.max(12, RAYS >> 2));
  fillHoles(charts, chI, S.texOK, [S.gA, S.gB]);
  log("eerste weerkaatsing klaar");
  await run("last", RAYS);
  log("tweede weerkaatsing klaar");
  if (mid) fs.writeFileSync(mid, Buffer.concat(saved.map((a) => Buffer.from(new Uint8Array(a.buffer).slice()))));
  }
  for (const w of workers) void w.terminate();
  // som van direct en teruggekaatst
  for (let i = 0; i < texels * 3; i++) {
    S.hA[i] += S.dA[i];
    S.hB[i] += S.dB[i];
  }
  smooth(chI, nC, S);
  fillHoles(charts, chI, S.texOK, [S.hA, S.hB], S.ao);

  // 5. vastleggen in 8 bits, krimpen waar het licht gelijk is, en onzichtbare vlakken weglaten
  const enc = (x, r) => Math.max(0, Math.min(255, 255 * Math.sqrt(Math.max(0, x) / r)));
  const px = new Float32Array(texels * 7);
  for (let i = 0; i < texels; i++) {
    for (let k = 0; k < 3; k++) {
      px[i * 7 + k] = enc(S.hA[i * 3 + k], RANGE_A);
      px[i * 7 + 3 + k] = enc(S.hB[i * 3 + k], RANGE_B);
    }
    px[i * 7 + 6] = 255 * S.ao[i];
  }
  const out = [];
  let culled = 0;
  for (let c = 0; c < nC; c++) {
    const [w, h, off, t0, tc] = chI.subarray(c * 6, c * 6 + 6);
    let vis = false;
    for (let k = off; k < off + w * h && !vis; k++) vis = !!S.texOK[k];
    if ((!vis || S.seen[c] === 0) && !parts[charts[c].part].xf) {
      out.push(null);
      culled += tc;
      continue;
    }
    out.push(shrink(px.subarray(off * 7, (off + w * h) * 7), w, h));
  }
  log(`${culled} driehoeken zie je nooit en vervallen`);

  // 6. alles in een plaat: eerst de grote kaartjes in rijen, dan de punten (gesorteerd, gelijke samen)
  const W = 2048;
  const points = new Map();
  const rects = [];
  let sumArea = 0;
  out.forEach((r, c) => {
    if (!r) return;
    if (r.w * r.h === 1) {
      const q = Array.from(r.d, (x, i) => (i === 6 ? Math.round(x / 6) * 6 : Math.round(x / 3) * 3));
      const key = q.join(",");
      let e = points.get(key);
      if (!e) points.set(key, (e = { q, list: [] }));
      e.list.push(c);
    } else {
      rects.push(c);
      sumArea += r.w * r.h;
    }
  });
  for (const c of rects) {
    const r = out[c];
    if (r.w > W) throw new Error("kaartje breder dan de plaat");
    // liggend: minder verlies in de rijen
    if (r.h > r.w && r.h <= W) {
      const d = new Float32Array(r.d.length);
      for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) for (let k = 0; k < 7; k++) d[(i * r.h + j) * 7 + k] = r.d[(j * r.w + i) * 7 + k];
      out[c] = { w: r.h, h: r.w, d, flip: true };
    }
  }
  // even hoge bij elkaar; de smalle strookjes op helderheid, zodat ze op hun buren lijken (scheelt
  // fouten en grootte bij het comprimeren)
  const mean = new Float32Array(nC);
  for (const c of rects) {
    const r = out[c];
    for (let i = 0; i < r.d.length; i += 7) mean[c] += r.d[i + 1] + 2 * r.d[i + 4];
    mean[c] /= r.w * r.h;
  }
  rects.sort((a, b) => out[b].h - out[a].h || (out[a].h > 4 ? out[b].w - out[a].w : mean[a] - mean[b]) || a - b);
  // hoogte van de skyline: rijen per hoogte
  const at = new Int32Array(nC * 2);
  let x = 0, y = 0, row = 0;
  for (const c of rects) {
    const r = out[c];
    if (x + r.w > W) {
      y += row;
      x = 0;
      row = 0;
    }
    at[c * 2] = x;
    at[c * 2 + 1] = y;
    x += r.w;
    row = Math.max(row, r.h);
  }
  y += row;
  const lum = (q) => q[3] * 4 + q[4] * 4 + q[5] * 4 + q[0] + q[1] + q[2];
  // punten: gesorteerd op licht en dan op donkerte, in blokjes van 8 x 8 (zo lijken buren op elkaar)
  const plist = [...points.values()].sort((a, b) => lum(a.q) - lum(b.q));
  y = Math.ceil(y / 8) * 8;
  const y0 = y;
  for (let i = 0; i < plist.length; i += 64) {
    const blk = plist.slice(i, i + 64).sort((a, b) => a.q[6] - b.q[6]);
    const n = i / 64, bx = (n % (W / 8)) * 8, by = y0 + Math.floor(n / (W / 8)) * 8;
    blk.forEach((e, j) => {
      e.x = bx + (j % 8);
      e.y = by + (j >> 3);
      for (const c of e.list) {
        at[c * 2] = e.x;
        at[c * 2 + 1] = e.y;
      }
    });
    y = by + 8;
  }
  const H = Math.ceil(y / 4) * 4;
  log(`plaat ${W} x ${H}: ${rects.length} kaartjes (${sumArea} punten), ${plist.length} losse punten voor ${[...points.values()].reduce((s, e) => s + e.list.length, 0)} vlakken`);
  const A = Buffer.alloc(W * H * 3), B = Buffer.alloc(W * H * 3), O = Buffer.alloc(W * H);
  const put = (X, Y, d, o) => {
    const i = Y * W + X;
    for (let k = 0; k < 3; k++) {
      A[i * 3 + k] = Math.round(d[o + k]);
      B[i * 3 + k] = Math.round(d[o + 3 + k]);
    }
    O[i] = Math.round(d[o + 6]);
  };
  for (const e of plist) put(e.x, e.y, e.q, 0);
  for (const c of rects) {
    const r = out[c];
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) put(at[c * 2] + i, at[c * 2 + 1] + j, r.d, (j * r.w + i) * 7);
  }

  // 7. per hoekpunt de plek in de plaat, in achtste texels, en per mesh de overgebleven driehoeken
  const bufs = [];
  let len = 0;
  const push = (u8) => {
    const o = len;
    bufs.push(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength));
    len += u8.byteLength;
    const pad = (4 - (len % 4)) % 4;
    if (pad) bufs.push(Buffer.alloc(pad));
    len += pad;
    return [o, u8.byteLength];
  };
  const recs = parts.map((p) => {
    const n = p.rec.count;
    const uv = new Uint16Array(n * 2);
    for (let i = 0; i < n; i++) {
      const c = p.vChart[i];
      if (c < 0 || !out[c]) continue;
      const r = out[c], o = c * 16;
      const dx = p.P[i * 3] - ch[o], dy = p.P[i * 3 + 1] - ch[o + 1], dz = p.P[i * 3 + 2] - ch[o + 2];
      let fx = (dx * ch[o + 3] + dy * ch[o + 4] + dz * ch[o + 5]) / ch[o + 9], fy = (dx * ch[o + 6] + dy * ch[o + 7] + dz * ch[o + 8]) / ch[o + 10];
      fx = Math.max(0, Math.min(1, fx));
      fy = Math.max(0, Math.min(1, fy));
      if (r.flip) [fx, fy] = [fy, fx];
      uv[i * 2] = Math.round((at[c * 2] + 0.5 + fx * (r.w - 1)) * 8);
      uv[i * 2 + 1] = Math.round((at[c * 2 + 1] + 0.5 + fy * (r.h - 1)) * 8);
    }
    const e = { uv: push(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(uv.buffer), n, 4)) };
    const keep = [];
    for (let i = 0; i < p.idx.length; i += 3) if (out[triChart0[p.tri0 + i / 3]]) keep.push(p.idx[i], p.idx[i + 1], p.idx[i + 2]);
    if (keep.length < p.idx.length) {
      const ix = p.rec.i32 ? new Uint32Array(keep) : new Uint16Array(keep);
      e.icount = keep.length;
      e.idx = keep.length ? push(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ix.buffer), ix.length, p.rec.i32 ? 4 : 2)) : [0, 0];
    }
    return e;
  });
  const head = Buffer.from(JSON.stringify({ merk: worldMark(json), w: W, h: H, rangeA: RANGE_A, rangeB: RANGE_B, static: nStatic, titel: Buffer.from(S.titlePvs.slice(0, S.pvsBytes[0])).toString("base64"), meshes: recs }), "utf8");
  const start = Buffer.alloc(8);
  start.write("HHL1", 0, "ascii");
  start.writeUInt32LE(head.length, 4);
  const pad = Buffer.alloc((4 - ((8 + head.length) % 4)) % 4);
  const gz = zlib.gzipSync(Buffer.concat([start, head, pad, ...bufs]), { level: 9 });
  fs.writeFileSync(new URL("licht.pack", dir), gz);
  // de plaatjes met Pillow
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hhlicht-"));
  // helderheid en kleur (YCoCg) in aparte grijze platen: gewone WebP halveert de kleur, en dan lekt
  // die tussen kaartjes die in de plaat toevallig naast elkaar liggen
  const N = W * H;
  const YA = Buffer.alloc(N), YB = Buffer.alloc(N), KL = Buffer.alloc(N * 4, 128);
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  [[A, YA, 0], [B, YB, 2]].forEach(([src, y, k]) => {
    for (let i = 0; i < N; i++) {
      const r = src[i * 3], g = src[i * 3 + 1], b = src[i * 3 + 2];
      y[i] = byte((r + 2 * g + b) / 4);
      KL[k * N + i] = byte((r - b) / 2 + 128);
      KL[(k + 1) * N + i] = byte((2 * g - r - b) / 4 + 128);
    }
  });
  fs.writeFileSync(path.join(tmp, "a"), YA);
  fs.writeFileSync(path.join(tmp, "b"), YB);
  fs.writeFileSync(path.join(tmp, "kleur"), KL);
  fs.writeFileSync(path.join(tmp, "o"), O);
  const py = `
import sys
from PIL import Image
t, w, h, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
for n, q in (("a", 90), ("b", 90), ("kleur", 90), ("o", 78)):
    k = 4 if n == "kleur" else 1
    Image.frombytes("L", (w, h * k), open(t + "/" + n, "rb").read()).save(out + "licht_" + n + ".webp", "WEBP", quality=q, method=6)
`;
  for (const exe of [process.env.PYTHON, "python3", "python", "py"].filter(Boolean)) {
    try {
      execFileSync(exe, ["-c", py, tmp, String(W), String(H), fileURLToPath(dir)], { stdio: ["ignore", "inherit", "pipe"] });
      break;
    } catch (e) {
      if (exe === "py") throw e;
    }
  }
  if (process.env.HH_PLATEN) fs.cpSync(tmp, process.env.HH_PLATEN, { recursive: true });
  fs.rmSync(tmp, { recursive: true });
  const kb = (f) => `${f} ${(fs.statSync(new URL(f, dir)).size / 1024).toFixed(0)} kB`;
  log(["licht.pack", "licht_a.webp", "licht_b.webp", "licht_kleur.webp", "licht_o.webp"].map(kb).join(", "));
}

/** Vingerafdruk van de wereld: dezelfde berekening als in src/render/lightmap.ts. */
function worldMark(json) {
  let h = 2166136261;
  const add = (x) => {
    h = Math.imul(h ^ (Math.round(x * 100) | 0), 16777619);
  };
  const rec = (r) => {
    add(r.count);
    add(r.icount);
    for (let k = 0; k < 3; k++) add(r.origin[k]);
  };
  for (const c of json.chunks) for (const b of c.batches) rec(b);
  for (const m of json.meshes) for (const p of m.parts) rec(p);
  for (const l of json.lamps) for (let k = 0; k < 3; k++) add(l.pos[k]);
  return (h >>> 0).toString(16);
}

/**
 * Zichtbaarheid per plek (src/engine/visibility.ts) uit dezelfde kijkstralen: welke vakken zie je
 * vanaf elke cel. De cellen zelf (waar je kunt staan) blijven die van tools/bake_pvs.mjs.
 */
function writeVisibility(dir, json, S) {
  const url = new URL("pvs.bin", dir);
  const buf = zlib.gunzipSync(fs.readFileSync(url));
  const n = buf.readUInt32LE(4), bytes = buf.readUInt32LE(8);
  const [cw, ch] = json.chunk;
  const at = new Map(json.chunks.map((c, i) => [c.cell.join(","), i]));
  const glass = [];
  json.chunks.forEach((c, i) => {
    if (!c.batches.some((b) => b.kind === "opaque")) glass.push(i);
  });
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const row = S.pvs.slice(i * bytes, (i + 1) * bytes);
    const add = (k) => (row[k >> 3] |= 1 << (k & 7));
    // het eigen vak en wat eraan grenst altijd (heel dichtbij, onder je voeten, vlak naast een deur)
    const x = S.eyes[i * 3], y = S.eyes[i * 3 + 1], z = S.eyes[i * 3 + 2];
    for (const dx of [-0.5, 1, 2.5]) for (const dy of [-0.3, 1.6, 3.2]) for (const dz of [-0.5, 1, 2.5]) {
      const k = at.get([Math.floor((x + dx) / cw), Math.floor((y + dy) / ch), Math.floor((z + dz) / cw)].join(","));
      if (k !== undefined) add(k);
    }
    glass.forEach(add);
    let any = 0;
    for (const v of S.pvs.subarray(i * bytes, (i + 1) * bytes)) any |= v;
    // een cel zonder vrije plek (in een muur): laat de oude staan
    if (any) buf.set(row, 16 + i * (12 + bytes) + 12);
    for (let k = 0; k < bytes; k++) for (let v = buf[16 + i * (12 + bytes) + 12 + k]; v; v &= v - 1) sum++;
  }
  fs.writeFileSync(url, zlib.gzipSync(buf, { level: 9 }));
  console.log(`         pvs.bin: gemiddeld ${(sum / n).toFixed(0)} van ${json.chunks.length} vakken te zien`);
}

/** Alle plekken waar je kunt staan: de cellen van de zichtbaarheid (pvs.bin, tools/bake_pvs.mjs). */
function eyePoints(dir) {
  const buf = zlib.gunzipSync(fs.readFileSync(new URL("pvs.bin", dir)));
  const n = buf.readUInt32LE(4), bytes = buf.readUInt32LE(8);
  const out = shared(Float32Array, n * 3);
  for (let i = 0; i < n; i++) {
    const o = 16 + i * (12 + bytes);
    out.set([buf.readInt32LE(o) * 2, buf.readInt32LE(o + 4) * 1.5, buf.readInt32LE(o + 8) * 2], i * 3);
  }
  return out;
}

/** Twaalf plekken op de baan van de camera van het titelscherm (src/ui/title.ts). */
function titlePoints() {
  const src = fs.readFileSync(new URL("../src/ui/title.ts", import.meta.url), "utf8");
  const get = (n) => src.match(new RegExp(`const ${n} = new THREE\\.Vector3\\(([^)]*)\\)`))[1].split(",").map(Number);
  const a = get("CAM_A"), b = get("CAM_B");
  const out = shared(Float32Array, 36);
  for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = a[k] + ((b[k] - a[k]) * i) / 11;
  return out;
}

/** Richting van een tl-buis: de lange kant van het armatuur ligt langs x of z. */
function tubeAxis(l, tv, mat, materials, nTri) {
  if (l.fixture !== "tube") return [0, 0, 0];
  if (!tubeAxis.boxes) {
    tubeAxis.boxes = [];
    for (let i = 0; i < nTri; i++) {
      if (materials[mat[i]]?.type !== "lamp") continue;
      const o = i * 9;
      tubeAxis.boxes.push([tv[o], tv[o + 1], tv[o + 2], Math.max(Math.abs(tv[o + 3]), Math.abs(tv[o + 6])), Math.max(Math.abs(tv[o + 5]), Math.abs(tv[o + 8]))]);
    }
  }
  let ex = 0, ez = 0;
  for (const b of tubeAxis.boxes) {
    if (Math.abs(b[0] - l.pos[0]) > 1 || Math.abs(b[1] - l.pos[1]) > 0.6 || Math.abs(b[2] - l.pos[2]) > 1) continue;
    ex = Math.max(ex, b[3]);
    ez = Math.max(ez, b[4]);
  }
  return ex >= ez ? [1, 0, 0] : [0, 0, 1];
}

/** Meetpunten die in iets anders zitten: het gemiddelde van de vrije buren in hetzelfde kaartje. */
function fillHoles(charts, chI, ok, arrs, ao) {
  for (let c = 0; c < charts.length; c++) {
    const w = chI[c * 6], h = chI[c * 6 + 1], off = chI[c * 6 + 2], n = w * h;
    let bad = 0;
    for (let k = off; k < off + n; k++) if (!ok[k]) bad++;
    if (!bad || bad === n) continue;
    const have = new Uint8Array(n);
    for (let k = 0; k < n; k++) have[k] = ok[off + k];
    for (let it = 0; it < w + h && bad > 0; it++) {
      const add = [];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (have[k]) continue;
        const nbs = [];
        if (i > 0 && have[k - 1]) nbs.push(k - 1);
        if (i < w - 1 && have[k + 1]) nbs.push(k + 1);
        if (j > 0 && have[k - w]) nbs.push(k - w);
        if (j < h - 1 && have[k + w]) nbs.push(k + w);
        if (nbs.length) add.push([k, nbs]);
      }
      if (!add.length) break;
      for (const [k, nbs] of add) {
        for (const a of arrs) for (let q = 0; q < 3; q++) {
          let s = 0;
          for (const m of nbs) s += a[(off + m) * 3 + q];
          a[(off + k) * 3 + q] = s / nbs.length;
        }
        if (ao) ao[off + k] = nbs.reduce((s, m) => s + ao[off + m], 0) / nbs.length;
      }
      for (const [k] of add) {
        have[k] = 1;
        bad--;
      }
    }
  }
}

/** Ruis van het teruggekaatste licht weg: 3 x 3 gewogen, alleen tussen vrije punten van hetzelfde kaartje. */
function smooth(chI, nC, S) {
  for (let c = 0; c < nC; c++) {
    const w = chI[c * 6], h = chI[c * 6 + 1], off = chI[c * 6 + 2];
    if (w * h < 4) continue;
    const a0 = S.ao.slice(off, off + w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (!S.texOK[off + j * w + i]) continue;
      let v = 0, s = 0;
      for (let y = Math.max(0, j - 1); y <= Math.min(h - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(w - 1, i + 1); x++) {
        if (!S.texOK[off + y * w + x]) continue;
        const f = (x === i ? 2 : 1) * (y === j ? 2 : 1);
        v += a0[y * w + x] * f;
        s += f;
      }
      S.ao[off + j * w + i] = v / s;
    }
    for (const [T, dir] of [[S.hA, S.dA], [S.hB, S.dB]]) {
      const src = new Float32Array(w * h * 3);
      // alleen het teruggekaatste deel vervagen: de schaduwranden van de lampen blijven scherp
      for (let k = 0; k < w * h * 3; k++) src[k] = T[off * 3 + k] - dir[off * 3 + k];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (!S.texOK[off + k]) continue;
        let r = 0, g = 0, b = 0, s = 0;
        for (let y = Math.max(0, j - 1); y <= Math.min(h - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(w - 1, i + 1); x++) {
          const q = y * w + x;
          if (!S.texOK[off + q]) continue;
          const f = (x === i ? 2 : 1) * (y === j ? 2 : 1);
          r += src[q * 3] * f; g += src[q * 3 + 1] * f; b += src[q * 3 + 2] * f;
          s += f;
        }
        const o = (off + k) * 3;
        T[o] = r / s + dir[o]; T[o + 1] = g / s + dir[o + 1]; T[o + 2] = b / s + dir[o + 2];
      }
    }
  }
}

/** Kleinste kaartje dat het licht nog goed genoeg weergeeft (bilineair teruggerekend). */
function shrink(d, w, h) {
  const TOL = [7, 7, 7, 4, 4, 4, 14];
  let cur = { w, h, d };
  const sample = (r, fx, fy, k) => {
    const x = fx * (r.w - 1), y = fy * (r.h - 1);
    const x0 = Math.min(r.w - 1, Math.floor(x)), y0 = Math.min(r.h - 1, Math.floor(y));
    const x1 = Math.min(r.w - 1, x0 + 1), y1 = Math.min(r.h - 1, y0 + 1);
    const a = x - x0, b = y - y0;
    return (r.d[(y0 * r.w + x0) * 7 + k] * (1 - a) + r.d[(y0 * r.w + x1) * 7 + k] * a) * (1 - b) + (r.d[(y1 * r.w + x0) * 7 + k] * (1 - a) + r.d[(y1 * r.w + x1) * 7 + k] * a) * b;
  };
  const make = (nw, nh) => {
    const r = { w: nw, h: nh, d: new Float32Array(nw * nh * 7) };
    if (nw === 1 || nh === 1) {
      // gemiddelde over de weggevallen richting(en)
      const cnt = new Float32Array(nw * nh);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const x = nw === 1 ? 0 : Math.round((i / Math.max(1, w - 1)) * (nw - 1)), y = nh === 1 ? 0 : Math.round((j / Math.max(1, h - 1)) * (nh - 1));
        cnt[y * nw + x]++;
        for (let k = 0; k < 7; k++) r.d[(y * nw + x) * 7 + k] += d[(j * w + i) * 7 + k];
      }
      for (let i = 0; i < nw * nh; i++) for (let k = 0; k < 7; k++) r.d[i * 7 + k] /= Math.max(1, cnt[i]);
      return r;
    }
    const src = { w, h, d };
    for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) for (let k = 0; k < 7; k++) r.d[(j * nw + i) * 7 + k] = sample(src, i / (nw - 1), j / (nh - 1), k);
    return r;
  };
  const good = (r) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const fx = w > 1 ? i / (w - 1) : 0, fy = h > 1 ? j / (h - 1) : 0;
      for (let k = 0; k < 7; k++) if (Math.abs(sample(r, fx, fy, k) - d[(j * w + i) * 7 + k]) > TOL[k]) return false;
    }
    return true;
  };
  if (w * h === 1) return { w: 1, h: 1, d: Float32Array.from(d) };
  const one = make(1, 1);
  if (good(one)) return one;
  const half = (n) => (n <= 1 ? 1 : n === 2 ? 1 : Math.max(2, Math.ceil(n / 2)));
  for (let it = 0; it < 6; it++) {
    const tryW = cur.w > 1 ? make(half(cur.w), cur.h) : null;
    if (tryW && good(tryW)) {
      cur = tryW;
      continue;
    }
    const tryH = cur.h > 1 ? make(cur.w, half(cur.h)) : null;
    if (tryH && good(tryH)) {
      cur = tryH;
      continue;
    }
    break;
  }
  return cur;
}

if (isMainThread) await main();
