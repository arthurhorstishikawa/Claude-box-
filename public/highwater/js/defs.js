// Everything the tribe can build, learn and trade.
export const RES = ['food', 'wood', 'stone', 'cloth'];
export const RES_NAME = { food: 'Food', wood: 'Wood', stone: 'Stone', cloth: 'Cloth' };
const ERAS = ['Camp', 'Hamlet', 'Village', 'River town', 'Market town', 'City', 'Great city', 'Capital'];
const ERA_POP = [0, 14, 28, 45, 70, 110, 170, 260];
/** Growth never ends: past the last name the ages are simply counted. */
export const eraName = e => ERAS[e] || `Capital, age ${e - ERAS.length + 2}`;
export const eraPop = e => ERA_POP[e] ?? Math.round(260 * Math.pow(1.35, e - ERA_POP.length + 1) / 10) * 10;

// w,d footprint in cells · resist: wind (km/h) the roof shrugs off · hailproof: cm of hail
export const BUILD = {
  hearth:   { name: 'Hearth', w: 3, d: 3, cost: {}, work: 1, resist: 150, hail: 9, hidden: true, desc: 'The heart of the tribe. The storm bell hangs here.' },
  tent:     { name: 'Tent', w: 2, d: 2, cost: { wood: 8, cloth: 2 }, work: 0.4, house: 3, resist: 52, hail: 1.6, desc: 'Quick shelter for 3. Tears in hail and high wind.' },
  hut:      { name: 'Hut', w: 3, d: 3, cost: { wood: 26, stone: 6 }, work: 1, house: 5, resist: 84, hail: 4, desc: 'Thatch and timber home for 5.' },
  longhouse:{ name: 'Longhouse', w: 5, d: 3, cost: { wood: 60, stone: 34, cloth: 6 }, work: 2.2, house: 12, resist: 102, hail: 6, era: 1, desc: 'A sturdy hall for 12.' },
  field:    { name: 'Field', w: 4, d: 4, cost: { wood: 6 }, work: 0.6, slots: 2, resist: 999, hail: 99, flat: true, desc: 'Grain. Loves dark floodplain soil, sun and steady rain. Hates hail and standing water.' },
  lumber:   { name: 'Woodcutters', w: 2, d: 2, cost: { wood: 10 }, work: 0.5, slots: 2, resist: 80, hail: 4, desc: 'Fells nearby trees. Remember that trees slow floods and break the wind.' },
  fisher:   { name: 'Fishers', w: 2, d: 2, cost: { wood: 18 }, work: 0.6, slots: 2, resist: 72, hail: 4, near: 'water', desc: 'Steady food from the river. Build within reach of the bank.' },
  quarry:   { name: 'Quarry', w: 3, d: 3, cost: { wood: 20 }, work: 0.8, slots: 2, resist: 95, hail: 6, near: 'rock', desc: 'Cuts stone. Must stand beside bare rock.' },
  store:    { name: 'Storehouse', w: 3, d: 3, cost: { wood: 30, stone: 4 }, work: 1, cap: 130, resist: 88, hail: 4, desc: 'Holds 130 more of everything. Floodwater ruins what is inside.' },
  weaver:   { name: 'Weavers', w: 3, d: 2, cost: { wood: 22, stone: 6 }, work: 0.8, slots: 2, resist: 80, hail: 4, desc: 'Turns reeds and wool into cloth for tents, hail mats and trade.' },
  sky:      { name: 'Sky watch', w: 2, d: 2, cost: { wood: 26, stone: 10 }, work: 1, slots: 1, resist: 96, hail: 6, desc: 'A watcher sees storms sooner and more surely, and gathers lore.' },
  market:   { name: 'Market', w: 4, d: 3, cost: { wood: 34, cloth: 6 }, work: 1.1, slots: 1, resist: 70, hail: 2.5, desc: 'Lets you send caravans and trade with other villages.' },
  well:     { name: 'Well', w: 1, d: 1, cost: { stone: 16 }, work: 0.6, resist: 200, hail: 99, desc: 'Waters fields within 11 paces when the sky will not.' },
  cistern:  { name: 'Cistern', w: 2, d: 2, cost: { wood: 10, stone: 24 }, work: 0.9, resist: 300, hail: 99, desc: 'Catches rain and keeps it. Waters fields and helps douse fires within 14 paces, even when wells run low.' },
  cellar:   { name: 'Storm cellar', w: 2, d: 2, cost: { wood: 14, stone: 26 }, work: 1.1, resist: 500, hail: 99, refuge: 24, desc: 'Dug into the earth. 24 people wait out wind, hail and twisters unhurt. It fills in a flood, so dig it on high ground.' },
  mill:     { name: 'Windmill', w: 3, d: 3, cost: { wood: 44, stone: 18, cloth: 6 }, work: 1.6, slots: 1, resist: 92, hail: 5, era: 1, desc: 'Grinds grain when the wind blows, so 30 people eat a third less. Wants open ground, and a miller to furl the sails in a storm.' },
  healer:   { name: 'Healer', w: 3, d: 3, cost: { wood: 30, stone: 12, cloth: 6 }, work: 1.2, slots: 1, resist: 88, hail: 5, era: 1, desc: 'Mends the hurt twice as fast and lifts spirits.' },
  bridge:   { name: 'Bridge', w: 1, d: 2, cost: { wood: 44, stone: 12 }, work: 2, resist: 140, hail: 9, near: 'river', desc: 'Crosses the river, opening the road east. A big flood can carry it off.' },
};
export const BUILD_ORDER = ['field', 'hut', 'tent', 'lumber', 'fisher', 'store', 'sky', 'quarry', 'weaver', 'market', 'well', 'cistern', 'cellar', 'mill', 'healer', 'bridge', 'longhouse'];
/** Low stone things that wind, fire and scour leave alone. */
export const LOW = ['field', 'well', 'cistern', 'cellar'];

