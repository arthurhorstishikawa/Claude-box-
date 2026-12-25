// Everything the tribe can build, learn and trade.
export const RES = ['food', 'wood', 'stone', 'cloth'];
/** Made and dug goods, for those who want more than a village. */
export const GOODS = ['clay', 'ore', 'coal', 'brick', 'iron', 'coin'];
export const RES_NAME = { food: 'Food', wood: 'Wood', stone: 'Stone', cloth: 'Cloth', clay: 'Clay', ore: 'Ore', coal: 'Coal', brick: 'Brick', iron: 'Iron', coin: 'Coins' };
const ERAS = ['Camp', 'Hamlet', 'Village', 'River town', 'Market town', 'City', 'Great city', 'Capital'];
const ERA_POP = [0, 14, 28, 45, 70, 110, 170, 260];
/** Growth never ends: past the last name the ages are simply counted. */
export const eraName = e => ERAS[e] || `Capital, age ${e - ERAS.length + 2}`;
export const eraPop = e => ERA_POP[e] ?? Math.round(260 * Math.pow(1.35, e - ERA_POP.length + 1) / 10) * 10;

// w,d footprint in cells · resist: wind (km/h) the roof shrugs off · hailproof: cm of hail
// warm: share of firewood its people save · rot: how fast floodwater eats the walls · fire: how readily it burns
/** Whether a building has a front, so that it matters which way it is turned. */
export const faces = k => !['field', 'orchard', 'bridge', 'dam', 'seawall', 'hearth'].includes(k) && !WALLS.includes(k);
export const BUILD = {
  hearth:   { name: 'Hearth', w: 3, d: 3, cost: {}, work: 1, resist: 150, hail: 9, hidden: true, desc: 'The heart of the tribe. The storm bell hangs here.' },
  tent:     { name: 'Tent', w: 2, d: 2, cost: { wood: 8, cloth: 2 }, work: 0.4, house: 3, resist: 52, hail: 1.6, desc: 'Quick shelter for 3. Tears in hail and high wind.' },
  hut:      { name: 'Hut', w: 3, d: 3, cost: { wood: 26, stone: 6 }, work: 1, house: 5, resist: 84, hail: 4, desc: 'Thatch and timber home for 5.' },
  turf:     { name: 'Turf house', w: 3, d: 3, cost: { wood: 12, stone: 12 }, work: 1, house: 4, resist: 136, hail: 12, warm: 0.6, rot: 2, fire: 0.3, desc: 'Sod walls half sunk in the ground. Shrugs off wind, hail and cold for 4, but floodwater melts it. Build high.' },
  pile:     { name: 'Stilt house', w: 3, d: 3, cost: { wood: 46, cloth: 2 }, work: 1.3, house: 5, resist: 76, hail: 4, raised: true, lore: 'stilts', desc: 'Born on stilts, for 5. Floods pass beneath it, wind finds it sooner.' },
  cob:      { name: 'Mud-brick house', w: 3, d: 3, cost: { wood: 8, clay: 24 }, work: 1.2, house: 5, resist: 104, hail: 7, warm: 0.45, cool: 5, rot: 2.6, fire: 0.2, desc: 'Thick earth walls for 5: cool in a heat wave, warm in frost, and nearly fireproof. Floodwater melts them.' },
  raft:     { name: 'Moored house', w: 3, d: 3, cost: { wood: 58, cloth: 4 }, work: 1.6, house: 5, resist: 72, hail: 4, floats: true, lore: 'moor', desc: 'Sits on a raft tied to four posts, for 5. It rises with a flood and settles again after. Only a fierce current can hurt it.' },
  round:    { name: 'Roundhouse', w: 3, d: 3, cost: { wood: 16, stone: 44 }, work: 1.7, house: 6, resist: 120, hail: 7, warm: 0.35, rot: 0.6, fire: 0.6, era: 1, desc: 'Thick stone ring for 6. The wind slides round it and it keeps its warmth.' },
  brickhouse:{ name: 'Brick house', w: 3, d: 3, cost: { wood: 24, brick: 26 }, work: 1.7, house: 8, resist: 128, hail: 10, warm: 0.4, rot: 0.35, fire: 0.25, era: 1, desc: 'Tile roof and brick walls for 8. Hard to burn, slow to rot.' },
  town:     { name: 'Townhouse', w: 3, d: 3, cost: { wood: 40, brick: 52, iron: 4 }, work: 2.6, house: 16, resist: 122, hail: 10, warm: 0.5, rot: 0.35, fire: 0.25, era: 2, desc: 'Three storeys on a small plot, for 16.' },
  court:    { name: 'Courtyard house', w: 5, d: 5, cost: { wood: 80, brick: 110, iron: 12, cloth: 12 }, work: 4.2, house: 36, resist: 134, hail: 10, warm: 0.6, rot: 0.35, fire: 0.25, era: 3, desc: 'Four wings round a sheltered yard, for 36.' },
  dome:     { name: 'Storm dome', w: 3, d: 3, cost: { wood: 14, stone: 46, brick: 20, iron: 6 }, work: 2.6, house: 10, resist: 240, hail: 99, warm: 0.55, cool: 4, rot: 0.2, fire: 0.1, era: 2, lore: 'cement', desc: 'A smooth shell of poured concrete for 10. The wind finds no edge to lift, and hail bounces off. Only a twister or a flood can hurt it.' },
  longhouse:{ name: 'Longhouse', w: 5, d: 3, cost: { wood: 60, stone: 34, cloth: 6 }, work: 2.2, house: 12, resist: 102, hail: 6, era: 1, desc: 'A sturdy hall for 12.' },
  field:    { name: 'Field', w: 4, d: 4, cost: { wood: 6 }, work: 0.6, slots: 2, resist: 999, hail: 99, flat: true, desc: 'Grain. Loves dark floodplain soil, sun and steady rain. Hates hail and standing water.' },
  orchard:  { name: 'Orchard', w: 4, d: 4, cost: { wood: 14, food: 12 }, work: 0.8, slots: 1, resist: 999, hail: 99, flat: true, desc: 'Five days to grow, then fruit year after year with no sowing. Late frost kills the blossom, and gales shake down the fruit.' },
  hive:     { name: 'Beehives', w: 2, d: 1, cost: { wood: 10, cloth: 2 }, work: 0.4, resist: 78, hail: 6, desc: 'Honey on warm, still, dry days. Fields and orchards within 12 paces grow a fifth faster.' },
  fold:     { name: 'Fold', w: 5, d: 4, cost: { wood: 22, food: 24 }, work: 0.8, slots: 1, resist: 999, hail: 99, flat: true, desc: 'Sheep, goats or cattle. Milk, wool and meat, and manure that feeds the fields within 13 paces. Floods drown them.' },
  lumber:   { name: 'Woodcutters', w: 2, d: 2, cost: { wood: 10 }, work: 0.5, slots: 2, resist: 80, hail: 4, desc: 'Fells nearby trees, and plants new ones in their place. Remember that trees slow floods and break the wind.' },
  fisher:   { name: 'Fishers', w: 2, d: 2, cost: { wood: 18 }, work: 0.6, slots: 2, resist: 72, hail: 4, near: 'water', desc: 'Steady food from the river. Build within reach of the bank.' },
  quarry:   { name: 'Quarry', w: 3, d: 3, cost: { wood: 20 }, work: 0.8, slots: 2, resist: 95, hail: 6, near: 'rock', desc: 'Cuts stone. Must stand beside bare rock.' },
  store:    { name: 'Storehouse', w: 3, d: 3, cost: { wood: 30, stone: 4 }, work: 1, cap: 130, resist: 88, hail: 4, desc: 'Holds 130 more of everything. Floodwater ruins what is inside.' },
  weaver:   { name: 'Weavers', w: 3, d: 2, cost: { wood: 22, stone: 6 }, work: 0.8, slots: 2, resist: 80, hail: 4, desc: 'Turns reeds and wool into cloth for tents, hail mats and trade.' },
  sky:      { name: 'Sky watch', w: 2, d: 2, cost: { wood: 26, stone: 10 }, work: 1, slots: 1, resist: 96, hail: 6, desc: 'A watcher sees storms sooner and more surely, and gathers lore.' },
  balloon:  { name: 'Balloon station', w: 3, d: 3, cost: { wood: 26, cloth: 14, iron: 2 }, work: 1.4, slots: 1, resist: 88, hail: 5, era: 1, lore: 'balloon', desc: 'Lets up a balloon each calm day to read the high winds, so a sky watch sees further and errs less. In rough weather none can fly.' },
  market:   { name: 'Market', w: 6, d: 5, cost: { wood: 40, cloth: 6 }, work: 1.2, slots: 1, resist: 70, hail: 2.5, desc: 'A square of stalls where your people trade with each other on dry, calm days, if somebody keeps it. Also sends caravans to other villages.' },
  well:     { name: 'Well', w: 1, d: 1, cost: { stone: 16 }, work: 0.6, resist: 200, hail: 99, desc: 'Waters fields within 11 paces when the sky will not.' },
  cistern:  { name: 'Cistern', w: 2, d: 2, cost: { wood: 10, stone: 24 }, work: 0.9, resist: 300, hail: 99, desc: 'Catches rain and keeps it. Waters fields and helps douse fires within 14 paces, even when wells run low.' },
  cellar:   { name: 'Storm cellar', w: 2, d: 2, cost: { wood: 14, stone: 26 }, work: 1.1, resist: 500, hail: 99, refuge: 24, desc: 'Dug into the earth. 24 people wait out wind, hail and twisters unhurt. It fills in a flood, so dig it on high ground.' },
  mill:     { name: 'Windmill', w: 3, d: 3, cost: { wood: 44, stone: 18, cloth: 6 }, work: 1.6, slots: 1, resist: 92, hail: 5, era: 1, desc: 'Grinds grain when the wind blows, so 30 people eat a third less. Wants open ground, and a miller to furl the sails in a storm.' },
  watermill:{ name: 'Water mill', w: 3, d: 3, cost: { wood: 40, stone: 34 }, work: 1.9, slots: 1, resist: 96, hail: 6, near: 'water', reach: 2, era: 1, desc: 'The river grinds the grain, so 45 people eat a third less. No wind needed, but low water, hard frost and flood all stop it.' },
  icehouse: { name: 'Ice house', w: 3, d: 3, cost: { wood: 24, stone: 28 }, work: 1.4, resist: 400, hail: 99, era: 1, lore: 'ice', desc: 'Packed with river ice in hard frost. While it lasts, food spoils far slower and heat waves harm fewer. Useless where it never freezes.' },
  sluice:   { name: 'Floodgate', w: 1, d: 1, cost: { wood: 14, stone: 6, iron: 1 }, work: 0.6, resist: 300, hail: 99, near: 'ditch', lore: 'gate', desc: 'Stands in a ditch. It drops by itself when the water nears the top of the banks and lifts again after, or you can work it by hand.' },
  windpump: { name: 'Wind pump', w: 2, d: 2, cost: { wood: 34, stone: 10, cloth: 4 }, work: 1.4, resist: 108, hail: 6, era: 1, lore: 'pump', desc: 'Lifts standing water off the land within 14 paces whenever the wind blows. It cannot hold back a river still in flood.' },
  bath:     { name: 'Bathhouse', w: 3, d: 3, cost: { wood: 24, stone: 32 }, work: 1.4, resist: 110, hail: 8, rot: 0.6, fire: 0.6, era: 1, desc: 'Hot water for a little firewood each day. A third less sickness, and good cheer, most of all in the cold.' },
  hall:     { name: 'Meeting hall', w: 5, d: 4, cost: { wood: 74, stone: 40, cloth: 8 }, work: 2.6, resist: 134, hail: 10, refuge: 40, era: 1, desc: 'Lifts every heart, and 40 people can sit out a storm under its great beams. Not proof against a twister.' },
  tavern:   { name: 'Tavern', w: 4, d: 3, cost: { wood: 40, stone: 12, cloth: 4 }, work: 1.6, slots: 1, resist: 98, hail: 6, era: 1, desc: 'Ale and company lift the spirit, twice as much in long rain, snow and cold. Uses a little food each day.' },
  firehall: { name: 'Fire hall', w: 3, d: 3, cost: { wood: 24, brick: 18, iron: 5 }, work: 1.7, slots: 2, resist: 112, hail: 8, fire: 0.3, era: 2, desc: 'Two fire hands with a pump put out any fire within 22 paces several times faster than buckets.' },
  boathouse:{ name: 'Boathouse', w: 3, d: 3, cost: { wood: 38, cloth: 4 }, work: 1.3, slots: 1, resist: 90, hail: 5, near: 'water', floats: true, rot: 0.6, desc: 'Rowers put out for anyone swept away within 80 paces and bring them back alive.' },
  school:   { name: 'Schoolhouse', w: 4, d: 3, cost: { wood: 42, stone: 22, cloth: 6 }, work: 1.8, slots: 1, resist: 98, hail: 6, era: 2, desc: 'A teacher gathers lore every day, more with more children, and everyone learns their trade a quarter faster.' },
  warehouse:{ name: 'Warehouse', w: 4, d: 4, cost: { wood: 40, brick: 44, iron: 4 }, work: 2.6, cap: 460, resist: 130, hail: 10, rot: 0.35, fire: 0.25, era: 2, desc: 'Brick walls and iron doors. Holds 460 more of everything.' },
  thresher: { name: 'Threshing barn', w: 4, d: 3, cost: { wood: 44, stone: 12 }, work: 1.6, resist: 98, hail: 6, era: 1, lore: 'gears', desc: 'Joined to a mill by a shaft, it beats up to 25% more grain out of every harvest. It does nothing by itself.' },
  mint:     { name: 'Mint', w: 3, d: 3, cost: { wood: 24, brick: 18, stone: 14 }, work: 1.8, slots: 1, resist: 118, hail: 8, fire: 0.5, era: 1, lore: 'coin', desc: 'Strikes 1 iron into 30 coins. Strike too many and prices rise.' },
  healer:   { name: 'Healer', w: 3, d: 3, cost: { wood: 30, stone: 12, cloth: 6 }, work: 1.2, slots: 1, resist: 88, hail: 5, era: 1, desc: 'Mends the hurt twice as fast and lifts spirits.' },
  granary:  { name: 'Granary', w: 3, d: 3, cost: { wood: 38, stone: 8 }, work: 1.2, cap: 60, resist: 92, hail: 5, raised: true, keeps: 160, desc: 'Raised on staddle stones. Keeps 160 food dry in a flood and slow to spoil.' },
  sawmill:  { name: 'Sawmill', w: 3, d: 3, cost: { wood: 40, stone: 20 }, work: 1.6, slots: 1, resist: 90, hail: 5, near: 'water', reach: 2, desc: 'The river turns the saw: up to 60% more wood from every tree. Stops in low water, hard frost and flood.' },
  claypit:  { name: 'Clay pit', w: 3, d: 3, cost: { wood: 12 }, work: 0.6, slots: 2, resist: 400, hail: 99, near: 'low', desc: 'Digs clay from the floodplain. Frozen or flooded ground cannot be dug, but each flood leaves more behind.' },
  kiln:     { name: 'Kiln', w: 2, d: 2, cost: { stone: 30, wood: 8 }, work: 1.2, slots: 1, resist: 170, hail: 12, fire: 0, hot: true, desc: 'Fires clay and wood into brick. Rain slows it, and in a dry wind its sparks travel.' },
  mine:     { name: 'Mine', w: 3, d: 3, cost: { wood: 46, stone: 10 }, work: 2, slots: 2, resist: 150, hail: 20, near: 'rock', refuge: 12, era: 1, desc: 'Brings up ore whatever the sky does, and shelters 12. Long rain seeps in and drowns the shaft.' },
  colliery: { name: 'Coal mine', w: 3, d: 3, cost: { wood: 50, stone: 14 }, work: 2, slots: 2, resist: 150, hail: 20, near: 'rock', refuge: 12, era: 1, desc: 'One load of coal burns as long as three of wood. Homes burn it in the cold, and engines run on it. Long rain floods the pit.' },
  engine:   { name: 'Engine house', w: 4, d: 3, cost: { brick: 36, iron: 16, stone: 10 }, work: 3, slots: 1, resist: 140, hail: 12, fire: 0.3, rot: 0.5, era: 2, lore: 'steam', desc: 'Steam turns your shafts with twice the strength of a mill, in dead calm, hard frost or low water. It burns coal, or wood if it must.' },
  dynamo:   { name: 'Power house', w: 2, d: 2, cost: { brick: 22, iron: 14 }, work: 2.2, resist: 130, hail: 10, rot: 1.5, fire: 0.5, era: 3, lore: 'spark', desc: 'Joined to a shaft, it lights every street and house within 24 paces at night, and lit workshops work longer days. Ice and gales bring its lines down.' },
  furnace:  { name: 'Furnace', w: 3, d: 3, cost: { brick: 30, stone: 20 }, work: 2, slots: 1, resist: 150, hail: 14, fire: 0, hot: true, era: 1, desc: 'Smelts ore and wood into iron. Homes within 9 paces share its warmth. Floodwater cracks it.' },
  smithy:   { name: 'Smithy', w: 3, d: 2, cost: { wood: 26, brick: 14, stone: 8 }, work: 1.4, slots: 1, resist: 108, hail: 7, fire: 0.6, era: 1, desc: 'Keeps tools sharp with a little iron, so all work goes 20% faster. Forges iron straps for roofs.' },
  rod:      { name: 'Lightning rod', w: 1, d: 1, cost: { wood: 8, iron: 5 }, work: 0.5, resist: 300, hail: 99, fire: 0, desc: 'Draws lightning within 18 paces safely into the ground.' },
  glass:    { name: 'Glasshouse', w: 4, d: 3, cost: { wood: 20, brick: 24, iron: 10 }, work: 2, slots: 1, resist: 84, hail: 1.3, era: 2, desc: 'Greens all year, even in snow, as long as there is sun. Hail is its ruin.' },
  guard:    { name: 'Guard hall', w: 4, d: 3, cost: { wood: 38, stone: 14 }, work: 1.5, slots: 4, resist: 100, hail: 6, era: 1, desc: 'Four guards drill here and meet raiders spear to spear. A drilled guard is worth nearly two.' },
  tower:    { name: 'Watchtower', w: 2, d: 2, cost: { wood: 22, stone: 18 }, work: 1.2, slots: 1, resist: 96, hail: 7, era: 1, desc: 'An archer who sees raiders most of a day off and shoots 15 paces. Wind, rain and fog spoil the aim.' },
  wall:     { name: 'Palisade', w: 4, d: 1, cost: { wood: 12 }, work: 0.5, resist: 118, hail: 99, tough: 1, era: 1, desc: 'Raiders must hack through it or go round. Your own folk use the gates. A great gale can flatten it.' },
  rampart:  { name: 'Stone wall', w: 4, d: 1, cost: { stone: 26 }, work: 1.1, resist: 420, hail: 99, tough: 3.5, fire: 0, rot: 0.3, era: 2, desc: 'Stands three times longer against axes, and wind and fire do nothing to it.' },
  ballista: { name: 'Great bow', w: 2, d: 2, cost: { wood: 34, iron: 8, cloth: 4 }, work: 1.6, slots: 1, resist: 130, hail: 8, era: 2, desc: 'One bolt fells a raider at 26 paces. Wet strings and high wind silence it.' },
  armoury:  { name: 'Armoury', w: 3, d: 3, cost: { wood: 24, brick: 20, stone: 10 }, work: 1.6, slots: 1, resist: 112, hail: 8, fire: 0.6, era: 2, desc: 'Turns 2 iron and 1 wood into helm, shield and spear for one guard, who then fights half as hard again.' },
  dam:      { name: 'Dam', w: 1, d: 2, cost: { stone: 60, brick: 30, wood: 20, iron: 10 }, work: 16, slots: 1, resist: 900, hail: 99, near: 'river', era: 1, lore: 'dam', desc: 'A wall from one side of the valley to the other. A real lake fills behind it: water in drought, steady power for your shafts, and a way across. It needs a keeper at the gates. In a huge storm, open them in time or it can burst.' },
  harbour:  { name: 'Harbour', w: 4, d: 3, cost: { wood: 54, stone: 12, cloth: 10 }, work: 2, slots: 3, resist: 96, hail: 6, near: 'water', reach: 3, floats: true, rot: 0.6, coast: true, desc: 'Boats put out past the river mouth each fair morning and bring back far more than river fishers. Bad weather can catch them out there.' },
  lighthouse:{ name: 'Lighthouse', w: 2, d: 2, cost: { stone: 46, wood: 14, iron: 3 }, work: 2.2, slots: 1, resist: 230, hail: 99, rot: 0.3, fire: 0.2, era: 1, coast: true, desc: 'Its lamp guides boats home in the dark, in fog and in storms. Far fewer are lost.' },
  seawall:  { name: 'Sea wall', w: 4, d: 1, cost: { stone: 30, wood: 4 }, work: 1.1, resist: 900, hail: 99, near: 'low', coast: true, desc: 'Two paces of stone against the sea. Build it in a line, from high ground to high ground: a storm surge finds every gap.' },
  station:  { name: 'Station', w: 5, d: 3, cost: { wood: 40, brick: 32, iron: 8 }, work: 2.6, slots: 1, resist: 120, hail: 8, rot: 0.5, fire: 0.4, era: 2, lore: 'rail', desc: 'Lay a railway from here to a neighbour, or to another of your towns. Trains take a third of the time and carry more, until floods or snow block the line.' },
  telegraph:{ name: 'Telegraph office', w: 2, d: 2, cost: { wood: 26, iron: 6 }, work: 1.4, slots: 1, resist: 112, hail: 7, era: 1, lore: 'wire', desc: 'A wire to another village. When a storm stands over them, you hear of it hours before it reaches you. Ice and gales bring the wire down.' },
  dryer:    { name: 'Drying racks', w: 3, d: 2, cost: { wood: 14 }, work: 0.5, resist: 74, hail: 5, lore: 'dry', desc: 'Fish, meat and fruit hung in dry, moving air, in summer heat or hard frost. 90 food put by here hardly spoils. Rain undoes the day\'s work, unless you ring the bell in time.' },
  watertower:{ name: 'Water tower', w: 2, d: 2, cost: { wood: 20, brick: 16, iron: 6 }, work: 2, resist: 112, hail: 10, rot: 0.4, era: 2, lore: 'pipes', desc: 'A tank on tall legs, pumped full by a shaft or by electricity. Clean water at every door, so far less fever, and hydrants for fires within 26 paces. The pipes freeze in hard frost.' },
  pylon:    { name: 'Power pole', w: 1, d: 1, cost: { wood: 12, iron: 3 }, work: 0.5, resist: 150, hail: 99, fire: 0.5, era: 3, lore: 'grid', desc: 'Carries electricity 24 paces round it, and joins the next pole up to 36 paces off. Ice and gales bring the lines down.' },
  hydro:    { name: 'River turbine', w: 3, d: 3, cost: { brick: 20, iron: 18, stone: 14 }, work: 2.6, resist: 132, hail: 11, rot: 0.6, fire: 0.3, near: 'water', reach: 2, era: 3, lore: 'hydro', desc: 'An iron wheel in the stream makes electricity day and night, with no fuel and no crew. Weak in a drought, still in hard frost, and stopped by a big flood.' },
  plant:    { name: 'Power station', w: 5, d: 4, cost: { brick: 64, iron: 40, stone: 24 }, work: 5, slots: 2, resist: 142, hail: 12, rot: 0.5, fire: 0.3, near: 'water', reach: 5, era: 4, lore: 'plant', desc: 'Enough electricity for a whole town. It burns coal, or wood if it must, only as fast as the lines ask. It is cooled by the river, so low water holds it back. Its smoke drifts downwind.' },
  cell:     { name: 'Battery house', w: 2, d: 2, cost: { iron: 18, brick: 14, clay: 10 }, work: 2, resist: 140, hail: 12, rot: 1.2, fire: 1.2, era: 3, lore: 'cell', desc: 'Stores what is made to spare by day, for the dark hours and for low water. Floodwater drains it.' },
  coldstore:{ name: 'Cold store', w: 3, d: 3, cost: { brick: 34, iron: 14, wood: 12 }, work: 2.4, cap: 160, resist: 134, hail: 12, rot: 0.4, fire: 0.3, era: 3, lore: 'cool', desc: 'Holds 160 more, and food hardly spoils while it has electricity. In a long power cut it warms up.' },
  radio:    { name: 'Radio mast', w: 2, d: 2, cost: { iron: 18, wood: 16, brick: 8 }, work: 2.2, slots: 1, resist: 146, hail: 12, era: 3, lore: 'radio', desc: 'Calls the fishing boats home before a storm breaks, warns caravans in time, and sounds a siren so people run for shelter. Music in the evenings lifts spirits.' },
  radar:    { name: 'Storm radar', w: 3, d: 3, cost: { iron: 34, brick: 24, wood: 10 }, work: 3.4, resist: 138, hail: 12, era: 4, lore: 'radar', desc: 'Shows every storm around the valley as it moves, on a screen in the sky panel. Even squalls and twisters are seen half a day off. It needs steady electricity.' },
  memorial: { name: 'Memorial stone', w: 1, d: 1, cost: { stone: 18 }, work: 0.8, resist: 900, hail: 99, fire: 0, desc: 'Cut with the story of your worst storm, and the names of those it took. People find comfort in it.' },
  bridge:   { name: 'Bridge', w: 1, d: 2, cost: { wood: 44, stone: 12 }, work: 2, resist: 140, hail: 9, near: 'river', desc: 'Crosses the river, opening the road east. A big flood can carry it off.' },
};
export const GROUPS = {
  Homes: ['tent', 'hut', 'turf', 'cob', 'pile', 'raft', 'round', 'longhouse', 'brickhouse', 'dome', 'town', 'court'],
  Food: ['field', 'orchard', 'fold', 'fisher', 'harbour', 'hive', 'store', 'granary', 'mill', 'watermill', 'glass', 'dryer', 'coldstore', 'warehouse'],
  Work: ['lumber', 'sawmill', 'quarry', 'weaver', 'claypit', 'kiln', 'mine', 'colliery', 'furnace', 'smithy', 'thresher', 'engine', 'dam'],
  Power: ['dynamo', 'pylon', 'hydro', 'plant', 'cell'],
  Weather: ['sky', 'balloon', 'telegraph', 'radio', 'radar', 'sluice', 'seawall', 'lighthouse', 'firehall', 'boathouse', 'well', 'cistern', 'watertower', 'cellar', 'windpump', 'icehouse', 'rod'],
  Folk: ['market', 'mint', 'healer', 'bath', 'tavern', 'hall', 'school', 'memorial', 'bridge', 'station'],
  Guard: ['guard', 'tower', 'wall', 'rampart', 'ballista', 'armoury'],
};
export const BUILD_ORDER = Object.values(GROUPS).flat();
/** What the fires turn into what, per piece made, and how many a full crew makes in a day. */
export const RECIPE = {
  kiln: { from: { clay: 1.5, wood: 0.5 }, to: 'brick', rate: 9 },
  furnace: { from: { ore: 2, wood: 2 }, to: 'iron', rate: 4.5 },
  mint: { from: { iron: 1 / 30 }, to: 'coin', rate: 100 },
};
/** Low stone things that wind, fire and scour leave alone. */
/** Built in runs. They stop raiders, not your own people. */
export const WALLS = ['wall', 'rampart'];
/** Buildings a river wheel turns. */
export const WHEELS = ['sawmill', 'watermill', 'hydro'];
export const LOW = ['sluice', 'field', 'orchard', 'fold', 'well', 'cistern', 'cellar', 'claypit', 'icehouse', 'dam', 'seawall', 'memorial'];
/** Whether a building has shutters to bar. */
export const shutters = k => !LOW.includes(k) && !WALLS.includes(k) && !['tent', 'bridge', 'hearth', 'market', 'hive', 'rod', 'dryer', 'pylon', 'plant', 'radio', 'watertower', 'windpump', 'ballista', 'tower'].includes(k);

