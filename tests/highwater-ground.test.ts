import { expect, it } from 'vitest';
(globalThis as any).window ??= {};
(globalThis as any).window.THREE ??= {
  DataTexture: class {},
};

it('Highwater: shade under a wall spreads evenly, keeps its weight and stays near', async () => {
  // @ts-expect-error untyped module
  const { soften } = await import('../public/highwater/js/ground.js');
  const S = 256,
    a = new Float32Array(S * S),
    sum = () => a.reduce((s, v) => s + v, 0);
  for (let z = 100; z < 112; z++) for (let x = 100; x < 112; x++) a[z * S + x] = 1;
  const was = sum();
  soften(a, 2, new Float32Array(S * S));
  expect(sum()).toBeCloseTo(was, 1);
  expect(a[106 * S + 106]).toBeCloseTo(1, 3);
  expect(a[104 * S + 99]).toBeCloseTo(a[104 * S + 112], 4);
  expect(a[99 * S + 106]).toBeCloseTo(a[106 * S + 99], 4);
  expect(a[104 * S + 98]).toBeGreaterThan(0.05);
  expect(a[104 * S + 94]).toBeLessThan(1e-4);
});
