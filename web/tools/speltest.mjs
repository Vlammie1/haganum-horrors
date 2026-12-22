// Speelt het spel na zonder beeld en controleert of alles werkt wat je nodig hebt om te winnen.
//   node tools/speltest.mjs [onderdeel ...]     (zonder onderdeel: alles, tegelijk)
// Onderdelen: sleutels, uitgangen, hulp, angst, kasten, deuren, kind, jacht. Vereist een draaiende
// dev-server (HH_NOHMR=1 npm run dev -- --port 5199); HH_URL=<adres> kiest een andere.
// De wereld en de regie zijn echt; alleen de tijd loopt sneller (G.tick zonder te tekenen).
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";

const PARTS = {
  // Elke ronde liggen sleutels en hulpmiddelen ergens anders: kun je er altijd bij, en pakt E ze op?
  async sleutels(t) {
    const { D, P, check, info, grab } = t;
    let keys = 0, tools = 0;
    const bad = [];
    for (let round = 0; round < 12; round++) {
      P.keys.length = 0;
      P.global_position = t.start.clone();
      D.spread_keys();
      D.spread_tools();
      const need = [...new Set(D.builder.doors.flatMap((d) => d.keys_needed ?? []))];
      const ks = D.builder.pickups.filter((k) => !k.freed && need.includes(k.key_id));
      if (ks.length !== need.length) bad.push(`ronde ${round}: ${ks.length} van ${need.length} sleutels`);
      for (const k of ks) {
        const lv = D.builder.level_by_id(k.key_id.slice("sleutel_".length));
        if (lv?.elevation !== undefined && Math.abs(k.global_position.y - lv.elevation) > 2) bad.push(`${k.key_id} op de verkeerde verdieping`);
        const at = k.global_position.clone();
        if (!grab(k)) bad.push(`${k.key_id} niet te pakken op ${t.f(at)} (${D.room_at(at.clone().setY(at.y + 0.3))?.id})`);
        else if (!P.has_key(k.key_id)) bad.push(`${k.key_id} gepakt maar niet in je zak`);
        keys++;
      }
      const list = t.objs(D).tools();
      if (list.length !== 8) bad.push(`ronde ${round}: ${list.length} van 8 hulpmiddelen`);
      for (const k of list) {
        const at = k.global_position.clone();
        if (!grab(k)) bad.push(`${k.kind} niet te pakken op ${t.f(at)} (${D.room_at(at.clone().setY(at.y + 0.3))?.id})`);
        tools++;
      }
    }
    info(`${keys} sleutels en ${tools} hulpmiddelen geprobeerd in 12 rondes`);
    check(bad.length === 0, "elke sleutel en elk hulpmiddel is te bereiken en op te pakken", bad.slice(0, 12).join("\n      "));
  },

  // De uitgangen: dicht met drie sleutels, open met vier, en dan buiten door de poort.
  async uitgangen(t) {
    const { D, P, check, tick, G } = t;
    D.clear_teachers();
    const need = [...new Set(D.builder.doors.flatMap((d) => d.keys_needed ?? []))];
    const exits = D.builder.doors.filter((d) => (d.keys_needed ?? []).length);
    check(need.length === 4 && exits.length > 0, `${exits.length} uitgangen vragen ${need.length} sleutels`);
    const three = [];
    const four = [];
    for (const d of exits) {
      P.keys.length = 0;
      for (const k of need.slice(0, 3)) P.keys.push(k);
      d.interact(P);
      await tick(60);
      if (d.is_open) three.push(d.id);
      P.keys.push(need[3]);
      d.interact(P);
      await tick(90);
      if (!d.is_open) four.push(d.id);
    }
    check(!three.length, "met drie sleutels blijft elke uitgang dicht", three.join(", "));
    check(!four.length, "met vier sleutels gaat elke uitgang open", four.join(", "));
    let out = false;
    const { Events } = await import("/src/engine/core.ts");
    Events.escaped.connect(() => (out = true));
    const b = D.builder.bounds;
    D.explore = false;
    P.frozen = false;
    P.global_position = new t.V(b[2] + 8, 0.2, (b[1] + b[3]) / 2);
    await tick(20);
    check(out && D.over, "op straat ben je ontsnapt");
  },

  // Radar, wekker, drank, zaklamp.
  async hulp(t) {
    const { D, P, G, check, tick, V } = t;
    const m = await t.monster(new V(38, 0.1, 22));
    P.global_position = new V(60, 0.1, 22);
    for (const k of ["radar", "wekker", "drank", "zaklamp"]) P.add_tool(k);
    P.toggle_radar();
    m._physics_on = false;
    await tick(5);
    check(P.radar_on && Math.abs(P.radar_monster_dist - 22) < 1, "de radar meet de afstand tot het monster", `${P.radar_monster_dist}`);
    P.toggle_radar();
    P.stamina = 1;
    P.drink();
    check(P.stamina === P.stamina_max && P.boost_time > 20, "energiedrank vult je uithouding");
    const near = P.flashlight.spot_range;
    if (!P.light_visible()) P.toggle_flashlight();
    check(P.light_visible() && near > 0, "de zaklamp gaat aan");
    P.toggle_flashlight();
    m._physics_on = true;
    m.state = 0;
    m._has_target = false;
    P.look_at_yaw_pitch(-90, 5);
    await tick(2);
    P.throw_alarm();
    check(!P.has_tool("wekker"), "de wekker is gegooid");
    P.global_position = new V(75, 8.9, 22);
    let best = 99, clock = null;
    const { Events } = await import("/src/engine/core.ts");
    Events.lure.connect((p) => (clock = p.clone()));
    for (let i = 0; i < 45; i++) {
      await tick(60);
      if (clock) best = Math.min(best, m.position.distanceTo(clock));
    }
    check(!!clock && best < 2.5, "het monster komt op de wekker af", `dichtst ${best.toFixed(1)} m`);
  },

  // Hoe dichtbij het monster is: hartslag en angst volgen de afstand, omhoog en omlaag.
  async angst(t) {
    const { D, P, check, tick, V, info } = t;
    const m = await t.monster(new V(80, 4.7, 22));
    m._physics_on = false;
    P.global_position = new V(30, 4.7, 22);
    const row = [];
    for (const d of [48, 35, 25, 15, 8, 4]) {
      m.position.set(30 + d, 4.7, 22);
      await tick(60 * 9);
      row.push([d, +D.fear.toFixed(2), +D._body_sounds.heart_level.toFixed(2)]);
    }
    info("afstand, angst, hartslag: " + JSON.stringify(row));
    check(row[0][1] === 0 && row.at(-1)[1] > 0.95 && row.every((r, i) => !i || r[1] > row[i - 1][1]), "de hartslag stijgt met elke stap dichterbij");
    m.position.set(78, 4.7, 22);
    let s = 0;
    while (D.fear > 0.1 && s < 60) {
      await tick(30);
      s += 0.5;
    }
    check(s < 14, "is het monster weg, dan wordt je hart binnen 14 seconden rustig", `${s} s`);
    m.position.set(38, 8.9, 22);
    await tick(600);
    const up = D.fear;
    m.position.set(38, 4.7, 22);
    await tick(600);
    check(up < D.fear, "door de vloer heen telt het monster als verder weg", `${up.toFixed(2)} tegen ${D.fear.toFixed(2)}`);
  },

  // Na een jacht de kast in: het monster zoekt even en gaat dan echt weg.
  async kasten(t) {
    const { D, P, G, check, tick, info } = t;
    const spots = G.objects("hide_spot.gd").map((o) => o.root.userData.port);
    const slow = [], times = [], caught = [];
    let near = 0, total = 0;
    for (let i = t.part; i < spots.length; i += t.parts) {
      const s = spots[i];
      const ex = s.exit_position();
      const from = D._patrol
        .map((q) => q.pos)
        .filter((q) => Math.abs(q.y - ex.y) < 1 && q.distanceTo(ex) > 5 && q.distanceTo(ex) < 20)
        .sort((a, b) => a.distanceTo(ex) - b.distanceTo(ex))
        .find((q) => D._reachable(q, ex, []));
      if (!from) continue;
      P.global_position = ex.clone();
      const m = await t.monster(from);
      m.state = 2;
      m.awareness = 1.5;
      m.last_seen.copy(ex);
      await tick(40);
      s.occupied = false;
      s.interact(P);
      let gone = null;
      for (let q = 0; q < 120 * 4; q++) {
        await tick(15);
        const d = m.position.distanceTo(ex);
        if (d < 6) near += 0.25;
        else if (gone === null && q > 16) gone = q / 4;
        total += 0.25;
      }
      if (D.over) caught.push(i);
      times.push(gone ?? 999);
      if (gone === null || gone > 25) slow.push(`kast ${i}: ${gone ?? "nooit"}`);
      D.over = false;
      if (P.hidden_in) s.interact(P);
      s.occupied = false;
      await tick(5);
    }
    times.sort((a, b) => a - b);
    info(`${times.length} kasten: weg na ${times[0]} tot ${times.at(-1)} s (mediaan ${times[times.length >> 1]}); ${((100 * near) / total).toFixed(0)}% van twee minuten binnen 6 m`);
    check(!slow.length, "het monster is binnen 25 seconden weg bij elke kast", slow.join(", "));
    check(!caught.length, "wie stil in het donker zit, wordt niet gevonden", caught.join(", "));
  },

  // Een deur die op slot zit, gaat niet open voor het monster (dan was je zonder sleutels buiten).
  async deuren(t) {
    const { D, P, check, tick, V, info } = t;
    P.global_position = new V(75, 8.9, 22);
    const locked = D.builder.doors.filter((d) => d.locked);
    const open = [];
    for (const d of locked) {
      const c = d.global_position;
      const p = t.nav.map_get_closest_point(c.clone());
      if (p.distanceTo(c) > 1.6) continue;
      const m = await t.monster(p);
      m._leave_t = 0;
      m.state = 0;
      m.go_to(p.clone().add(new V(4, 0, 0)));
      await tick(120);
      if (d.is_open) open.push(d.id);
    }
    check(!open.length, `geen van de ${locked.length} deuren op slot gaat open voor het monster`, open.join(", "));
    // zwerft het door het hele gebouw?
    const m = await t.monster(new V(58, 0.1, 27));
    // de speler staat hier acht minuten stil en mag gevonden worden; gepakt worden herlaadt de pagina
    m._catch = () => (m._catch_cd = 6);
    const seen = new Set(), floors = new Set();
    let still = 0, worst = 0;
    const last = m.position.clone();
    for (let i = 0; i < 60 * 8; i++) {
      await tick(60);
      const r = D.room_at(m.position.clone().setY(m.position.y + 0.5));
      if (r) seen.add(r.id);
      floors.add(Math.round(m.position.y / 4.4));
      // als kind bij de muur hoort het stil te staan
      if (m.hiding || m.unfolding) still = 0;
      else if (last.distanceTo(m.position) < 0.3) worst = Math.max(worst, ++still);
      else still = 0;
      last.copy(m.position);
    }
    info(`in acht minuten zwerven: ${seen.size} ruimtes, ${floors.size} verdiepingen, langst stil ${worst} s`);
    check(seen.size >= 8 && worst < 20, "het monster zwerft rond en blijft nergens hangen");
  },

  // Verstoppertje: als kind bij de muur tellen, openvouwen als je erop schijnt, en nabootsen.
  async kind(t) {
    const { D, P, check, tick, V } = t;
    const { Events } = await import("/src/engine/core.ts");
    P.global_position = new V(75, 8.9, 22);
    const m = await t.monster(new V(40, 4.7, 22));
    const b = m._body;
    for (let i = 0; i < 600 && !b._built; i++) await new Promise((r) => setTimeout(r, 20));
    check(b._built && Object.keys(b._b).length === 59, "het model is geladen", `${Object.keys(b._b).length} botten`);
    D.over = true;
    m._catch = () => (m._catch_cd = 6);
    const fold = async () => {
      m.hiding = m.unfolding = false;
      m.release(0);
      m.awareness = 0;
      const ok = m.hide_as_child(true);
      await tick(30);
      return ok;
    };
    const top = () => b.head_position().y - m.position.y;
    check((await fold()) && top() < 1.35, "het klapt in tot een kind", `hoofd op ${top().toFixed(2)} m`);
    const stood = m.position.clone();
    await tick(180);
    check(m.hiding && m._voice._count_n >= 1 && m.position.distanceTo(stood) < 0.05, "het staat stil te tellen");
    let at = null;
    for (let k = 0; k < 16 && !at; k++) {
      const c = t.nav.map_get_closest_point(stood.clone().add(new V(Math.cos((k * Math.PI) / 8) * 5, 0, Math.sin((k * Math.PI) / 8) * 5)));
      P.global_position = c.clone();
      await tick(2);
      if (c.distanceTo(stood) > 4 && m._free_line(stood.clone().add(new V(0, 1.1, 0)))) at = c;
    }
    P.frozen = true;
    await tick(60);
    await fold();
    await tick(120);
    check(at && m.hiding, "in het donker op 5 m merkt het je niet");
    const d = m.position.clone().sub(P.global_position);
    P.look_at_yaw_pitch((Math.atan2(-d.x, -d.z) * 180) / Math.PI, -8);
    if (!P.light_visible()) P.toggle_flashlight();
    // de lamp draait pas bij het tekenen mee; hier wordt niet getekend
    for (let i = 0; i < 3; i++) { P.render_begin(1, 1); P.render_end(); }
    let s = 0;
    while (s < 4 && !m.unfolding) { await tick(6); s += 0.1; }
    const far = m.position.distanceTo(P.global_position);
    check(m.unfolding && s > 0.5, "met je lamp erop vouwt het zich open", `na ${s.toFixed(1)} s, op ${far.toFixed(1)} m, lamp aan ${P.light_visible()}, raak ${m._lit_by_flashlight(far)}, vrij ${m._free_line(m.position.clone().add(new V(0, 1.1, 0)))}`);
    let low = 9;
    s = 0;
    while (s < 6 && m.unfolding) {
      await tick(3);
      s += 0.05;
      low = Math.min(low, b.hand_position().y - m.position.y);
    }
    check(b.unfold >= 1 && s > 2 && m.state === 2 && top() > 1.8, "daarna staat het er helemaal en jaagt het", `na ${s.toFixed(1)} s, hoofd op ${top().toFixed(2)} m`);
    check(low > 0, "de handen gaan bij het openvouwen niet door de vloer", low.toFixed(2));
    if (P.light_visible()) P.toggle_flashlight();
    P.global_position = new V(75, 8.9, 22);
    await fold();
    m._voice._count_n = 9;
    m._voice._count_t = 0;
    await tick(60 * 11);
    check(!m.hiding && !m.unfolding && b.unfold >= 1, "klaar met tellen: het vouwt zich vanzelf open");
    m.release(0);
    m._wait = 999;
    await tick(5);
    const v = m._voice, plays = [];
    v._echo_player.play = () => plays.push(1);
    Events.player_step.emit("step_tile");
    await tick(40);
    const before = plays.length;
    v._echo_left = 9;
    Events.player_step.emit("step_tile");
    await tick(40);
    check(before === 0 && plays.length === 1, "een stap van jou krijgt alleen in zo'n tijdje een echo", `${before}, ${plays.length}`);
    D.over = false;
    P.frozen = false;
  },

  // Een jacht: het monster haalt je in als je stilstaat, en grijpt je ook achter de tafels.
  async jacht(t) {
    const { D, P, G, check, tick } = t;
    const spots = G.objects("hide_spot.gd").map((o) => o.root.userData.port);
    const free = [];
    for (const i of [2, 18, 31, 37, 4, 20, 21, 9]) {
      const ex = spots[i].exit_position();
      const from = D._patrol.map((q) => q.pos).filter((q) => Math.abs(q.y - ex.y) < 1.5).sort((a, b) => a.distanceTo(ex) - b.distanceTo(ex))[0];
      P.global_position = ex.clone();
      const m = await t.monster(from);
      let c = false;
      m._catch = () => { c = true; m._catch_cd = 6; };
      m.state = 2;
      m.awareness = 1.5;
      m.last_seen.copy(ex);
      for (let k = 0; k < 60 * 20 && !c; k++) {
        await tick(1);
        P.global_position = ex.clone();
      }
      if (!c) free.push(i);
    }
    check(!free.length, "nergens een plek waar het monster je ziet maar niet bij je kan", free.join(", "));
  },
};

