// How the truck drives. Six sprung wheels carry a heavy body that heaves, pitches, rolls and can
// tip right over. Every wheel has its own patch of ground, its own share of the weight and its own
// depth of mud: spin it and it digs in. One unit is two metres.
{
  const { clamp, lerp, GRASS, SAND, DIRT, GRAVEL } = PuddleWorld;
  const G = 9, WX = 0.49, AXLES = [1.42, -0.82, -1.5], HOOK = [0, 0.02, 2.1]; // an empty truck weighs 1
  // corners of frame, cab and load that can touch the ground: [x, y, z]
  const HULL = [[0.5, -0.06, 2.02], [-0.5, -0.06, 2.02], [0.4, -0.1, -2.05], [-0.4, -0.1, -2.05], [0.3, -0.14, 0.3], [-0.3, -0.14, 0.3], [0.58, 0.66, -1.9], [-0.58, 0.66, -1.9], [0.56, 1.24, 0.4], [-0.56, 1.24, 0.4], [0.5, 0.62, 1.8], [-0.5, 0.62, 1.8]];

  const UPGRADES = {
    winch: {
      name: 'Winch', costs: [60, 160, 320],
      notes: ['No winch. If you bog down, dig or pay for a tow.', 'Hand-me-down winch. 18 m of cable, pulls gently.', 'Hydraulic winch. 28 m of cable, pulls a loaded truck.', 'Expedition winch with a ground anchor. Works even with no tree in sight.'],
      pull: [0, 7, 12, 18], reach: [0, 9, 14, 19], anchor: [0, 0, 0, 1],
    },
    tyres: {
      name: 'Tyres', costs: [50, 130, 260],
      notes: ['Worn road tyres. Hopeless in mud.', 'All-terrain tread.', 'Deep mud lugs.', 'Wide swamp tyres. They float over most of it.'],
      loose: [0, 0.35, 0.65, 0.9], float: [1, 0.8, 0.62, 0.45], width: [0.17, 0.185, 0.205, 0.235],
    },
    lockers: {
      name: 'Differential locks', costs: [140],
      notes: ['Open differentials: one wheel in the air spins, its partner does nothing.', 'Low gear locks both wheels of every axle together.'],
    },
    engine: {
      name: 'Diesel engine', costs: [70, 170, 340],
      notes: ['Tired old six-cylinder.', 'Rebuilt six. Hills get shorter.', 'Turbo diesel.', 'Big V8 turbo diesel. Black smoke, all day.'],
      force: [6.8, 8.2, 10, 12], power: [13, 17, 22, 28], top: [7.6, 8.6, 9.8, 11], burn: [1, 1.05, 1.12, 1.22],
    },
    intake: {
      name: 'Air intake', costs: [40, 100, 200],
      notes: ['A paper filter under the bonnet.', 'Bonnet scoop. More air, more pull.', 'Chrome drum filter on the wing.', 'Twin drum filters and a tall ram stack.'],
      power: [1, 1.07, 1.15, 1.24],
    },
    exhaust: {
      name: 'Exhaust', costs: [40, 95, 190],
      notes: ['One short stack.', 'Tall chrome stack. Freer and louder.', 'Twin stacks.', 'Fat twin stacks. You will be heard.'],
      power: [1, 1.05, 1.1, 1.17],
    },
    suspension: {
      name: 'Suspension', costs: [60, 140, 280],
      notes: ['Leaf springs. Bangs the freight about.', 'New dampers. Kinder to the freight.', 'Long-travel springs. Wheels stay on the ground.', 'Air suspension. Eggs would survive it.'],
      k: [25, 22, 19, 17], zeta: [0.5, 0.62, 0.74, 0.85], travel: [0.22, 0.25, 0.29, 0.33], stop: [1, 0.7, 0.45, 0.3], rest: [0.24, 0.26, 0.29, 0.33],
    },
    wheels: {
      name: 'Wheel size', costs: [60, 150],
      notes: ['Standard wheels.', 'Taller wheels. More room under the axles.', 'Giant wheels. Rocks and ruts shrink.'],
      radius: [0.3, 0.33, 0.365],
    },
    bed: {
      name: 'Cargo bed', costs: [90, 220],
      notes: ['Bare flatbed. Room for one load.', 'Side boards. Room for two loads.', 'High stakes and straps. Room for three loads.'],
      slots: [1, 2, 3], hold: [1, 1.3, 1.7],
    },
    bunk: {
      name: 'Sleeper bunk', costs: [50, 130],
      notes: ['Thin mattress. Eight hours to feel human.', 'Proper mattress and a heater. Seven hours, and you stay fresh longer.', 'Goose down, reading lamp, curtains. Six hours is plenty.'],
      hours: [8, 7, 6], tire: [1, 0.8, 0.62],
    },
    tank: {
      name: 'Fuel tank', costs: [50, 120, 220],
      notes: ['Single small tank.', 'Larger tank.', 'Tanks on both sides.', 'Expedition tanks. Cross the map and back.'],
      size: [90, 130, 180, 250],
    },
    snorkel: {
      name: 'Snorkel', costs: [90, 200],
      notes: ['Water over the bonnet drowns the engine.', 'Raised intake. Fords deep streams.', 'Full snorkel and sealed electrics. Drive through lakes.'],
      depth: [0.85, 1.35, 9],
    },
    lights: {
      name: 'Lights', costs: [45, 110],
      notes: ['Two dim headlights.', 'Bright headlights.', 'Roof light bar. Turns night into day.'],
      power: [1, 1.8, 3], reach: [26, 34, 46],
    },
  };

  // grip: how hard a tyre can hold per unit of load, drag: rolling resistance, soft: how deep mud gets; [dry, wet]
  const SURFACE = {
    [GRASS]: { name: 'Grass', wetName: 'Wet grass', grip: [0.88, 0.66], drag: [0.03, 0.045], soft: [0.1, 0.5] },
    [SAND]: { name: 'Sand', wetName: 'Damp sand', grip: [0.66, 0.72], drag: [0.06, 0.04], soft: [0.48, 0.34] },
    [DIRT]: { name: 'Dirt track', wetName: 'Mud', grip: [0.9, 0.6], drag: [0.02, 0.04], soft: [0.08, 0.85] },
    [GRAVEL]: { name: 'Gravel', wetName: 'Wet gravel', grip: [0.88, 0.76], drag: [0.02, 0.024], soft: [0, 0.06] },
  };

  function createTruck(world, levels) {
    const wheels = AXLES.flatMap(z => [WX, -WX].map(x => ({ x, z, c: 0, wx: 0, wz: 0, ground: 0, hit: false, spin: 0, load: G / 6, f: 0, deep: 0, sunk: 0, hull: 0, slipV: 0, skid: 0, roll: 0, bog: 0, hold: 0 })));
    const truck = {
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, yawV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, load: 0, loadTop: 0,
      steer: 0, speed: 0, slip: 0, jolt: 0, wheelSunk: 0, bodySunk: 0, contact: 0, kind: GRASS, wet: 0, puddle: 0, depth: 0, bog: 0, throttle: 0, braking: false, revs: 0, low: false, wheels,
      winch: null, tension: 0,
    };
    const spec = key => (name => UPGRADES[key][name][levels[key] || 0]);
    const mass = () => 1 + truck.load;

    truck.place = (x, z, yaw) => {
      const s = spec('suspension');
      Object.assign(truck, { x, z, yaw, vx: 0, vy: 0, vz: 0, yawV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, steer: 0, speed: 0, jolt: 0, winch: null, tension: 0 });
      const sn = Math.sin(yaw), cs = Math.cos(yaw), at = w => world.height(x + cs * w.x + sn * w.z, z - sn * w.x + cs * w.z), g = wheels.map(at);
      truck.pitch = clamp(((g[0] + g[1]) / 2 - (g[2] + g[3] + g[4] + g[5]) / 4) / 2.58, -0.5, 0.5); truck.roll = clamp((g[0] + g[2] + g[4] - g[1] - g[3] - g[5]) / (6 * WX), -0.5, 0.5);
      truck.y = Math.max(...wheels.map((w, i) => g[i] - Math.sin(truck.pitch) * w.z - Math.sin(truck.roll) * w.x)) + spec('wheels')('radius') + s('rest') - G * mass() / (6 * s('k')) + 0.06;
      wheels.forEach(w => { w.c = 0; w.load = G * mass() / 6; w.slipV = 0; w.bog = 0; });
    };

    // height of a point fixed to the truck
    const heightOf = (x, y, z) => truck.y + Math.sin(truck.pitch) * z + Math.sin(truck.roll) * x + Math.cos(truck.roll) * y;
    truck.heightOf = heightOf;
    truck.worldOf = (x, y, z) => { const s = Math.sin(truck.yaw), c = Math.cos(truck.yaw), X = x * Math.cos(truck.roll) - y * Math.sin(truck.roll), Z = z * Math.cos(truck.pitch) - y * Math.sin(truck.pitch); return [truck.x + c * X + s * Z, heightOf(x, y, z), truck.z - s * X + c * Z]; };
    const under = (lx, lz) => heightOf(lx, -0.08, lz); // lowest line of the bodywork, for water to push against
    const FOOT = { w: 0.58, l: 2.0, wheels: AXLES.flatMap(z => [[WX, z], [-WX, z]]), r: 0.34 };
    truck.pushWater = dt => world.displace(truck, under, dt, FOOT);

    // input: { steer -1..1 (left positive), go 0..1, back 0..1, low bool, reel 0..1 }
    const stream = { x: 0, z: 0 };
    truck.step = (dt, input, wetness, wind = { x: 0, z: 0 }) => {
      const M = mass(), sus = spec('suspension'), ty = spec('tyres'), en = spec('engine');
      const k = sus('k'), damp = sus('zeta') * 2 * Math.sqrt(k * M / 6), travel = sus('travel'), rest = sus('rest'), radius = spec('wheels')('radius'), loose = ty('loose'), float = ty('float');
      const sy = Math.sin(truck.yaw), cy = Math.cos(truck.yaw), sr = Math.sin(truck.roll), cr = Math.cos(truck.roll), sp = Math.sin(truck.pitch), upright = cr > 0.45;

      // --- springs ---
      let lift = 0, tp = 0, tr = 0, hits = 0, puddle = 0, wheelSunk = 0, bodySunk = 0, bogged = 0;
      for (const w of wheels) {
        w.wx = truck.x + cy * w.x + sy * w.z; w.wz = truck.z - sy * w.x + cy * w.z;
        // a big soft tyre rests on a patch of ground, not a point, so it rolls over small lumps
        const e = radius * 0.8, mid = world.height(w.wx, w.wz); w.ground = Math.max(mid * 0.4 + (world.height(w.wx + sy * e, w.wz + cy * e) + world.height(w.wx - sy * e, w.wz - cy * e)) * 0.3, mid - 0.06) - w.bog * 0.24; // a bogged wheel stands in its own hole
        const mount = truck.y + sp * w.z + sr * w.x;
        const loosewater = world.water(w.wx, w.wz), still = world.still(w.wx, w.wz);
        w.deep = Math.max(0, still > 0 ? still + loosewater : loosewater); puddle += Math.max(0, loosewater) / 6; if (w.deep > 0) w.deep += w.bog * 0.24;
        // how far up the wheel, and up the bodywork at this corner, the water comes
        w.sunk = w.hull = 0;
        if (w.deep > 0.005) { const top = w.ground + w.deep; w.sunk = clamp((top - (mount - rest + w.c - radius)) / (2 * radius), 0, 1); w.hull = clamp((top - (mount - 0.1)) / 0.8, 0, 1); wheelSunk += w.sunk / 6; bodySunk += w.hull / 6; }
        const c = w.ground + radius - (mount - rest), rate = clamp((c - w.c) / dt, -9, 9);
        w.c = clamp(c, 0, travel + 0.12); w.hit = c > 0 && upright; w.f = 0; bogged += w.bog / 6;
        if (!w.hit) continue;
        hits++;
        let f = k * c + damp * rate;
        if (c > travel) f += ((c - travel) * 300 + Math.max(0, rate) * 6) * sus('stop') * M; // bump stop: this is the jolt you feel
        w.f = clamp(f, 0, 45 * M);
      }
      for (let a = 0; a < 6; a += 2) { const l = wheels[a], r = wheels[a + 1]; if (l.hit && r.hit) { const t = clamp((l.c - r.c) * 5 * M, -l.f, r.f); l.f += t; r.f -= t; } } // anti-roll bars
      for (const w of wheels) { lift += w.f; tp += w.f * w.z; tr += w.f * w.x * cr; w.load += (Math.min(w.f, 6 * M) - w.load) * Math.min(1, dt * 30); }
      truck.contact = hits / 6; truck.bog = bogged;

      // --- bodywork touches down ---
      let scrape = 0;
      for (const [hx, hy, hz] of HULL) {
        const X = hx * cr - hy * sr, px = truck.x + cy * X + sy * hz, pz = truck.z - sy * X + cy * hz;
        const pen = world.height(px, pz) - heightOf(hx, hy, hz); if (pen <= 0) continue;
        const f = clamp((pen * 130 - (truck.vy + truck.pitchV * hz + truck.rollV * X) * 5) * M, 0, 26 * M); lift += f; tp += f * hz; tr += f * X; scrape += f;
      }
      truck.jolt = Math.abs((lift - scrape * 0.5) / M - G) * (hits || scrape ? 1 : 0);
      for (const w of wheels) if (w.hull) { const f = w.hull * G * 0.075; lift += f; tp += f * w.z; tr += f * w.x; } // water holds up a little of it

      // --- what is it standing on ---
      truck.kind = world.kindAt(truck.x, truck.z); const base = world.height(truck.x, truck.z);
      truck.depth = Math.max(0, world.still(truck.x, truck.z), world.water(truck.x, truck.z));
      truck.puddle = puddle; truck.wheelSunk = wheelSunk; truck.bodySunk = bodySunk;
      truck.wet = clamp(Math.max(wetness, puddle * 10, world.mudAt(truck.x, truck.z)), 0, 1);

      truck.vx += wind.x * 0.35 / M * dt; truck.vz += wind.z * 0.35 / M * dt; truck.rollV -= (wind.x * cy - wind.z * sy) * 0.05 / M * dt;

      // --- engine and gears ---
      let vf = truck.vx * sy + truck.vz * cy, vl = truck.vx * cy - truck.vz * sy; const v0 = Math.abs(vf);
      truck.low = !!input.low; const tune = spec('intake')('power') * spec('exhaust')('power'), top = truck.low ? 2.3 : en('top'), most = en('force') * tune * (truck.low ? 1.9 : 1), power = en('power') * tune;
      truck.steer += (input.steer - truck.steer) * Math.min(1, dt * 5);
      const lock = truck.steer * 0.74 / (1 + v0 * 0.15), idle = !input.go && !input.back && v0 < 0.35 && !input.reel;
      let drive = 0, brake = 0, F = 0, L = 0, Y = 0, slip = 0;
      const climb = truck.low ? 1 : 1 + clamp(Math.sin(truck.pitch) * Math.sign(input.back && !input.go ? -1 : 1) * 2.2, 0, 0.8) * clamp(1.6 - v0 * 0.35, 0, 1); // on a hill the gearbox drops down by itself
      const pullAt = (v, limit) => Math.min(most * climb, power / Math.max(v, 0.5)) * clamp((1 - v / limit) * 5, 0, 1);
      if (input.go > 0) { if (vf < -0.3) brake = input.go; else drive = pullAt(v0, top) * input.go; }
      truck.braking = input.back > 0 && vf > 0.3;
      if (truck.braking) brake = input.back; else if (input.back > 0) drive = -pullAt(v0, truck.low ? 2 : 3) * 0.9 * input.back;
      truck.throttle = Math.max(input.go, vf < 0.3 ? input.back : 0);

      // --- tyres ---
      const bite = [];
      for (const w of wheels) {
        const S = SURFACE[world.kindAt(w.wx, w.wz)], bed = world.bedAt(w.wx, w.wz), wet = clamp(Math.max(wetness, w.deep * 12, world.mudAt(w.wx, w.wz)), 0, 1), at = p => lerp(p[0], p[1], wet);
        const pit = world.mudAt(w.wx, w.wz); w.soft = at(S.soft) * (0.62 + pit * 0.65) * (1 - bed * 0.75) * float; w.drag = at(S.drag); w.grip = lerp(lerp(at(S.grip), 0.62, bed), 0.88, loose * 0.8);
        // Mud. Standing or rolling, a wheel settles a little way in. Spinning, it digs itself down.
        const dig = Math.min(1, Math.abs(w.slipV) / 4), goal = w.hit ? clamp(w.soft * (0.55 + 0.45 * w.load / (G / 6)), 0, 1.15) * (0.3 + 0.7 * dig) : 0;
        const pace = goal > w.bog ? 0.35 + dig * 0.9 : 0.1 + Math.abs(w.roll) * 0.7; w.bog = clamp(w.bog + (goal - w.bog) * Math.min(1, dt * pace), 0, 1);
        const plane = 1 - 0.3 * clamp((w.deep - 0.05) / 0.12, 0, 1) * clamp((v0 - 4) / 5, 0, 1);
        w.cap = w.hit ? 1.12 * w.grip * plane * (1 - 0.3 * w.bog) * w.load : 0;
      }
      // Half the pull goes evenly to all wheels, the rest to whichever axles can use it.
      const locked = truck.low && levels.lockers, roomOf = i => (locked ? wheels[i].cap : Math.min(wheels[i].cap, wheels[i ^ 1].cap * 1.8 + 0.2 * M)); let rooms = 1e-6; for (let i = 0; i < 6; i++) rooms += roomOf(i);
      for (const [i, w] of wheels.entries()) {
        const front = i < 2, lvx = vl + w.z * truck.yawV, lvz = vf - w.x * truck.yawV, mate = wheels[i ^ 1];
        // water drags on each corner by how much of it is under, relative to how the water itself moves
        if (w.sunk || w.hull) {
          world.flowAt(w.wx, w.wz, stream); const rx = lvx - (stream.x * cy - stream.z * sy), rz = lvz - (stream.x * sy + stream.z * cy);
          const c = (w.sunk * 1.1 + w.hull * 3.2) / 6 + Math.hypot(rx, rz) * (w.sunk * 0.05 + w.hull * 1.3) / 6; F -= rz * c; L -= rx * c; Y += -w.z * rx * c + w.x * rz * c;
        }
        // An open differential gives both wheels only what the one with less grip can take.
        const room = roomOf(i), share = drive * (0.5 / 6 + 0.5 * room / rooms);
        const limit = truck.low ? 2.3 : 6.5, over = Math.max(0, Math.abs(share) * (1 + Math.max(0, 0.6 - v0 * 0.3)) - (locked ? w.cap : w.cap <= mate.cap ? w.cap : 1e9) * 0.94), spin = clamp(over * 5, 0, limit) * Math.sign(drive || 1);
        w.skid = 0; w.slipV = lerp(w.slipV, w.hit ? spin : drive ? limit * 0.8 * Math.sign(drive) : 0, Math.min(1, dt * 6)); w.roll = vf;
        if (!w.hit) continue;
        const cap = w.cap * (1 - 0.14 * Math.min(1, Math.abs(w.slipV) / 4)), sn = front ? Math.sin(lock) : 0, cs = front ? Math.cos(lock) : 1, along = lvx * sn + lvz * cs, across = lvx * cs - lvz * sn; w.roll = along;
        let push = clamp(share, -room, room);
        const rub = w.load * (w.drag * (1 + Math.abs(along) * 0.35) + Math.pow(w.bog, 1.4) * 0.74); // rolling resistance, and mud piled up in front of the tyre
        const still = clamp(along * 6, -1, 1);
        if (brake) push -= still * brake * cap; if (idle) push = -clamp(along * 14 * M, -cap, cap);
        push = clamp(push, -cap, cap);
        const left = Math.sqrt(Math.max(cap * cap * 0.16, cap * cap - push * push * 0.85)), x = left > 1e-3 ? across * 7 * M / 6 / left * 2 : 0, side = -left * x / Math.sqrt(1 + x * x);
        const net = push - (drive || brake || Math.abs(along) > 0.02 || input.reel ? still * rub : 0);
        const fl = net * sn + side * cs, ff = net * cs - side * sn; F += ff; L += fl; Y += w.z * fl - w.x * ff;
        w.skid = Math.max(0, Math.abs(across) - 0.4); slip = Math.max(slip, w.skid);
      }
      truck.slip = slip; const wheelV = v0 + wheels.reduce((m, w) => Math.max(m, Math.abs(w.slipV)), 0) * 0.7;
      // revs climb through five gears
      { const gears = truck.low ? [2.3] : [1.3, 2.7, 4.4, 6.6, 11.5], g = gears.findIndex(t => wheelV < t), hi = gears[g < 0 ? gears.length - 1 : g], lo = g > 0 ? gears[g - 1] * 0.55 : 0; truck.gear = drive < 0 || vf < -0.2 ? 'R' : truck.low ? 'L' : idle ? 'N' : String((g < 0 ? gears.length - 1 : g) + 1); const want = truck.throttle || v0 > 0.4 ? 0.28 + 0.7 * clamp((wheelV - lo) / (hi - lo), 0, 1) * (0.55 + 0.45 * truck.throttle) + truck.throttle * 0.08 : 0.2; truck.revs += (want - truck.revs) * Math.min(1, dt * 7); }

      if (truck.contact > 0.3) {
        const g = i => wheels[i].ground + wheels[i + 1].ground, s = i => wheels[i].ground + wheels[i + 2].ground + wheels[i + 4].ground, slopeF = (g(0) / 2 - (g(2) + g(4)) / 4) / 2.58, slopeL = (s(0) - s(1)) / (6 * WX);
        F -= G * M * clamp(slopeF / Math.hypot(1, slopeF), -0.9, 0.9); L -= G * M * 0.8 * clamp(slopeL / Math.hypot(1, slopeL), -0.8, 0.8);
      }
      const af = F, al = L; // what is left over speeds the truck up, and leans the body
      if (scrape) { const s = Math.min(9 * M, scrape * 0.5); F -= clamp(vf * 9 * M, -s, s); L -= clamp(vl * 9 * M, -s, s); truck.yawV *= 1 - Math.min(1, dt * 3); }

      // --- winch: a cable from the front bumper to something that does not move ---
      truck.tension = 0;
      if (truck.winch) {
        const w = truck.winch, [hx, hy, hz] = truck.worldOf(...HOOK), dx = w.x - hx, dy = w.y - hy, dz = w.z - hz, d = Math.hypot(dx, dy, dz) || 1e-3, best = spec('winch')('pull');
        w.dist = d; if (input.reel) w.len = Math.max(Math.min(w.len, d + 0.05) - input.reel * 0.85 * dt, d - 0.5, 0.7); else w.len = Math.max(w.len, 0.7);
        const f = clamp((d - w.len) * 45 - 0, 0, best); if (d > w.len) {
          const ux = dx / d, uz = dz / d, uy = dy / d, ff = f * (ux * sy + uz * cy), fl = f * (ux * cy - uz * sy);
          F += ff; L += fl; Y += HOOK[2] * fl * 0.8; lift += f * uy; tp += f * uy * HOOK[2] * 0.6; truck.tension = f / best;
          if (Math.abs(truck.roll) > 0.8) tr -= Math.sign(truck.roll) * f * 0.5; // it can also right a truck on its side
        }
      }

      vf += F / M * dt; vl += L / M * dt;
      if (truck.jolt > 22) vf *= 1 - Math.min(0.5, (truck.jolt - 22) * 0.015) * dt * 6; // hard knocks cost speed
      truck.yawV += (Y / (1.7 * M) - truck.yawV * 0.9 * truck.contact) * dt;
      truck.vx = sy * vf + cy * vl; truck.vz = cy * vf - sy * vl;
      truck.yaw += truck.yawV * dt; truck.x += truck.vx * dt; truck.z += truck.vz * dt; truck.speed = vf;

      // --- body: a tall load leans, and past a certain point it goes over ---
      const tall = 0.36 + truck.load * 0.08 + truck.loadTop * 0.09;
      truck.vy += (lift / M - G) * dt; truck.y += truck.vy * dt;
      truck.pitchV += ((tp + clamp(af, -14 * M, 14 * M) * 0.34) / (1.5 * M) - truck.pitchV * 1.6) * dt;
      truck.rollV += ((tr + clamp(al, -12 * M, 12 * M) * 0.4 + (hits ? M * G * tall * sr * (lift > 0 ? Math.min(1, lift / (M * G)) : 0) : M * G * 0.3 * sr)) / (0.42 * M) - truck.rollV * 1.8) * dt;
      truck.pitch = clamp(truck.pitch + truck.pitchV * dt, -1, 1); truck.roll = clamp(truck.roll + truck.rollV * dt, -1.55, 1.55);
      if (Math.abs(truck.pitch) === 1) truck.pitchV = 0; if (Math.abs(truck.roll) === 1.55) truck.rollV = 0;
      if (upright && truck.y < base + 0.2) { truck.y = base + 0.2; truck.vy = Math.max(0, truck.vy); }
      for (const w of wheels) w.spin += ((w.hit ? w.roll : vf) + w.slipV) / radius * dt;
    };
    return truck;
  }

  globalThis.HaulTruck = { createTruck, UPGRADES, SURFACE, G, WX, AXLES, HOOK, SIZE_OF: { half: 2.05, width: 0.6 } };
}
