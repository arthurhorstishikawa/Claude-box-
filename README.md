# Aeolus — a planetary climate sandbox

Aeolus is a browser space sandbox, in the spirit of Universe Sandbox, that puts **climate and
weather** first. Stars evolve, planets orbit under real N-body gravity, and every rocky world
runs a live climate model: radiation, greenhouse gases, clouds, winds, rain and snow, sea ice,
sea level, storms, vegetation and civilizations. Gas giants get banded jets, vortices and
cloud decks you can dive into.

Change anything — push a planet closer to its star, add CO₂, crash an asteroid into it, let a
civilization industrialize — and watch the climate respond.

## Highlights

- **Physical stars**: main sequence through giants, white dwarfs, neutron stars and black
  holes; blackbody colours; brown dwarfs that cool forever, so their habitable zones creep
  inward.
- **Climate on every world**: two-layer radiative–convective columns coupled by heat
  transport; gray-gas greenhouse effect (CO₂, H₂O, CH₄, NH₃, SO₂, CFCs, collision-induced
  absorption); clouds; Hadley cells, jets and ITCZ; hydrology with oceans, lakes, snow and
  glaciers; sea ice; CO₂/N₂ frost; storms and hurricanes; the carbonate–silicate cycle;
  atmospheric escape.
- **Model tiers by time speed**: full *weather* at slow speeds, *seasonal* means when faster,
  and a *simple* latitude-band energy-balance model for geological time scales.
- **Life and civilizations**: vegetation whose pigment matches the star's light (black plants
  under brown dwarfs, red under M dwarfs, green under the Sun) and changes albedo; biosphere
  oxygen and methane; civilizations that grow, burn fossil fuels, clear forests, warm their
  world — and can collapse because of it. City lights show up on night sides.
- **Oceans, ice ages and drifting continents**: wind-driven ocean gyres with western boundary
  currents carry heat poleward; axial precession (≈26 kyr for Earth) shifts the seasons over
  millennia; on plate-tectonic worlds the continents drift ~5 cm/yr and collide over millions
  of years; volcanoes erupt (or set one off) and their sulfate haze cools the planet.
- **Evolution**: life starts as single cells (first at hydrothermal vents) and climbs Earth's
  ladder of major transitions, each gated by its world: oxygenic photosynthesis, the Great
  Oxidation, complex (eukaryotic) cells, multicellular life, an explosion of animals in the
  sea, then plants and animals on land — and finally intelligence. Underneath runs a **tree of
  lineages** (archaea, bacteria, cyanobacteria, protists, algae, fungi, plants, animals), each
  adapted to a temperature niche: lineages split, drift toward the climate they live in and die
  out when it leaves them behind, so abrupt warming, snowballs and big impacts cause **mass
  extinctions** followed by recoveries. The Life tab shows the timeline, biodiversity and the
  tree of life. **Microbial life is visible**: plankton blooms swirl along coasts and in cold
  upwelling seas (purple before oxygenic photosynthesis, then tinted by the star-matched
  pigment), microbial mats darken wet ground before plants arrive, and pink snow algae spread
  on melting snow (darkening it a little). Biomes (tundra, boreal and temperate forest,
  grassland, desert, savanna, rainforest) are mapped from the climate. Civilizations can adopt
  a carbon tax, geoengineer the stratosphere, wage nuclear war (nuclear winter), and settle
  other worlds of their system once they are spacefaring.
- **Ice caps and ice sheets**: snow that survives the summers builds glaciers; ice sheets
  *flow* (Glen's flow law: kilometre-thick domes spread toward their margins, faster when
  warm), calve icebergs into the sea and push out floating ice shelves in cold water. The
  locked-up water lowers the sea (the Climate tab gives the ice volume and its sea-level
  equivalent). Ice sheets stand on the land as smooth domes kilometres high, with crevasse
  fields and bare blue ice at their margins.
- **Civilizations with agency**: they react to their own warming (a carbon tax, then
  geoengineering), go carbon-free, shade or warm their home world as their star changes,
  terraform the best neighbouring planet (thicker air, greenhouse gases or sunshades, comet
  water, oxygen, life) and settle it, evacuate a dying home world, and finally send colony
  ships at 3% of light speed to other star systems — tick *Add a second star system* in
  ✨ Create, or load the *Reaching the stars* scenario.