// Homes and workshops can be built upward for ever; each floor adds as much again.
export const TALL = ['hut', 'longhouse', 'store', 'weaver', 'fisher', 'lumber', 'quarry'];
export const rooms = (b, k) => (BUILD[b.kind][k] || 0) * (1 + (b.lv || 0));
export const crew = b => (BUILD[b.kind].slots || 0) + (b.lv || 0);
export const resist = b => BUILD[b.kind].resist + (b.brace ? 32 : 0) - (b.kind === 'mill' && !b.furl ? 18 : 0) - Math.min(18, 3 * (b.lv || 0));
export function floorCost(b) {
  const c = BUILD[b.kind].cost, k = 1 + 0.35 * (b.lv || 0), o = {};
  o.wood = Math.round((c.wood || 0) * 0.7 * k); o.stone = Math.round(((c.stone || 0) + 8) * 1.2 * k);
  if (c.cloth) o.cloth = Math.round(c.cloth * k);
  return o;
}
export const craftCost = n => 10 + 4 * n;

export const LORE = {
  stilts:  { name: 'Houses on stilts', cost: 6, desc: 'Raise any building above the flood for 14 wood.' },
  brace:   { name: 'Roped roofs', cost: 6, desc: 'Lash a roof down for 8 wood and 2 stone: it stands 32 km/h more wind.' },
  mats:    { name: 'Hail mats', cost: 6, desc: 'Woven covers over the fields. Costs 4 cloth a field, stops most hail.' },
  smoke:   { name: 'Smokehouse', cost: 7, desc: 'Food spoils at a third of the pace.' },
  river:   { name: 'River reading', cost: 8, desc: 'Watch a likely flood run over your own banks before it comes.' },
  seed:    { name: 'Hardy seed', cost: 8, desc: 'Crops stand cold and drought far better.' },
  stone:   { name: 'Stone-faced banks', cost: 9, desc: 'Levees wear away three times slower.' },
  tools:   { name: 'Iron tools', cost: 11, desc: 'All work goes a quarter faster.' },
};

export const FOLK = [
  { id: 'hollin', name: 'Hollin', kind: 'Hill folk', days: 1.0, side: 'west', gives: ['stone', 'wood'], wants: ['food', 'cloth'], hue: '#8d8fa8', note: 'Quarries high above the valley. Long winters.' },
  { id: 'saltmere', name: 'Saltmere', kind: 'Coast folk', days: 1.5, side: 'south', gives: ['food', 'cloth'], wants: ['wood', 'stone'], hue: '#4f9fb0', note: 'Fishers and salt-makers. Gales are their curse.' },
  { id: 'reedwick', name: 'Reedwick', kind: 'Marsh folk', days: 1.2, side: 'east', gives: ['cloth', 'food'], wants: ['stone', 'wood'], hue: '#8aa04c', note: 'Weavers across the river. The road needs a bridge.' },
];
export const RATE = { food: 1, wood: 1.15, stone: 2.1, cloth: 3.4 };

export const NAMES = 'Ama Bero Cael Dua Esk Fenn Goa Hild Issa Joru Kest Lio Mara Neth Orin Pell Quill Runa Sorrel Tam Una Vey Wren Yara Zeb Ash Brim Cory Dell Elm Finch Gale Haze Iva Juni Kit Lark Moss Nell Oda Pike Rue Sage Tarn Ulla Vale Wick Yew Zora Bram Coll Dara Ede Flint Gorse Heath'.split(' ');