// ------------------------------------------------------------------ in de pagina

async function inPage(name, body, part, parts) {
  const G = window.__hh.G, D = G.director, P = D.player, V = P.position.constructor;
  const nav = (await import("/src/engine/nav.ts")).nav();
  const rows = [];
  const tick = async (n) => {
    for (let i = 0; i < n; i++) {
      G.tick(1 / 60);
      await null; await null; await null;
    }
  };
  await tick(60);
  for (let i = 0; i < 4000 && !D._patrol.length; i++) await tick(1);
  D.gate_left = -1;
  if (P.light_visible()) P.toggle_flashlight();
  const start = P.global_position.clone();
  const o = new V();
  const t = {
    G, D, P, V, nav, tick, part, parts, start,
    f: (p) => p.toArray().map((x) => x.toFixed(1)).join(", "),
    info: (s) => rows.push({ info: s }),
    check: (ok, what, detail = "") => rows.push({ ok: !!ok, what, detail: ok ? "" : detail }),
    objs: () => ({ tools: () => [...(window.__groups?.("tool_pickup") ?? [])] }),
    async monster(at) {
      D.clear_teachers();
      D.over = false;
      D.explore = false;
      P.frozen = false;
      D._visit_t = 30;
      const m = D._spawn(Object.values(D.characters).find((c) => c.monster), at.clone());
      await tick(1);
      return m;
    },
    /** Loop ernaartoe, kijk ernaar en druk op E, precies zoals de speler. */
    grab(k) {
      const p = k.global_position.clone();
      const main = nav.map_get_closest_point(start);
      for (const r of [0.6, 0.9, 1.2, 1.5]) for (let a = 0; a < 16; a++) {
        const q = nav.map_get_closest_point(o.set(p.x + Math.cos((a * Math.PI) / 8) * r, p.y, p.z + Math.sin((a * Math.PI) / 8) * r).clone().setY(t.floor(p)));
        if (Math.abs(q.y - t.floor(p)) > 0.4 || Math.hypot(q.x - p.x, q.z - p.z) > 1.7) continue;
        const path = nav.map_get_path(main, q, true);
        if (!path.length || path[path.length - 1].distanceTo(q) > 0.5) continue;
        P.global_position = q.clone();
        const cam = P.global_position.clone().setY(q.y + 1.62);
        const d = p.clone().sub(cam);
        P.look_at_yaw_pitch((Math.atan2(-d.x, -d.z) * 180) / Math.PI, (Math.atan2(d.y, Math.hypot(d.x, d.z)) * 180) / Math.PI);
        P.updateMatrixWorld?.(true);
        P._update_focus();
        if (P._focus === k) {
          k.interact(P);
          return true;
        }
      }
      return false;
    },
    floor(p) {
      let e = -99;
      for (const l of D.builder.data.levels) if (l.elevation <= p.y + 0.3 && l.elevation > e) e = l.elevation;
      return e;
    },
  };
  const w = await import("/src/game/world/common.ts");
  window.__groups = w.get_nodes_in_group;
  try {
    await (0, eval)(`(${body})`)(t);
  } catch (e) {
    rows.push({ ok: false, what: `${name} liep vast`, detail: String(e?.stack ?? e) });
  }
  return rows;
}