- **Empires and war**: every civilization flies an empire's flag. Empires expand from world to
  world and star to star, meet when they share a star system, and grow wary or hostile. At war
  they bombard and invade each other's worlds, raid terraforming stations and send war fleets
  between the stars; worlds change hands, colonies break away, weary empires make peace and
  beaten ones fall. Diplomacy buttons in the Life tab let you declare war or make peace
  yourself; load *Rival empires* to watch it unfold.
- **Stars that live**: red dwarfs flare (rare superflares slowly erode close-in atmospheres).
- **Checked against the real Solar System**: a validation suite holds Earth (288 K, albedo
  0.30, 33 K of greenhouse warming, ~60% cloud, ~2.7 mm of rain a day), Venus, Mars, Titan,
  the Moon, Mercury, the Galilean moons and the giant planets to reference values, and checks
  that the climate comes out the same whether time runs slowly or fast.
- **Tides and giant impacts**: tides heat Io, lock close-in worlds, push the Moon outward by
  centimetres a year and lengthen the day; a glancing planet-sized impact leaves a moon behind.
- **Build galaxies by hand**: start from a black hole whose own mass holds the galaxy
  together — supermassive (Sgr A*-like), ultramassive (M87*-like), or one with the mass of a
  whole galaxy (10¹¹ or 10¹² M☉) — or from a galactic core whose black hole also carries the
  gravity of a bulge, disc and dark-matter halo (spiral, dwarf or giant elliptical). Then add
  stars one by one, spray star clusters, or fill a spiral disc in one click; double-click any
  star and give it planets, which keep their climates while riding a 200-million-year galactic
  orbit. Stars follow the real mix of masses (mostly red dwarfs). The Overview shows the
  rotation curve with your stars on it: falling off around a bare black hole, flat where dark
  matter holds it up. Galaxies attract each other: launch one at another.
- **Scale grid** (`G`, or *Grid* in the view panel): a grid on the orbital plane through the
  focus whose spacing follows the zoom in round numbers (km, AU, pc, kpc, Mpc); the current
  spacing shows at the bottom (▦ 2 kpc). On by default; hidden while you are close to a world.
- **Place in 3D**: with a toolbox item armed, a bar lifts the point above or below the plane
  (`[` `]` or Shift + wheel), tilts the orbit out of the plane (`{` `}`), or switches to the plane
  facing the camera (`P`) so you can put bodies anywhere by turning the view. A ghost marker with a
  stem down to the plane shows exactly where it will go, and a ruler line to what it would orbit
  reads off the distance and the orbit's period (e.g. "8.2 kpc from Galactic black hole · one
  orbit 212 Myr").
- **Launch anything**: arm a toolbox item and *drag* to throw it — a preview line shows the
  orbit (or the escape, or the crash) before you let go. A plain click still gives a circular
  orbit.
- **Impacts** release energy, heat the atmosphere, loft dust (impact winter) and **carve
  craters** into the procedural terrain.
- **Procedural worlds**: every surface — continents, plate boundaries, volcanoes, ice shells,
  dunes — is generated, never copied from real maps.
- **Create your own systems**: the ✨ *Create* button builds a procedural planetary system
  around any kind of star (Sun-like, K, M, ultracool, brown dwarf, white dwarf, binary). Planets
  form where physics puts them (rocky inside the snow line, giants beyond it), are spaced for
  long-term stability, and a guaranteed habitable world gets its CO₂ tuned against the climate
  model. In the toolbox, **🎲 Random rocky** and **🎲 Random giant** drop a random planet onto a
  stable orbit around the current star (type, air and water follow from where it lands), and
  *Design a planet* lets you set everything by hand.
- **On the ground**: forests coloured by the star-matched pigment (turning in autumn), rain,
  snow and lightning from the local weather, aurorae over magnetized worlds, and eclipse
  shadows from moons and planets (with a copper-red lunar eclipse).
- **Rendering**: HDR with **human-eye adaptation** in *Realistic* mode (fly close to a star
  and everything else vanishes; on a planet's night side your eye adapts and the stars and
  Milky Way come out), an *Enhanced* mode that keeps everything visible, Milky Way / stars /
  black backgrounds, physically based atmospheric scattering (blue skies, red sunsets,
  Martian butterscotch), volumetric clouds, landing on rocky planets and diving through gas
  giant cloud decks. At night the eye dark-adapts in two stages and switches to rod vision:
  colours drain to a silvery blue, a full Moon lights the landscape, starlight and airglow
  barely do. Thick atmospheres scatter light many times: they look milky and soft-edged
  from space and veil the ground below.