// Homes and workshops can be built upward for ever; each floor adds as much again.
export const TALL = ['hut', 'cob', 'pile', 'warehouse', 'school', 'round', 'longhouse', 'brickhouse', 'town', 'court', 'store', 'granary', 'weaver', 'fisher', 'lumber', 'quarry', 'claypit', 'kiln', 'mine', 'colliery', 'furnace', 'smithy', 'guard', 'tower', 'armoury', 'mint'];
/** Worked downward or outward, so a floor more changes nothing about the wind. */
export const DEEP = ['quarry', 'claypit', 'mine', 'colliery', 'kiln', 'furnace'];
export const rooms = (b, k) => (BUILD[b.kind][k] || 0) * (1 + (b.lv || 0));
export const crew = b => (BUILD[b.kind].slots || 0) + (b.lv || 0);
/** Walls shared with the buildings next door. */
export const mates = b => (b.row ? (b.row[0] ? 1 : 0) + (b.row[1] ? 1 : 0) : 0);
/** Share of firewood a house saves: thick walls, and walls that face a neighbour instead of the wind. */
export const warmOf = b => Math.min(0.75, (BUILD[b.kind].warm || 0) + 0.09 * mates(b));
export const resist = b => BUILD[b.kind].resist + 5 * mates(b) + (b.brace ? 32 : 0) + (b.strap ? 26 : 0) + (b.code ? 14 : 0) + (b.barred ? 14 : 0) - (b.kind === 'mill' && !b.furl ? 18 : 0) - (DEEP.includes(b.kind) ? 0 : Math.min(18, 3 * (b.lv || 0)));
export const hailproof = b => BUILD[b.kind].hail + (b.strap ? 1.5 : 0) + (b.barred ? 1 : 0);
export function floorCost(b) {
  const c = BUILD[b.kind].cost, k = 1 + 0.35 * (b.lv || 0), o = {};
  o.wood = Math.round((c.wood || 0) * 0.7 * k); o.stone = Math.round(((c.stone || 0) + 8) * 1.2 * k);
  for (const r of ['cloth', 'brick', 'iron']) if (c[r]) o[r] = Math.round(c[r] * (r === 'cloth' ? 1 : 0.8) * k);
  if (c.brick) o.stone = Math.round(o.stone * 0.4);
  for (const r in o) if (!o[r]) delete o[r];
  return o;
}
export const craftCost = n => 10 + 4 * n;

