/** Animal traits. Masses are mg of carbon, lengths cm, times terrarium days, speeds cm per second. */
export type AnimalId = 'springtail' | 'woodlouse' | 'worm' | 'snail' | 'spider' | 'centipede';
export interface AnimalDef {
  id: AnimalId; name: string; latin: string; blurb: string; role: string; group: number; // how many arrive together
  len: number; mass: number; born: number; // hatchling mass as a share of adult mass
  speed: number; run: number; turn: number; high: number; // body height as a share of length
  walls: boolean; floats: boolean;
  /** -1 nocturnal … +1 day-active */ diel: number; sense: number;
  resp: number; gut: number; transit: number; assim: number; grow: number; mature: number; life: number;
  clutch: number; egg: number; incub: number; rest: number; sexes: boolean; cap: number;
  /** water loss per day in dry air, and wetness it needs underfoot */ dry: number;
  temp: [number, number, number, number];
}
const D = (d: AnimalDef) => d;
export const ANIMALS: Record<AnimalId, AnimalDef> = {
  springtail: D({ id: 'springtail', name: 'Springtail', latin: 'Tomocerus vulgaris', blurb: 'Grazes mould and microbes. Leaps when alarmed', role: 'Microbe grazer', group: 12, len: 0.42, mass: 0.26, born: 0.12, speed: 0.55, run: 1.6, turn: 7, high: 0.22, walls: true, floats: true, diel: -0.15, sense: 1.5,
    resp: 0.085, gut: 0.16, transit: 0.24, assim: 0.5, grow: 0.42, mature: 0.6, life: 22, clutch: 8, egg: 0.03, incub: 2.6, rest: 3, sexes: false, cap: 150, dry: 1.5, temp: [-1, 8, 25, 33] }),
  woodlouse: D({ id: 'woodlouse', name: 'Pill woodlouse', latin: 'Armadillidium vulgare', blurb: 'Shreds dead leaves; rolls into a ball', role: 'Litter shredder', group: 6, len: 1.15, mass: 6, born: 0.035, speed: 0.75, run: 1.9, turn: 4.5, high: 0.3, walls: false, floats: false, diel: -0.75, sense: 2.4,
    resp: 0.042, gut: 0.11, transit: 0.42, assim: 0.36, grow: 0.23, mature: 0.45, life: 75, clutch: 9, egg: 0.2, incub: 5, rest: 15, sexes: true, cap: 70, dry: 0.95, temp: [1, 10, 27, 36] }),
  worm: D({ id: 'worm', name: 'Earthworm', latin: 'Dendrobaena octaedra', blurb: 'Eats soil, drags litter down, opens burrows', role: 'Soil engineer', group: 3, len: 5.6, mass: 11, born: 0.06, speed: 0.22, run: 1.1, turn: 1.8, high: 0.05, walls: false, floats: false, diel: -0.9, sense: 1.3,
    resp: 0.04, gut: 0.22, transit: 0.3, assim: 0.24, grow: 0.17, mature: 0.55, life: 95, clutch: 2, egg: 0.62, incub: 8, rest: 15, sexes: false, cap: 20, dry: 3.2, temp: [0, 7, 26, 31] }),
  snail: D({ id: 'snail', name: 'Rotund disc snail', latin: 'Discus rotundatus', blurb: 'Rasps algae off the glass, and your plants', role: 'Grazer', group: 2, len: 1.5, mass: 7, born: 0.04, speed: 0.11, run: 0.13, turn: 1.3, high: 0.5, walls: true, floats: false, diel: -0.45, sense: 4,
    resp: 0.036, gut: 0.16, transit: 0.4, assim: 0.5, grow: 0.18, mature: 0.55, life: 70, clutch: 5, egg: 0.3, incub: 7, rest: 20, sexes: false, cap: 18, dry: 0.8, temp: [1, 9, 25, 33] }),
  spider: D({ id: 'spider', name: 'Zebra jumping spider', latin: 'Salticus scenicus', blurb: 'Stalks by sight in daylight and pounces', role: 'Visual hunter', group: 1, len: 0.85, mass: 1.7, born: 0.06, speed: 1.5, run: 4.5, turn: 9, high: 0.35, walls: true, floats: false, diel: 0.95, sense: 7,
    resp: 0.045, gut: 0.4, transit: 0.5, assim: 0.78, grow: 0.13, mature: 0.6, life: 50, clutch: 4, egg: 0.13, incub: 7, rest: 21, sexes: true, cap: 12, dry: 0.3, temp: [3, 13, 32, 41] }),
  centipede: D({ id: 'centipede', name: 'Stone centipede', latin: 'Lithobius microps', blurb: 'Runs down prey in the dark by touch', role: 'Night hunter', group: 1, len: 2.1, mass: 3.1, born: 0.06, speed: 1.7, run: 5.2, turn: 6, high: 0.09, walls: false, floats: false, diel: -0.95, sense: 1.9,
    resp: 0.045, gut: 0.42, transit: 0.5, assim: 0.76, grow: 0.13, mature: 0.6, life: 80, clutch: 3, egg: 0.19, incub: 7, rest: 20, sexes: true, cap: 10, dry: 1.4, temp: [1, 8, 26, 34] }),
};
export const ANIMAL_NC = 0.21;
export const ANIMAL_IDS = Object.keys(ANIMALS) as AnimalId[];