- **Stars as the eye sees them**: each star is a point-spread function — a pixel-wide core
  holding its light and a faint halo scattered in the eye — so bright stars look bigger without
  the total light changing, and the sky follows real star counts (a handful of bright stars,
  thousands near the naked-eye limit; faint ones look white because colour vision needs more
  light). Seen from the ground, stars and suns are dimmed and reddened by the air they shine
  through (a red, dim setting sun), and stars twinkle — more near the horizon, where they
  flash colours. A bright sky hides them: stars fade out through twilight (the first bright
  ones appear around the end of civil twilight) and the Milky Way needs a truly dark sky.
  Bright stars glare with the eye's fine radial streaks and a faint rainbow
  halo (Realistic) or soft diffraction spikes (Enhanced).
- **Performance**: a Low / Medium / High quality setting (cloud ray-marching steps and
  resolution); Low and Medium lower the resolution automatically when frames get slow and
  raise it again when there is headroom. Light metering for the eye reads back the frame
  without stalling the GPU.

## Highwater

`public/highwater/` holds a separate mobile game, served at `/highwater/`: lead a tribe through
storms and floods, trade with three neighbouring villages and grow without limit. It is plain
JavaScript with a vendored three.js, so it needs no build step.

- **Flooding** is a shallow-water solver (local-inertia, 128 x 128 cells) with exact mass
  conservation, soil that soaks and saturates, silt, scouring levees and an upstream catchment
  (`js/water.js`, `js/weather.js`).
- **Weather** includes hail, squalls, twisters, ice storms, dust storms, dry lightning and
  river ice jams. Forecasts carry honest odds: storms can arrive early, change kind or never come.
  Storms need real causes (warm afternoons, dry ground, near-freezing air), and some years run
  hotter or colder than others.
- **The weather book** (`js/almanac.js`) records daily highs, lows, rain and gusts, keeps all-time
  records and compares years. After two full years it guesses at the next summer or winter.
- **Buildings** have a roof, walls and footings that fail separately.
  Windmills run on the wind, cisterns save rain for drought and fire, and storm cellars shelter
  people from anything but a flood.
- **Industry**: clay pits, kilns, mines, furnaces and a smithy make brick and iron for sturdier
  homes, roof straps, lightning rods and glasshouses. Rain slows kilns and drowns mines, dry
  winds carry sparks, and the river drives the sawmill.
- **People** (`js/people.js`): everyone has an age, a nature, trades that improve with practice, a
  partner, parents, children and a short story. A person ages ten years to each valley year.
  Children play and eat less, the old bring lore, and heat, cold and hunger are hardest on both.
- **A new start each time**: the first valley is drawn at random, from river valley, high valley, low
  country, dry country or deep forest, between 6 and 53 degrees north, and the world is laid out round it.
- **One sky** (`weather.js`, `region.js`): the oldest settlement makes the weather and its neighbours get
  what reaches them of it, hours earlier or later and as their own air allows. Far lands have their own.
  Settlements already in a storm light signal fires for the one it will reach next.
- **Building on what is known** (`defs.js`, `crafts.js`): some buildings need a piece of lore first, set
  by `lore` in `BUILD` and checked both in the Build sheet and when placing. `crafts.js` holds the rules
  for orchards, hives, water mills, wind pumps, ice houses, bathhouses, schools and moored houses, and
  settlements under a steward use the same ones.
- **Who works where** (`work.js`): every place at every workplace is weighed by what the village needs
  today (days of food, firewood, season, full stores, missing goods), and the weightiest are filled first,
  so a second farmer never keeps a mine empty. It is worked out again through the day, for villages under a
  steward too. `b.top` fills a place before all others; `p.set` marks someone the player placed by hand.
- **Floors** (`up` in `models.js`): new floors stand on the house, in its own walls, on a beam with joist ends
  showing. Timber houses over four storeys get stone lower down. A half-built house is the finished model
  cut off at the height reached, inside scaffolding.
- **Flatten** (`level.js`): pick a height, drag a box, and folk dig or fill every free square to match, half a
  pace at a time. Earth dug is earth to fill with (2 loads per half pace); rock is slow and gives stone.
- **Market and coin** (`market.js`): on dry, calm days, while somebody keeps the market, people carry their wares to its five stalls,
  others go round them, and each deal needs a buyer and a seller standing face to face. Before Coinage is learned a swap only works
  if each wants what the other has. After it, buyers pay from their purses at prices that follow scarcity and the coin in circulation,
  the store pays wages and gets coin back when people buy from it, and caravans and the mint bring in new coin.