export const LORE = {
  stilts:  { name: 'Houses on stilts', cost: 6, desc: 'Lets you build stilt houses, and raise other buildings above the flood for 14 wood.' },
  moor:    { name: 'Moored rafts', cost: 8, desc: 'Lets you build moored houses, which float up with the flood.' },
  shutter: { name: 'Storm shutters', cost: 5, desc: 'When the bell rings, people bar every shutter: homes and workshops stand 14 km/h more wind and bigger hail until it stops.' },
  dry:     { name: 'Drying racks', cost: 5, desc: 'Lets you build racks that dry food in sun, wind and frost, so it keeps.' },
  shoes:   { name: 'Snowshoes', cost: 5, desc: 'People cross deep snow nearly as fast as bare ground.' },
  brace:   { name: 'Roped roofs', cost: 6, desc: 'Lash a roof down for 8 wood and 2 stone: it stands 32 km/h more wind.' },
  mats:    { name: 'Hail mats', cost: 6, desc: 'Woven covers over the fields. Costs 4 cloth a field, stops most hail.' },
  smoke:   { name: 'Smokehouse', cost: 7, desc: 'Food spoils at a third of the pace.' },
  river:   { name: 'River reading', cost: 8, desc: 'Watch a likely flood run over your own banks before it comes.' },
  boil:    { name: 'Boiled water', cost: 7, desc: 'Fouled water sickens far fewer. Takes a little more firewood.' },
  ice:     { name: 'Ice keeping', cost: 7, desc: 'Lets you build an ice house, to carry the cold of winter into summer.' },
  pump:    { name: 'Wind pumps', cost: 9, desc: 'Lets you build pumps that dry out flooded land.' },
  gears:   { name: 'Shafts and gears', cost: 8, desc: 'Lets you lay shafts from a mill, in Ground, to drive saws, looms, bellows, hammers and pumps. Also lets you build a threshing barn.' },
  muck:    { name: 'Composting', cost: 7, desc: 'Fields lose half as much heart at each harvest, and rested ones mend faster.' },
  seed:    { name: 'Hardy seed', cost: 8, desc: 'Crops stand cold and drought far better.' },
  gate:    { name: 'Floodgates', cost: 8, desc: 'Lets you build gates in your ditches. They let water in when you want it and hold a flood out.' },
  med:     { name: 'Vaccination', cost: 10, after: 'boil', desc: 'Fever hardly passes from one person to the next, and kills far fewer.' },
  pipes:   { name: 'Waterworks', cost: 11, after: 'gears', desc: 'Lets you build a water tower, for clean water at every door and hydrants against fire.' },
  dam:     { name: 'Dams', cost: 13, after: 'gate', desc: 'Lets you build a wall across the valley and keep a lake behind it, for dry years and for power.' },
  balloon: { name: 'Weather balloons', cost: 10, desc: 'Lets you build a balloon station, for the surest forecasts there are.' },
  plough:  { name: 'Snow ploughs', cost: 7, desc: 'Roads and paths are kept clear, so snow no longer slows anyone on them.' },
  cement:  { name: 'Concrete', cost: 11, desc: 'Lets you build storm domes, homes that shrug off nearly any wind.' },
  steam:   { name: 'Steam engines', cost: 14, after: 'gears', desc: 'Lets you build engine houses, which turn shafts whatever the weather.' },
  wire:    { name: 'Telegraph', cost: 11, after: 'steam', desc: 'Lets you build a telegraph office and run a wire to other villages, for news of storms already over them.' },
  rail:    { name: 'Railways', cost: 17, after: 'steam', desc: 'Lets you build a station and lay rails to neighbours and to your own towns.' },
  spark:   { name: 'Electric light', cost: 18, after: 'steam', desc: 'Lets you build a power house to light the village after dark.' },
  grid:    { name: 'Power lines', cost: 9, after: 'spark', desc: 'Lets you build poles that carry electricity across the whole village.' },
  hydro:   { name: 'River turbines', cost: 11, after: 'spark', desc: 'Lets you build a wheel in the river that makes electricity, with no coal and no shaft.' },
  plant:   { name: 'Power stations', cost: 15, after: 'spark', desc: 'Lets you build a great coal-fired station by the river, to light a whole town.' },
  cell:    { name: 'Batteries', cost: 11, after: 'spark', desc: 'Lets you build battery houses, to keep power for dark hours and low water.' },
  cool:    { name: 'Cooling', cost: 12, after: 'spark', desc: 'Lets you build a cold store, and puts a fan in every home with electricity: heat waves harm half as many there.' },
  radio:   { name: 'Radio', cost: 13, after: 'spark', desc: 'Lets you build a radio mast, to call boats and caravans in from a storm.' },
  radar:   { name: 'Storm radar', cost: 18, after: 'radio', desc: 'Lets you build a radar that shows storms as they come, and leaves them nowhere to hide.' },
  coin:    { name: 'Coinage', cost: 9, desc: 'Coins instead of swaps: people nearly always find what they want at the market, work can be paid, and other villages buy and sell for coin. Lets you build a mint.' },
  stone:   { name: 'Stone-faced banks', cost: 9, desc: 'Levees wear away three times slower.' },
  tools:   { name: 'Iron tools', cost: 11, desc: 'All work goes a quarter faster.' },
};