const want = process.argv.slice(2);
const jobs = [];
for (const n of want.length ? want : Object.keys(PARTS)) {
  const parts = n === "kasten" ? 4 : 1;
  for (let i = 0; i < parts; i++) jobs.push([n, i, parts]);
}
const base = process.env.HH_URL || "http://127.0.0.1:5199/";
let failed = 0;
async function run([name, part, parts]) {
  const browser = await puppeteer.launch({ executablePath: chromePath(), headless: "shell", protocolTimeout: 300000, args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"], defaultViewport: { width: 320, height: 180 } });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}?still&nointro`, { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 90000 });
    const src = PARTS[name].toString().replace(/^async\s+\w+\s*\(/, "async function (");
    const rows = await page.evaluate(inPage, name, src, part, parts);
    if (errors.length) rows.push({ ok: false, what: "fouten in de pagina", detail: errors.slice(0, 4).join("; ") });
    console.log(`\n${name}${parts > 1 ? ` ${part + 1}/${parts}` : ""}`);
    for (const r of rows) {
      if (r.info) console.log(`   ${r.info}`);
      else console.log(`   ${r.ok ? "goed" : "FOUT"}  ${r.what}${r.detail ? `\n      ${r.detail}` : ""}`);
      if (r.ok === false) failed++;
    }
  } finally {
    await browser.close();
  }
}
const queue = [...jobs];
await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, async () => {
  while (queue.length) {
    const j = queue.shift();
    await run(j).catch((e) => {
      failed++;
      console.log(`\n${j[0]}\n   FOUT  ${e.message}`);
    });
  }
}));
console.log(failed ? `\n${failed} fout` : "\nalles goed");
process.exit(failed ? 1 : 0);