- **Steam and light** (`engines.js`, drawn by `fixtures.js`): an engine house turns shafts in any weather on coal, or on wood at three to one.
  A power house on the shaft lights everything within 24 paces, so lit workshops work longer days. Ice and gales bring the lines down.
  Also here: weather balloons (one more step of forecast skill), fire hands, rowers who fetch people out of the river, and the tavern.
- **Floodgates** (`gate` in `engines.js`): a gate raises the bed of its ditch square, so the water simulation itself is what it holds back.
  Water standing on the square is pushed to its neighbours, never lost. The flood forecast takes a gate left to itself to be shut.
- **Laws** (`laws.js`): from a hamlet on, the council can pass or lift one law a day. Each of the fourteen has a gain and a cost, and every
  grown person votes by their own work, nature and worries. A law can be passed against the vote, at a cost in spirit.
- **Speed**: `linked` settles whether a place can be reached before any route is searched for. The shaders look at the shadow map five times
  and only go on to sixteen at an edge, the hearth's light costs nothing by day, and the ground and sky are drawn last. `adapt` in
  `render.js` thins grass and shadow updates before it lowers sharpness, and goes back up when there is room.
- **Neighbours** (`folk.js`, `crowds.js`): the three nearby villages stand on real ground, with houses, fields and people
  laid out from the world's seed. They live through their own weather, and what it does to them shows.
- **Dams** (`dams.js`): a wall across the valley raises the ground, and the flood solver fills the lake behind it. Gates,
  a keeper, a turbine for the shafts, water for dry fields. Water running over the top eats the wall until it bursts.
- **The sea** (`coast.js`, drawn in `shore.js`): some valleys lie on a coast. Tides and storm surges set the water level at the
  valley's lower edge and come up over the land. Harbours, fishing boats, lighthouses and sea walls.
- **Railways and the telegraph** (`rails.js`, drawn in `tracks.js`): lines cross real ground, so snow, floods and fallen trees
  block them. The wire brings word of storms that stand over the other end.
- **People on trains** (`trips.js`): on fair mornings a train brings visitors, who walk about, spend a little and leave by the next one. Children,
  the old and the hurt can be sent down the line before a storm and come home when it has passed.
- **The paper and the album** (`press.js`, `camera.js`): a printing house sets a page each morning from the village's own log and forecast. A
  photographer keeps small toned pictures of real storms, taken from the game's own view and saved with the world.
- **The river post** (`gauge.js`): reads the real water beside it, says how fast it is rising, rings the bell at a chosen height and marks each crest.
- **Bridge rooms** (`spans.js`): a room hung between the upper floors of two houses up to five paces apart. The ground below stays open, and it falls if either house does.
- **Moving house** (`moves.js`): families move to big villages from the neighbours, who lose them, and from far lands on the globe, each with a reason.
  When there are more people than homes the player decides. Unhappy people leave, and the homeless move between your own towns.
- **Inviting people** (`moves.js`): one of your own walks to a neighbour or a distant land and brings back whoever says yes. How many depends on life here and there.
- **Family life** (`kin.js`): weddings on fair evenings, midwives who go to births, a house where children are minded, snowmen that melt in the thaw,
  and families that squeeze up, so a full village still raises children.
- **Births** (`people.js`): births for every 100 people by year, how many couples could have a child, and what holds them back.
- **Goals** (`goalAt` in `village.js`): the first ten teach the game. They can be skipped from the first card or the goal box, and only the first town has them.
- **Stories** (`tales.js`): the worst storms get names, memorial stones and a day in the year; people earn nicknames.
- **The river beyond** (`reaches.js`): outside the valley the river runs through one line of boxes on each side, not a grid.
  Floods can be seen coming down from the hills, and whatever leaves the valley travels on to the villages below.
- **How things sit on the ground** (`ground.js`): soft shade under walls and trees and window light on the grass at night, painted into one small
  picture that is redone only when something is built, felled or grown.
- **The character of the air** (`airs.js`): damp and dry air and how warm it feels, rain that comes in waves, showers and sun behind a cold
  front, a ring around the sun before a warm one, mist and white frost at dawn. All worked out from the time alone, so forecasts agree with it.
- **Fronts** (`fronts.js`): every few days new air comes in. A cold front can drop the temperature by 10° in a few hours, and what it sets off
  depends on the air it meets: squalls, thunder or hail in heat, rain when mild, snow in frost, dust over parched ground, or only the chill.
