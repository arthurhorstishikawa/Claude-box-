// How the car drives. Four sprung wheels hold up a body that heaves, pitches and rolls;
// steering and grip depend on what each patch of ground is made of and how wet it is.
{
  const { clamp, lerp, GRASS, SAND, DIRT, GRAVEL } = PuddleWorld;
  const G = 14, WZ = 0.8, WX = 0.41, INERTIA = 0.42; // the car's mass is 1
  const HULL = [[0.34, 1.1], [-0.34, 1.1], [0.34, -1.1], [-0.34, -1.1], [0.36, 0], [-0.36, 0]]; // bumper corners and sills

  const UPGRADES = {
    suspension: {
      name: 'Suspension', costs: [35, 100, 220],
      notes: ['Stiff and bouncy. Cargo hops off on bumps.', 'Oiled dampers. Softer landings.', 'Long springs. Smooth over rough grass.', 'Rally coilovers. Almost nothing falls off.'],
      k: [66, 46, 35, 28], zeta: [0.2, 0.42, 0.62, 0.8], travel: [0.1, 0.155, 0.21, 0.265], stop: [1, 0.62, 0.4, 0.26], rest: [0.17, 0.215, 0.25, 0.29],
    },
    tyres: {
      name: 'Tyres', costs: [30, 90, 200],
      notes: ['Smooth and skinny. Slides in mud.', 'Chunky tread. Bites on wet grass.', 'Mud tyres. Dunes get easier.', 'Rally tyres. Grip nearly anywhere.'],
      loose: [0, 0.35, 0.65, 0.9],
    },
    wheels: {
      name: 'Wheels', costs: [35, 95, 190],
      notes: ['Plain steel wheels.', 'Bigger steels. Roll over pebbles.', 'Alloys. More clearance for ruts.', 'Gold rally wheels. Wade and climb.'],
      radius: [0.235, 0.25, 0.265, 0.285], width: [0.15, 0.17, 0.185, 0.2],
    },
    intake: {
      name: 'Intake', costs: [30, 95, 190],
      notes: ['Breathes through a paper filter.', 'Bonnet scoop. A bit more pull.', 'Big scoop and cold air box.', 'Chrome trumpets through the bonnet.'],
      power: [1, 1.07, 1.15, 1.25],
    },
    exhaust: {
      name: 'Exhaust', costs: [30, 90, 180],
      notes: ['One small tailpipe.', 'Twin pipes. Freer and louder.', 'Four pipes. More top speed.', 'Fat race pipes. Loud and quick.'],
      power: [1, 1.06, 1.12, 1.2], top: [0, 0.2, 0.5, 0.9],
    },
    diesel: {
      name: 'Diesel engine', costs: [120],
      notes: ['Petrol engine: revs higher, goes faster.', 'Heaps of pull from low speed, sips fuel, smokes like a chimney.'],
      low: [1, 1.5], top: [1, 0.9], burn: [1, 0.58],
    },
    tank: {
      name: 'Fuel tank', costs: [35, 90, 170],
      notes: ['A thimbleful. Fine near home.', 'Goes a garden or two further.', 'Long-range tank.', 'Expedition tank. See you next week.'],
      size: [80, 115, 160, 230],
    },
    engine: {
      name: 'Engine', costs: [40, 120, 240],
      notes: ['Four tired cylinders.', 'Fresh carburettor. Climbs better.', 'Straight six. Quick on gravel.', 'Rally tune. Hums like a hornet.'],
      power: [9, 11, 13.2, 16], top: [9, 10, 11, 12.2],
    },
    rack: {
      name: 'Roof rack', costs: [30, 90, 180],
      notes: ['Carries 2 things.', 'Carries 3 things.', 'Carries 4 things, with side rails.', 'Carries 6 things, with straps.'],
      slots: [2, 3, 4, 6], hold: [1, 1.15, 1.5, 2],
    },
    snorkel: {
      name: 'Snorkel', costs: [110],
      notes: ['Deep water floods the engine.', 'Drive right across the pond bed.'],
      depth: [0.62, 9],
    },
  };

  // grip: sideways hold, pull: how well power gets down, drag: rolling resistance; [dry, wet]
  const SURFACE = {
    [GRASS]: { name: 'Grass', wetName: 'Wet grass', grip: [0.95, 0.62], pull: [0.9, 0.7], drag: [0.5, 0.65] },
    [SAND]: { name: 'Sand', wetName: 'Damp sand', grip: [0.5, 0.75], pull: [0.55, 0.8], drag: [1.25, 0.75] },
    [DIRT]: { name: 'Dirt', wetName: 'Mud', grip: [0.85, 0.4], pull: [0.95, 0.55], drag: [0.25, 0.8] },
    [GRAVEL]: { name: 'Gravel', wetName: 'Wet gravel', grip: [0.72, 0.6], pull: [0.9, 0.82], drag: [0.3, 0.36] },
  };

  function createCar(world, levels) {
    const wheels = [[WX, WZ], [-WX, WZ], [WX, -WZ], [-WX, -WZ]].map(([x, z]) => ({ x, z, c: 0, wx: 0, wz: 0, ground: 0, hit: false, spin: 0, load: G / 4, f: 0, deep: 0, sunk: 0, hull: 0, slipV: 0, skid: 0, roll: 0 }));
    const car = {
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, yawV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0,
      steer: 0, speed: 0, slip: 0, jolt: 0, wheelSunk: 0, bodySunk: 0, contact: 0, kind: GRASS, wet: 0, puddle: 0, depth: 0, throttle: 0, braking: false, wheels,
    };
    const spec = key => (name => UPGRADES[key][name][levels[key] || 0]);

    car.place = (x, z, yaw) => {
      const s = UPGRADES.suspension, l = levels.suspension;
      Object.assign(car, { x, z, yaw, vx: 0, vy: 0, vz: 0, yawV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, steer: 0, speed: 0, jolt: 0 });
      const sn = Math.sin(yaw), cs = Math.cos(yaw), floor = [world.height(x, z), ...wheels.map(w => world.height(x + cs * w.x + sn * w.z, z - sn * w.x + cs * w.z))];
      car.y = Math.max(...floor) + UPGRADES.wheels.radius[levels.wheels] + s.rest[l] - G / (4 * s.k[l]) + 0.1;
      wheels.forEach(w => { w.c = 0; w.load = G / 4; w.slipV = 0; });
    };

    // Lowest line of the bodywork, for water to push against.
    const under = (lx, lz) => car.y - 0.2 + car.pitch * lz + car.roll * lx;
    car.pushWater = dt => world.displace(car, under, dt);

    // input: { steer -1..1 (left positive), go 0..1, back 0..1, hand bool }
    const stream = { x: 0, z: 0 };
    car.step = (dt, input, wetness, wind = { x: 0, z: 0 }) => {
      const sus = spec('suspension'), ty = spec('tyres'), en = spec('engine');
      const k = sus('k'), damp = sus('zeta') * Math.sqrt(4 * k) / 2, travel = sus('travel'), rest = sus('rest');
      const radius = spec('wheels')('radius'), loose = ty('loose');
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);

      // --- springs ---
      let lift = 0, tp = 0, tr = 0, hits = 0, puddle = 0, wheelSunk = 0, bodySunk = 0;
      for (const w of wheels) {
        w.wx = car.x + cy * w.x + sy * w.z; w.wz = car.z - sy * w.x + cy * w.z;
        w.ground = world.height(w.wx, w.wz);
        const mount = car.y + car.pitch * w.z + car.roll * w.x;
        // how far up the wheel, and up the bodywork at this corner, the water comes
        const loosewater = world.water(w.wx, w.wz), still = world.still(w.wx, w.wz);
        w.deep = Math.max(0, still > 0 ? still + loosewater : loosewater); puddle += Math.max(0, loosewater) / 4;
        w.sunk = w.hull = 0;
        if (w.deep > 0.005) { const top = w.ground + w.deep; w.sunk = clamp((top - (mount - rest + w.c - radius)) / (2 * radius), 0, 1); w.hull = clamp((top - (mount - 0.215)) / 0.45, 0, 1); wheelSunk += w.sunk / 4; bodySunk += w.hull / 4; }
        const c = w.ground + radius - (mount - rest), rate = clamp((c - w.c) / dt, -12, 12);
        w.c = Math.max(c, 0); w.hit = c > 0; w.f = 0;
        if (!w.hit) continue;
        hits++;
        let f = k * c + damp * rate;
        if (c > travel) f += ((c - travel) * 520 + Math.max(0, rate) * 7) * sus('stop'); // bump stop: this is the jolt you feel
        w.f = clamp(f, 0, 75);
      }
      // anti-roll bars: the squashed side borrows from the other
      for (const a of [0, 2]) { const l = wheels[a], r = wheels[a + 1]; if (l.hit && r.hit) { const t = clamp((l.c - r.c) * 9, -l.f, r.f); l.f += t; r.f -= t; } }
      for (const w of wheels) { lift += w.f; tp += w.f * w.z; tr += w.f * w.x; w.load += (Math.min(w.f, 11) - w.load) * Math.min(1, dt * 30); }
      car.contact = hits / 4;

      // --- bumpers and sills touch down ---
      let scrape = 0;
      for (const [hx, hz] of HULL) {
        const px = car.x + cy * hx + sy * hz, pz = car.z - sy * hx + cy * hz;
        const pen = world.height(px, pz) - under(hx, hz); if (pen <= 0) continue;
        const f = clamp(pen * 240 - (car.vy + car.pitchV * hz + car.rollV * hx) * 5, 0, 30); lift += f; tp += f * hz; tr += f * hx; scrape += f;
      }
      car.jolt = Math.abs(lift - scrape * 0.6 - G) * (hits || scrape ? 1 : 0);
      // --- water holds up whatever is under it ---
      for (const w of wheels) if (w.hull) { const f = w.hull * G * 0.11; lift += f; tp += f * w.z; tr += f * w.x; }

      // --- surface under the car ---
      car.kind = world.kindAt(car.x, car.z);
      const base = world.height(car.x, car.z);
      car.depth = Math.max(0, world.still(car.x, car.z));
      car.puddle = puddle; car.wheelSunk = wheelSunk; car.bodySunk = bodySunk;
      car.wet = clamp(Math.max(wetness, puddle * 14, car.depth * 9), 0, 1);

      // --- wind pushes the whole car ---
      const loft = 1.4 - 0.4 * car.contact;
      car.vx += wind.x * loft * dt; car.vz += wind.z * loft * dt;
      car.rollV -= (wind.x * cy - wind.z * sy) * 0.22 * dt;

      // --- tyres: each wheel pushes on its own patch of ground, and can only push so hard ---
      let vf = car.vx * sy + car.vz * cy, vl = car.vx * cy - car.vz * sy;
      const v0 = Math.abs(vf), ds = spec('diesel'), ex = spec('exhaust'), top = (en('top') + ex('top')) * ds('top'), power = en('power') * spec('intake')('power') * ex('power') * lerp(ds('low'), 1, clamp(v0 / (top * 0.7), 0, 1));
      car.steer += (input.steer - car.steer) * Math.min(1, dt * 9);
      const lock = car.steer * 0.62 / (1 + v0 * 0.075), idle = !input.go && !input.back && v0 < 0.4;
      let drive = 0, brake = 0, F = 0, L = 0, Y = 0, slip = 0;
      if (input.go > 0) { if (vf < -0.4) brake = 16 * input.go; else drive = power * input.go * Math.max(0, 1 - vf / top); }
      car.braking = input.back > 0 && vf > 0.4;
      if (car.braking) brake = 16 * input.back; else if (input.back > 0) drive = -power * 0.75 * input.back * Math.max(0, 1 + vf / (top * 0.45));
      for (const w of wheels) {
        const front = w.z > 0, lvx = vl + w.z * car.yawV, lvz = vf - w.x * car.yawV;
        // water drags on each corner by how much of it is under, relative to how the water itself moves
        if (w.sunk || w.hull) {
          world.flowAt(w.wx, w.wz, stream); const rx = lvx - (stream.x * cy - stream.z * sy), rz = lvz - (stream.x * sy + stream.z * cy);
          const c = (w.sunk * 1.5 + w.hull * 4.5) / 4 + Math.hypot(rx, rz) * (w.sunk * 0.05 + w.hull * 1.1) / 4; F -= rz * c; L -= rx * c; Y += -w.z * rx * c + w.x * rz * c;
        }
        w.skid = 0; if (!w.hit) { w.slipV = lerp(w.slipV, drive * 0.5, Math.min(1, dt * 3)); continue; }
        const S = SURFACE[world.kindAt(w.wx, w.wz)], wet = clamp(Math.max(wetness, w.deep * 14), 0, 1);
        const grip = lerp(lerp(S.grip[0], S.grip[1], wet), 0.98, loose * 0.8), pull = lerp(lerp(S.pull[0], S.pull[1], wet), 1, loose), drag = lerp(S.drag[0], S.drag[1], wet) * (1 - loose * 0.55);
        const plane = 1 - 0.4 * clamp((w.deep - 0.03) / 0.09, 0, 1) * clamp((v0 - 4) / 5, 0, 1) * (1 - loose * 0.6); // riding up on the water at speed
        const cap = 1.75 * grip * plane * w.load * (front ? 1 : 1.08), sn = front ? Math.sin(lock) : 0, cs = front ? Math.cos(lock) : 1;
        const along = lvx * sn + lvz * cs, across = lvx * cs - lvz * sn;
        const share = drive * pull * (front ? 0.17 : 0.33); // most of the power goes to the back
        let push = share - along * drag * 0.155 - clamp(along * 3, -1, 1) * (0.5 + drag * 0.7) / 4;
        if (brake) push -= clamp(along * 8, -1, 1) * brake / 4;
        const locked = input.hand && !front && !input.go, loosened = input.hand && !front; if (locked) push -= clamp(along * 4, -3.5, 3.5);
        if (idle) push -= along * 8;
        // Flooring it from a standstill asks for more than the ground can give: the wheel spins up,
        // and a spinning or sliding tyre holds on less than a rolling one.
        const over = Math.max(0, Math.abs(share) * (1 + 1.6 * Math.max(0, 1 - v0 / 4.5)) * (loosened ? 2 : 1) - cap * 0.62), spin = clamp(over * 3.2, 0, 11);
        const hold = cap * (1 - 0.16 * Math.min(1, spin / 5)); push = clamp(push, -hold, hold);
        const left = Math.sqrt(Math.max(cap * cap * 0.2, hold * hold - push * push * 0.8)) * (loosened ? 0.36 : 1), x = left > 1e-3 ? across * 10 / left : 0;
        const side = -left * x / Math.sqrt(1 + x * x) * (1 - 0.24 * clamp((Math.abs(x) - 3) / 6, 0, 1));
        const fl = push * sn + side * cs, ff = push * cs - side * sn;
        F += ff; L += fl; Y += w.z * fl - w.x * ff;
        w.skid = Math.max(0, Math.abs(across) - 0.5); slip = Math.max(slip, w.skid);
        w.slipV = lerp(w.slipV, locked ? -along : spin * Math.sign(drive || 1), Math.min(1, dt * 10));
        w.roll = along;
      }
      car.slip = slip; car.throttle = Math.max(input.go, input.back * (vf < 0.4 ? 1 : 0));
      const al = L, af = F; // what the tyres and water do to the body, before gravity on slopes
      if (car.contact > 0.4) {
        const slopeF = (wheels[0].ground + wheels[1].ground - wheels[2].ground - wheels[3].ground) / (4 * WZ), slopeL = (wheels[0].ground + wheels[2].ground - wheels[1].ground - wheels[3].ground) / (4 * WX);
        if (!idle) { F -= G * 0.5 * clamp(slopeF, -1.2, 1.2); L -= G * 0.22 * clamp(slopeL, -1.2, 1.2); }
      }
      if (scrape) { const s = Math.min(6, scrape * 0.25); F -= clamp(vf * 3, -s, s); L -= clamp(vl * 3, -s, s); }
      vf += F * dt; vl += L * dt;
      if (car.jolt > 30) vf *= 1 - Math.min(0.5, (car.jolt - 30) * 0.012) * dt * 6; // hard knocks cost speed
      car.yawV += (Y / INERTIA - car.yawV * 0.8 * car.contact) * dt;
      car.vx = sy * vf + cy * vl; car.vz = cy * vf - sy * vl;
      car.yaw += car.yawV * dt; car.x += car.vx * dt; car.z += car.vz * dt;
      car.speed = vf;

      // --- body ---
      car.vy += (lift - G) * dt; car.y += car.vy * dt;
      car.pitchV += ((tp + clamp(af, -20, 20) * 0.13) / 0.5 - car.pitchV * 1.2) * dt;
      car.rollV += ((tr + clamp(al, -20, 20) * 0.2) / 0.32 - car.rollV * 1.2) * dt;
      car.pitch = clamp(car.pitch + car.pitchV * dt, -0.95, 0.95);
      car.roll = clamp(car.roll + car.rollV * dt, -0.75, 0.75);
      if (Math.abs(car.pitch) === 0.95) car.pitchV = 0;
      if (Math.abs(car.roll) === 0.75) car.rollV = 0;
      if (car.y < base + 0.24) { car.y = base + 0.24; car.vy = Math.max(0, car.vy); }
      for (const w of wheels) w.spin += ((w.hit ? w.roll : vf) + w.slipV) / radius * dt;
    };
    return car;
  }

  globalThis.HaulCar = { createCar, UPGRADES, SURFACE, G, WX, WZ, INERTIA };
}
