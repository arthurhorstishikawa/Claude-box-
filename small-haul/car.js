// How the car drives. Four sprung wheels hold up a body that heaves, pitches and rolls;
// steering and grip depend on what each patch of ground is made of and how wet it is.
{
  const { clamp, lerp, GRASS, SAND, DIRT, GRAVEL } = PuddleWorld;
  const G = 14, WZ = 0.8, WX = 0.41;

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
    const wheels = [[WX, WZ], [-WX, WZ], [WX, -WZ], [-WX, -WZ]].map(([x, z]) => ({ x, z, c: 0, wx: 0, wz: 0, ground: 0, hit: false, spin: 0 }));
    const car = {
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, yawV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0,
      steer: 0, speed: 0, slip: 0, jolt: 0, wheelSunk: 0, bodySunk: 0, contact: 0, kind: GRASS, wet: 0, puddle: 0, depth: 0, throttle: 0, braking: false, wheels,
    };
    const spec = key => (name => UPGRADES[key][name][levels[key]]);

    car.place = (x, z, yaw) => {
      const s = UPGRADES.suspension, l = levels.suspension;
      Object.assign(car, { x, z, yaw, vx: 0, vy: 0, vz: 0, yawV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, steer: 0, speed: 0, jolt: 0, over: false });
      const sn = Math.sin(yaw), cs = Math.cos(yaw), under = [world.height(x, z), ...wheels.map(w => world.height(x + cs * w.x + sn * w.z, z - sn * w.x + cs * w.z))];
      car.y = Math.max(...under) + UPGRADES.wheels.radius[levels.wheels] + s.rest[l] - G / (4 * s.k[l]) + 0.1;
      wheels.forEach(w => { w.c = 0; });
    };

    // input: { steer -1..1 (left positive), go 0..1, back 0..1, hand bool }
    car.step = (dt, input, wetness, wind = { x: 0, z: 0 }) => {
      const sus = spec('suspension'), ty = spec('tyres'), en = spec('engine');
      const k = sus('k'), damp = sus('zeta') * Math.sqrt(4 * k) / 2, travel = sus('travel'), rest = sus('rest');
      const radius = spec('wheels')('radius'), loose = ty('loose');
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);

      // --- springs ---
      let lift = 0, tp = 0, tr = 0, hits = 0, puddle = 0, wheelSunk = 0, bodySunk = 0;
      const inPond = Math.hypot(car.x - world.pond.x, car.z - world.pond.z) < world.pond.r + 5;
      for (const w of wheels) {
        w.wx = car.x + cy * w.x + sy * w.z; w.wz = car.z - sy * w.x + cy * w.z;
        w.ground = !car.over && world.inside(w.wx, w.wz) ? world.height(w.wx, w.wz) : -50;
        const mount = car.y + car.pitch * w.z + car.roll * w.x;
        // how far up the wheel, and up the bodywork at this corner, the water comes
        const deep = car.over ? 0 : Math.max(world.water(w.wx, w.wz), inPond ? world.pond.level - w.ground : 0), top = w.ground + deep;
        w.deep = deep;
        if (deep > 0.005) { wheelSunk += clamp((top - (mount - rest + w.c - radius)) / (2 * radius), 0, 1) / 4; bodySunk += clamp((top - (mount - 0.215)) / 0.45, 0, 1) / 4; }
        const c = w.ground + radius - (mount - rest), rate = clamp((c - w.c) / dt, -12, 12);
        w.c = Math.max(c, 0); w.hit = c > 0;
        if (!w.hit) continue;
        hits++;
        let f = k * c + damp * rate;
        if (c > travel) f += ((c - travel) * 520 + Math.max(0, rate) * 7) * sus('stop'); // bump stop: this is the jolt you feel
        f = clamp(f, 0, 75);
        lift += f; tp += f * w.z; tr += f * w.x;
        puddle += world.water(w.wx, w.wz) / 4;
      }
      car.contact = hits / 4;
      car.jolt = Math.abs(lift - G) * (hits ? 1 : 0);

      // --- surface under the car ---
      car.kind = world.kindAt(car.x, car.z);
      const S = SURFACE[car.kind], base = world.height(car.x, car.z);
      car.depth = Math.max(0, world.pond.level - base) * (inPond ? 1 : 0);
      car.puddle = puddle;
      car.wet = clamp(Math.max(wetness, puddle * 14, car.depth * 9), 0, 1);
      const grip = lerp(lerp(S.grip[0], S.grip[1], car.wet), 0.98, loose * 0.8);
      const pull = lerp(lerp(S.pull[0], S.pull[1], car.wet), 1, loose);
      car.wheelSunk = wheelSunk; car.bodySunk = bodySunk;
      const drag = lerp(S.drag[0], S.drag[1], car.wet) * (1 - loose * 0.55);

      // --- wind and running water push the whole car ---
      const current = world.runoff > 0.05 ? world.streamAt(car.x, car.z) : null, loft = 1.4 - 0.4 * car.contact;
      car.vx += wind.x * loft * dt; car.vz += wind.z * loft * dt;
      if (current && current.depth > 0.02) { car.vx += current.dx * current.depth * 34 * dt; car.vz += current.dz * current.depth * 34 * dt; }
      car.rollV -= (wind.x * cy - wind.z * sy) * 0.22 * dt;

      // --- along and across ---
      let vf = car.vx * sy + car.vz * cy, vl = car.vx * cy - car.vz * sy;
      const pf = vf, pl = vl, on = car.contact;
      car.steer += (input.steer - car.steer) * Math.min(1, dt * 9);
      const top = en('top');
      let a = 0;
      car.braking = false;
      if (input.go > 0) a += vf < -0.4 ? 16 * input.go : en('power') * pull * input.go * Math.max(0, 1 - vf / top);
      if (input.back > 0) {
        if (vf > 0.4) { a -= 16 * Math.min(1, grip + 0.15) * input.back; car.braking = true; }
        else a -= en('power') * 0.75 * pull * input.back * Math.max(0, 1 + vf / (top * 0.45));
      }
      if (input.hand) a -= clamp(vf * 4, -7, 7);
      a -= vf * drag * 0.62 + clamp(vf * 3, -1, 1) * (0.5 + drag * 0.7);
      // water has to be shoved out of the way: a little for the wheels, a lot once the body is in it
      a -= vf * (wheelSunk * 1.5 + bodySunk * 4.5) + vf * Math.abs(vf) * (wheelSunk * 0.05 + bodySunk * 1.1);
      const slopeF = (wheels[0].ground + wheels[1].ground - wheels[2].ground - wheels[3].ground) / (4 * WZ);
      const slopeL = (wheels[0].ground + wheels[2].ground - wheels[1].ground - wheels[3].ground) / (4 * WX);
      if (on > 0.4) {
        const idle = !input.go && !input.back && Math.abs(vf) < 0.4;
        if (!idle) a -= G * 0.5 * clamp(slopeF, -1.2, 1.2);
        else vf *= 1 - Math.min(1, dt * 8);
        vl -= G * 0.18 * clamp(slopeL, -1.2, 1.2) * dt;
      }
      vf += a * on * dt;
      if (car.jolt > 30) vf *= 1 - Math.min(0.5, (car.jolt - 30) * 0.012) * dt * 6; // hard knocks cost speed
      const side = 26 * grip * (input.hand ? 0.3 : 1) * on * dt;
      car.slip = Math.max(0, Math.abs(vl) - 0.5) * on;
      vl -= clamp(vl, -side, side);

      const lock = 0.62 / (1 + Math.abs(vf) * 0.075);
      const want = (vf * Math.tan(car.steer * lock)) / (WZ * 2) * (input.hand ? 1.5 : 1);
      car.yawV += (want - car.yawV) * Math.min(1, dt * (3 + 9 * grip) * on);
      car.yaw += car.yawV * dt;
      car.vx = sy * vf + cy * vl; car.vz = cy * vf - sy * vl;
      car.x += car.vx * dt; car.z += car.vz * dt;
      car.speed = vf; car.throttle = Math.max(input.go, input.back * (vf < 0.4 ? 1 : 0));

      // --- body ---
      const af = (vf - pf) / dt, al = car.yawV * vf + (vl - pl) / dt * 0.3;
      car.vy += (lift - G) * dt; car.y += car.vy * dt;
      car.pitchV += ((tp + clamp(af, -20, 20) * 0.13 * on) / 0.5 - car.pitchV * 1.2) * dt;
      car.rollV += ((tr + clamp(al, -20, 20) * 0.2 * on) / 0.32 - car.rollV * 1.2) * dt;
      car.pitch = clamp(car.pitch + car.pitchV * dt, -0.95, 0.95);
      car.roll = clamp(car.roll + car.rollV * dt, -0.75, 0.75);
      if (Math.abs(car.pitch) === 0.95) car.pitchV = 0;
      if (Math.abs(car.roll) === 0.75) car.rollV = 0;
      // tipped over the rim: nothing holds it up any more
      const rim = world.HALF - Math.max(Math.abs(car.x), Math.abs(car.z));
      if (rim < 0.9 && hits < 3 && car.y < base + 0.3 || rim < -0.6) car.over = true;
      if (car.over) { const out = Math.abs(car.x) > Math.abs(car.z) ? [Math.sign(car.x), 0] : [0, Math.sign(car.z)]; car.vx += out[0] * 4 * dt; car.vz += out[1] * 4 * dt; }
      else if (car.y < base + 0.24) { car.y = base + 0.24; car.vy = Math.max(0, car.vy); }
      for (const w of wheels) w.spin += (vf + (car.throttle && pull < 0.7 ? 3 * Math.sign(input.go - input.back) : 0)) / radius * dt;
    };
    return car;
  }

  globalThis.HaulCar = { createCar, UPGRADES, SURFACE, G, WX, WZ };
}