- **Extremes** (`extremes.js`): once in several years a heatwave, a cold front or a great rain comes far beyond the common run. Each needs its
  season, never two close together, and from far off it looks like the ordinary kind.
- **House prices** (`rents.js`): with coinage you paint ground cheap, fair or dear. Grown people pay rent from their purses into the store,
  weigh it against what the place is worth (floods, slides, smoke, distance, roads) and move once a day if somewhere suits them better.
- **Taking cover** (`shelter.js`): when the bell rings each person picks the best roof they can reach (cellar, home, then any solid roof with room)
  and keeps to it. A way that proves shut is shunned for a while and another roof tried; with none in reach they climb to high ground.
- **More land** (`plots.js`): Ground, More land. The 128 by 128 valley can grow by up to 20 plots of 32 by 32 round it, unlocked one
  at a time (river plots go together). Only unlocked plots are simulated and drawn in full; the rest stays scenery. The ground is
  taken from the world map, so it is what could be seen there before
- **Earth pits** (`level.js`): a digger adds 5 to 8 a day to the same store of earth that ditches fill, and the land does not change. It stops at 60
  for each pit, plus whatever levelling still lacks. Hard frost and standing water stop them.
- **Electricity** (`grid.js`, lines in `fixtures.js`, shapes in `works.js`): power houses, river turbines and coal-fired stations feed lines that join
  themselves up wherever they reach, and batteries carry the surplus into the dark. The turbines follow the real river, and the stations need it for cooling. In a shortage
  the water pumps are served first and the lamps last. It runs the water tower, the radio and fans in a heat wave. Radio is as modern as the game gets.
- **Rows** (`rows.js`): houses and roofed workshops set wall to wall along a street join. `b.row` holds who stands at the left and
  right end; `models.js` builds out to the plot edge there and trims eaves, windows and log ends. A shared
  wall saves firewood and steadies both in wind, and fire can cross it.
- **Drying** (`Water.evaporate`, `Water.drain`): floods run back to the river, soak in, and dry with warmth and
  wind. Soil drains to 55%, so pools sink away, except on low ground by the river, in high water or frost.
- **Power shafts** (`power.js`, `shafts.js`): shafts laid from a windmill or water mill drive looms,
  saws, bellows, hammers and pumps. A line shares what the mill gives, loses 1% a pace, and stops with
  the wind or the river. Gales and floods bring parts of it down. Water wheels hang in the stream itself,
  joined to the mill by an axle (`Game.hang`).
  A bare waterwheel (`wheel`) has no mill and no crew: it drives workshops that touch it, or any on its shaft.
- **Replanting** (`forest.js`): woodcutters set a sapling of the same kind where each tree stood, clear of
  homes and laid roads, unless told not to. Plant in Ground marks every stump at once.
- **Ground marks** (`marks.js`): work laid out but not yet dug always shows on the ground in its own
  colour. While Ground is open, finished levees, ditches, paths and roads are outlined too, through trees
  and by night. Clear calls off work nobody has started and gives back its earth or stone.
- **Storm structure** (`storms.js`, `stormcloud.js`): strong storms are supercells with a turning
  updraft, anvil, mammatus, flanking line, wall cloud and a rain-free base. Rain falls ahead of the
  updraft, hail beside it, and twisters hang from the base, mirrored south of the equator. Squalls
  roll in behind a shelf cloud, wind first and rain after.
- **Woods that suffer and mend** (`forest.js`): storms snap branches, fire scorches, drought browns and
  standing water drowns; crowns regrow and broadleaves sprout from stump and root. Trees marked under
  Ground, Save are spared the axe, and free hands carry them water from river, well or cistern.
- **Great heat** (`heat.js`): outdoor work slows, the old and small suffer first, and everyone rests in
  the shade at midday. Trees and thick walls cool, flocks need water close by, and once in several
  years a heatwave sits over the land for days.
- **Living land** (`land.js`): harvests tire the soil, and river mud, manure or a rest under clover
  restore it. Folds hold sheep, goats or cattle that graze, eat hay in winter, breed in spring and
  drown in floods. Floodwater fouls the drinking water and brings fever, which cisterns, wells, a
  healer and boiled water hold down. Steep bare slopes slip after days of rain and bury what lies
  below; planted trees hold them.