/** The lore a building rests on, if the tribe has not learned it yet. */
export const unlearned = (known, kind) => { const l = BUILD[kind].lore; return l && !known[l] ? l : ''; };

export const FOLK = [
  { id: 'hollin', name: 'Hollin', kind: 'Hill folk', days: 1.0, side: 'west', gives: ['stone', 'wood'], wants: ['food', 'cloth'], hue: '#8d8fa8', note: 'Quarries high above the valley. Long winters.' },
  { id: 'saltmere', name: 'Saltmere', kind: 'Coast folk', days: 1.5, side: 'south', gives: ['food', 'cloth'], wants: ['wood', 'stone'], hue: '#4f9fb0', note: 'Fishers and salt-makers. Gales are their curse.' },
  { id: 'reedwick', name: 'Reedwick', kind: 'Marsh folk', days: 1.2, side: 'east', gives: ['cloth', 'food'], wants: ['stone', 'wood'], hue: '#8aa04c', note: 'Weavers across the river. The road needs a bridge.' },
];
export const RATE = { food: 1, wood: 1.15, stone: 2.1, cloth: 3.4, clay: 1, ore: 2.4, coal: 2.6, brick: 3.4, iron: 9, coin: 0.25 };

export const NAMES = 'Ama Bero Cael Dua Esk Fenn Goa Hild Issa Joru Kest Lio Mara Neth Orin Pell Quill Runa Sorrel Tam Una Vey Wren Yara Zeb Ash Brim Cory Dell Elm Finch Gale Haze Iva Juni Kit Lark Moss Nell Oda Pike Rue Sage Tarn Ulla Vale Wick Yew Zora Bram Coll Dara Ede Flint Gorse Heath'.split(' ');
/** What the top and the middle of an odd building are called. */
export const PARTS = { pylon: ['Lines', 'Pole'], watertower: ['Tank', 'Legs'], radar: ['Dish', 'Walls'], radio: ['Mast', 'Walls'], dryer: ['Cover', 'Racks'] };
/** Buildings and lore that are no more, and what a village that had them is given instead. */
const GONE = { turbine: { iron: 24, wood: 12, cloth: 4 }, solar: { iron: 16, brick: 12, stone: 6 } }, HEIR = { vane: 'hydro', solar: 'plant' };
export function retire(d) {
  if (!d?.buildings) return d; for (const k in HEIR) if (d.known?.[k]) { d.known[HEIR[k]] = d.known[k]; delete d.known[k]; } if (!d.buildings.some(b => GONE[b.kind])) return d;
  for (const b of d.buildings) for (const r in GONE[b.kind] || {}) d.res[r] = (d.res[r] || 0) + GONE[b.kind][r]; d.buildings = d.buildings.filter(b => !GONE[b.kind]); return d;
}