- **Paths and roads**: open ground is slow and wet ground slower. Trodden paths are free but turn to
  mud, paving costs stone and holds in any weather. Feet passing
  the same way for days wear a trail of their own, and grass takes back what nobody walks. Walking, hauling to the nearest store and
  raiders all use them, and fast floodwater carries them off.
- **Raids and the guard** (`js/war.js`): raiders are people on the same ground as yours. They wade,
  bog down, drown and lose their nerve in hail, cannot cross a river in flood, and only torch what
  is dry. Guards drill, towers and great bows shoot as well as the air allows, walls must be
  broken, friendly villages send spears, and a band can be paid off or its camp marched on.
- **Smoke and mine water** (`js/smoke.js`) are kept to true scale: a village cannot change the
  weather or the climate, but its chimneys can foul its own valley in still, cold air, and its
  mines the fishing downstream. Wind, rain and a full river clear both.
- **Settlements** (`js/region.js`): settlers can found any number of new villages in five kinds of
  valley, each with its own terrain, river and climate. You play one at a time; stewards run the
  rest by a cheaper daily model with the same storms, and goods and people can be sent between them.
  The kind of valley is part of the seed, so terrain, flood maps and saves always agree.
- **The world** (`js/globe.js`, `js/wilds.js`, `js/outland.js`) has no edge. Any point of it is worked
  out from the world's number: seas, mountain ranges, ice and valleys, five degrees of latitude to a
  land, with climate and seasons to match (reversed in the south). Each land has a character of its
  own: ground, colours, plants, animals and a landmark. Ground is streamed around the camera a few
  milliseconds a frame. Lands nobody has seen lie under cloud, and the camera cannot enter them
  until scouts, sent from the map in Towns, come home. Villages are built inside their own
  128 x 128 valley; the country between can be looked at but not built on.
  A valley is a piece of its land, not a map laid over it: ground, rock, sand, colours, woods and
  undergrowth come from the same rules (`Shape` in `js/terrain.js`) inside and outside, and the
  land's character is part of the seed.
- **The sky** shows rainbows opposite a low sun after rain, and northern lights on clear dark nights.

Tests: `npx vitest run tests/highwater`.

## Scenarios

The Solar System today, Earth & Moon, TRAPPIST-1, a Proxima b eyeball world, twin suns,
Alpha Centauri, a hot Jupiter and lava world, Snowball Earth, Early Mars, Earth in a billion
years, a red-giant Sun, a rogue-star flyby, a starless rogue planet, a brown-dwarf habitable
zone, Reaching the stars, Rival empires, a spiral galaxy with a home world 8 kpc out, an empty
galactic core to build a galaxy in, and an empty system to build from scratch. Challenges: terraform Mars, cool Venus,
escape Snowball Earth, keep a modern civilization below +2 °C, wake a frozen eyeball world,
and outlast the brightening Sun.

## Controls

| Input | Action |
| --- | --- |
| Drag / wheel / pinch | Orbit and zoom (zoom all the way in to land) |
| Double-click a body | Focus it |
| Toolbox item, then click / drag | Place on a circular orbit / launch with your own velocity |
| `[` `]`, Shift + wheel (placing) | Lift the point above / below the plane |
| `{` `}` (placing) | Tilt the new orbit (or a galaxy's disc) |
| `P` (placing) | Place on the orbital plane ↔ on the plane facing the camera |
| `L` | Land / take off (dive into a gas giant) |
| `W A S D`, `Q` `E`, `Shift` | Fly over a surface (`Shift` = fast) |
| `Space` | Pause (climb, when flying) |
| `,` `.` | Slower / faster time |
| `V` | Realistic ↔ Enhanced brightness |
| `M` | Climate map (click it to place a weather station) |
| `O` `N` | Orbits, names (the *Dots* button hides the body markers) |
| `Del` | Delete the selected body |
| `H` | Help |

## Development

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run smoke` serves the app, drives a headless Chromium (software WebGL) through a set of
views — space, a landed sunrise, night skies, a gas-giant dive, a brown-dwarf system — and
writes screenshots to `smoke-out/`. It needs Playwright with Chromium installed.

Built with TypeScript, Three.js and Vite. Physics and climate code is plain TypeScript with no
rendering dependencies (see `src/physics`, `src/climate`, `src/stars`), covered by Vitest.

## Deploying

`.github/workflows/deploy.yml` tests, builds and publishes the site to GitHub Pages on every
push to `main`. Enable it once under **Settings → Pages → Build and deployment → Source:
GitHub Actions**.

See [`docs/PLAN.md`](docs/PLAN.md) for the design notes behind the models.
