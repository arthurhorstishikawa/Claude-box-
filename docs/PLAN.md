# Aeolus — Planetary Climate Sandbox: Design Plan

A browser-based space sandbox in the spirit of "universe simulators", but built around one
idea: **every world has weather and climate**. Move a planet, change its star, add CO₂,
smash a moon into it — and watch oceans freeze, deserts spread, hurricanes form, or the
oceans boil away.

## 1. Platform & stack

| Concern      | Choice                                                              |
| ------------ | ------------------------------------------------------------------- |
| Language     | TypeScript (strict)                                                 |
| Rendering    | Three.js (WebGL2), custom GLSL shaders, logarithmic depth, bloom    |
| Build/dev    | Vite                                                                |
| Tests        | Vitest (physics + climate calibration), Playwright smoke/screenshot |
| UI           | Vanilla TS + CSS (no framework), canvas charts/maps                 |
| Hosting      | GitHub Pages via Actions (`.github/workflows/deploy.yml`)           |

Everything is simulated in SI units with float64 on the CPU. Rendering uses a floating
origin (camera-relative positions) so a 1 km detail and a 40 AU orbit coexist without jitter.

## 2. Architecture

```
src/
  core/      constants, vectors, noise, RNG, formatting
  data/      Solar-System physical/orbital data
  physics/   bodies, N-body + Kepler integrators, orbits, collisions, mass-radius
  stars/     stellar evolution, blackbody colour/spectra, habitable zones
  climate/   terrestrial climate model, circulation, storms, gas-giant model, terrain, biomes
  sim/       simulation orchestration, scenarios, challenges, save/load
  render/    Three.js scene, camera, body views + shaders, orbits, labels, particles
  ui/        panels, inspector, map view, charts, toolbox, notifications
```

The simulation is fully headless (testable in Node). The renderer and UI only read state
and issue commands.

## 3. Physics

### Gravity
* **N-body** leapfrog (kick-drift-kick) with an adaptive global step chosen from the tightest
  pair (`η·sqrt(r³/GM)` and `r/v_rel`), sub-stepped inside a per-frame work budget.
* **Kepler mode** for extreme time warps (millions–billions of years per second): bodies ride
  analytic orbits in a hierarchy (moon → planet → star, circumbinary planets around the binary
  barycentre). Star mass loss widens orbits adiabatically (`a·M = const`). The game switches
  automatically and shows which mode is active.
* Collisions merge bodies (momentum conserved), convert impact energy into heat (magma
  oceans, impact winters, steam atmospheres), deliver water from icy impactors and spawn
  debris. Roche-limit crossings shred bodies into rings.
* **Impacts leave craters**: crater size from pi-scaling laws (impactor size, speed, density,
  target gravity), carved into the target's terrain at the true impact point (bowl, rim, central
  peak, ejecta blanket and bright rays), with a glowing melt sheet that cools, local heating,
  vaporised ocean water, and dust/soot "impact winters" for large events. Planet-scale impacts
  resurface the world into a magma ocean. Craters are saved with the system.
* Tidal heating (Io-style) feeds a planet's internal heat flux; tidal locking is supported.
* **Tidal evolution**: tides raised on the primary move its satellites (outward when they
  orbit slower than the primary spins, inward otherwise) and exchange angular momentum with
  the primary's spin: the Moon recedes at a few cm/yr and Earth's day lengthens. Stellar mass
  loss widens orbits adiabatically in both gravity modes.
* **Giant impacts make moons**: an oblique collision between a rocky planet and a body of at
  least 2% of its mass leaves part of the debris in orbit as a new moon and resets the planet's
  spin from the impact's angular momentum.
* **Galaxies.** A galactic core is a black hole carrying a smooth potential for its bulge, disc
  and dark halo: a cored logarithmic halo, v_c(r)² = v0² r²/(r² + rc²) inside the truncation
  radius rt (Keplerian outside). Presets: Milky Way–like spiral (4.3×10⁶ M☉ hole, 220 km/s,
  rc 1.5 kpc, rt 40 kpc → ~10¹² M☉), dwarf (10⁵ M☉, 45 km/s, 6 kpc) and M87-like giant
  elliptical (6.5×10⁹ M☉, 340 km/s, 80 kpc). N-body adds the halo pull of every core to every
  other body (cores pull each other with their enclosed halo mass, so galaxies attract,
  orbit and merge) and uses 1/ω of the halo as a dynamical time for the step size. Kepler mode
  treats an orbit around a core as Keplerian in the halo mass enclosed when the hierarchy is
  built (exact for circular orbits); the hierarchy sorts and computes Hill radii with total
  bound mass, so a dwarf galaxy keeps its own stars while orbiting a spiral. Stars come from a
  broken power-law IMF (Kroupa: 0.1–30 M☉) with ages inside their main-sequence lifetime; the
  fill tool places them in an exponential disc along logarithmic arms (or a puffy swarm on
  random planes for ellipticals and dwarfs), each on a circular orbit plus a few percent of
  random motion. Positions are doubles, so a planet 1 AU from a star 8 kpc out keeps ~30 km
  absolute precision, and its climate runs as anywhere else.
* **3D placement.** Clicks intersect the reference plane through the focus (a core's disc, else
  the ecliptic), optionally lifted by an elevation angle, or a camera-facing plane through the
  focus; circular orbits are built in the plane through the attractor that contains the point
  and is closest to the reference axis, then tilted about the radius vector. Drags set the
  velocity on the same plane. A ghost marker with a stem to the reference plane shows depth.
* Mass–radius relations per class (rocky, ice giant, gas giant, brown dwarf, star, white
  dwarf, neutron star, black hole). Gaining mass can turn a gas giant into a brown dwarf or
  ignite it as a star.

### Stars
* Main-sequence relations (L, R, Teff vs mass) with brightening over the main sequence
  (the faint young Sun is 30% dimmer).
* Post-main-sequence tracks: subgiant → red giant → helium burning → AGB → planetary nebula
  → white dwarf cooling; massive stars: supergiant → core-collapse supernova → neutron
  star/black hole. Mass loss, engulfment of inner planets and supernova blast/fluence
  (atmosphere stripping, vaporisation) are simulated.
* Blackbody colours from CIE colour-matching functions; spectral fractions drive physics
  (Rayleigh scattering strength and ice albedo depend on the star's colour — ice is darker
  under red dwarfs). XUV luminosity (saturated when young) drives atmospheric escape.
* Habitable-zone limits (Kopparapu et al. 2013) are drawn around every star.

## 4. Climate & weather (the core)

Every rocky world (planets, moons, dwarf planets) runs a **gridded latitude–longitude climate
model**; the focused world runs at high resolution, others at lower resolution with a
round-robin CPU budget so dozens of worlds stay live.

Per cell: surface temperature, atmosphere/deep temperature (two heat reservoirs), water vapour,
clouds, precipitation, snow/land ice, sea ice, soil moisture, vegetation, CO₂/N₂ frost, winds,
pressure anomaly.

* **Radiation**: insolation from every star with correct geometry (spin axis, obliquity,
  seasons, day/night, eclipses), adapting to the time step (instantaneous → daily mean →
  annual mean). Albedo from oceans, land, vegetation, snow, sea ice, clouds, Rayleigh
  scattering, hazes and sulfuric cloud decks. Gray-atmosphere greenhouse
  (`Ts⁴ ≈ Te⁴(1 + ¾τ)`) with τ from CO₂, H₂O, CH₄, NH₃, SO₂, H₂ collision-induced absorption,
  engineered gases and clouds, calibrated on Earth, Venus, Mars and Titan.
* **Water vapour feedback & runaway greenhouse**: moist atmospheres cannot radiate more than
  ~282 W/m², so a planet pushed too close to its star boils its oceans into a steam
  atmosphere and then loses water to space.
* **Heat transport**: implicit (ADI) diffusion — stable at any time step — with a diffusivity
  that scales with atmospheric mass, gravity, molecular weight and rotation rate (slow
  rotators like Venus are nearly isothermal; tidally locked thin atmospheres collapse).
  Ocean heat transport in a slab ocean.
* **Circulation**: Hadley-cell width from Held–Hou theory (1 cell on Venus/Titan, 3 on
  Earth, more on fast rotators), ITCZ following the thermal equator, trade winds, westerlies,
  thermal lows/highs (monsoons), frictional-geostrophic winds, superrotation, day→night flow on
  tidally locked worlds.
* **Hydrology**: evaporation (bulk formula), Clausius–Clapeyron saturation, condensation with
  orographic rain shadows, rain vs snow, snowmelt, glaciers that flow, sea ice thermodynamics,
  soil moisture, runoff, and **sea level from water conservation** (ice ages expose land
  bridges). **Ice sheets** flow by the shallow-ice approximation (Glen's law, n = 3, rate
  factor falling ~e-fold per 8 K of cold) between neighbouring cells, flux-limited so any step
  is stable; ice reaching the coast calves (~10 kyr e-folding for a margin) and, in freezing
  water, feeds floating ice shelves. Land-ice volume and its sea-level equivalent are reported.
  Titan runs a methane cycle with the same machinery. Mars-style CO₂ frost caps and
  seasonal pressure cycles, Pluto/Triton N₂ frost, atmospheric collapse.
* **Consistency across time speeds**: the three model tiers share one calibration, and the
  step-size dependent pieces are corrected for (the sun moves across the sky within long steps,
  evaporation uses day-averaged sunlight, vapour is transported before it condenses, the band
  model has its own cloud diagnosis and equilibrium sea ice). The tier follows the *typical*
  step length with hysteresis, long seasonal steps are split so the seasons stay resolved, and
  when the band model takes over from the full model it starts from the annual-mean pattern
  and carries a per-band flux adjustment, so warping time continues the same climate instead
  of drifting to the band model's own. `tests/validation.test.ts` holds
  the Solar System to reference values (Earth's temperature, albedo, greenhouse effect, cloud
  cover, rainfall and ice; Venus, Mars, Titan, the Moon, Mercury, the Galilean moons, the
  giants; Io's tidal heat; precession; lunar recession) and checks that half-day and week-long
  steps agree, that the hand-over to the band model keeps the temperature, and that uneven
  step lengths do not ratchet the planet into an ice age.
* **Weather systems**: tropical cyclones (genesis over warm oceans, potential intensity,
  steering, landfall decay, hypercanes on hot worlds), extratropical cyclones in baroclinic
  zones, Martian dust storms, long-lived gas-giant vortices.
* **Long-term**: carbonate–silicate weathering thermostat (snowball Earth escape over Myr),
  volcanic outgassing, energy-limited atmospheric escape, magma oceans after giant impacts,
  dynamic vegetation, biome classification.
* **Evolution** (`climate/evolution.ts`): a ladder of major transitions — first cells,
  oxygenic photosynthesis, Great Oxidation (O₂ > 1 kPa), eukaryotes (O₂ > 0.2 kPa),
  multicellularity (> 2 kPa), animals (> 5 kPa), land plants (ozone, > 10 kPa, land at
  265–320 K), land animals — each taking a random time (≥ 0.2 of its mean, then exponential;
  means 0.06–0.5 Gyr) while its conditions hold. Beneath it a tree of lineages, each with a
  habitat (ocean, vents, land, ice) and a thermal niche (optimum, tolerance): abundance is the
  overlap of the niche with the area-weighted temperature histogram of its habitat; lineages
  split (~40 Myr, slower near a carrying capacity that grows with complexity), drift toward
  their habitat's climate, and go extinct at a background rate, when their niche is gone, or
  under stress from rapid change (fast vs slow running means of the global temperature) and
  global glaciation (microbes and vent dwellers are hardier). Impacts above ~10²¹ J cause
  extinction pulses (Chicxulub-sized ≈ 65% of complex lineages). Biodiversity (relative to
  modern Earth) relaxes toward a capacity set by the ladder and the habitable area. Microbe
  fields: plankton productivity (temperature × light × nutrients from coasts and mid-latitude
  mixing × open water), mats/crusts on wet unvegetated land, snow algae where snow melts in
  summer (lowering its albedo by up to 10%). Productivity also scales photosynthetic oxygen.
* **Gas giants**: zonal jets from the Rhines scale, banded clouds coloured by Sudarsky class
  (ammonia → water → clear → alkali → silicate), internal heat, radiative-timescale-controlled
  day/night contrast with hot-spot offsets on hot Jupiters, persistent vortices.
* **Habitability**: per-cell liquid-water habitability, "shirt-sleeve" human habitability
  (O₂, CO₂, T, P), Earth Similarity Index.

### Procedural worlds
All terrain is procedural and seeded — no real-world maps. Earth-like worlds use a
plate-tectonics recipe (continental/oceanic plates, collision mountain belts, coastal ranges and
trenches, island arcs, mid-ocean ridges, rifts, continental shelves). Other recipes: Mars-like
(hemispheric dichotomy, shield-volcano province, impact basins, canyon systems), cratered
(Moon/Mercury with maria), icy (cracked Europa-like, cratered Ganymede/Callisto-like), Venus-like
volcanic plains with highland blocks, Io-like volcanic, Titan-like dunes and polar basins,
Pluto-like ice plains. Sea level (and therefore coastlines) follows from the water inventory
and the generated hypsometry. Any world's terrain can be re-rolled from the inspector.

## 5. Rendering

* **HDR with eye adaptation.** *Realistic* mode uses physical brightness (lighting ∝ real flux,
  star surfaces at true radiance) and auto-exposure measured from the frame: approach a star and
  everything else vanishes in the glare; on a planet's night side the eye adapts and distant
  stars and the Milky Way appear. *Enhanced* mode compresses the range so everything stays visible.
* **Night vision.** Dark adaptation has two stages (cones within seconds, then the slower rods).
  A final pass blends each pixel from full colour to blue-grey rod vision by its absolute
  luminance (cones fade below ~1 cd/m², rods alone below ~0.005 cd/m²; scotopic luminance after
  Larson et al. 1997), so a moonlit landscape looks silvery-blue rather than like a dim day.
* **Night light.** Starlight and airglow (~2·10⁻⁸ of sunlight), and moonlight: the brightest moon
  or planet seen from the world you are on is added as a second light, with its phase (Lambert
  sphere) and albedo: a full Moon gives ~2·10⁻⁶ of sunlight (~0.25 lux).
* **Twilight.** After sunset the air in the planet's shadow is lit by light scattered twice in
  the still-sunlit upper air. Sky, ground skylight and clouds follow measured twilight: the sky
  dims ~300× from −6° to −12° solar elevation (≈1° per e-fold; zenith ~3 cd/m² at −6°, ~0.01 at
  −12°, night by −18°), brighter toward the sunset, with the Earth's shadow rising opposite.
* **Backgrounds:** procedural starfield + Milky Way, stars only, or pure black.
* **Physically based atmospheric scattering** (Rayleigh + Mie single scattering, ray-marched)
  from space and from inside: blue skies, red sunsets, butterscotch Martian skies with blue
  sunsets, orange Titan haze, aerial perspective on terrain. Optically thick air adds a
  multiple-scattering glow (an isotropic source from the diffuse light field, two-stream
  attenuated), which turns thick atmospheres milky and veils the ground; the haze is drawn up
  to where it is too thin to see edge-on, so thick atmospheres have soft, extended limbs.
  Earth-like air (vertical optical depth ≲ 0.4) is unchanged. Trees, clouds and ground share
  the same lighting (no sun below the horizon, reddened sunlight, skylight, aerial perspective).
* **Water and coasts:** oceans mirror the sky with Fresnel reflection (2% looking down, nearly
  all at grazing angles; blue sky, grey overcast, dark at night), carry three octaves of
  animated waves (swell, wind waves, chop) that fade before they alias, show sandy bottoms in
  the shallows and surf on the last metres before the shore. Beaches line gentle coasts; steep
  slopes and cliffs are bare rock. Volumetric clouds take more ray-march steps on long grazing
  paths; where a step is longer than a cloud they use the layer's mean density (a pre-filtered
  field) and drop the fine erosion detail, so distant cloud decks have smooth transparency —
  noisy transparency in front of city lights at night used to turn into speckle and, with
  bloom, glowing squares.
* **Exposure metering** averages 6×6 taps per cell, so small bright things (city lights) count
  by the area they cover. City-light clusters have pixel-wide edges and fade to their mean
  coverage where the pattern is finer than a pixel; their shoreline is soft.
* **Stars as point-spread functions.** Each background star and each distant star body is drawn
  with an energy-conserving PSF: a Gaussian core about a pixel wide (95% of the light) and a
  Moffat halo (β = 2.5) for light scattered in the eye, so a star's apparent size grows with its
  brightness while its total light stays physical. The catalogue follows real star counts
  (N(<m) ∝ 10^(0.47 m)); in Realistic mode faint stars are desaturated (colour vision needs more
  light). From inside an atmosphere, stars, the Milky Way and suns are attenuated per RGB channel
  by the vertical optical depth above the camera (Rayleigh + haze) times the Kasten–Young air
  mass, so suns set red and dim; point-like stars scintillate with an amplitude growing as
  X^1.5, chromatically near the horizon. The faintest visible star is the lesser of the eye's
  adaptation limit (mag 6.5 dark-adapted, 2.5 mag lost per 10× less sensitivity) and the sky
  background limit (Schaefer 1993, I = c1(1+√(c2·B))²), with the zenith sky luminance B taken
  from Earth's daylight/twilight curve against each sun's elevation, scaled by its flux at the
  camera and by the air's optical depth. Bright-star glare adds the ciliary corona (fine radial
  streaks) and a faint lenticular halo in Realistic mode, four soft diffraction spikes in
  Enhanced. (The atmosphere itself is drawn additively, so before this nothing dimmed a sun
  seen through the air.)
* **Ice sheets and microbes on the surface.** A third climate texture carries ice-sheet
  thickness, plankton productivity, snow algae and soil crusts. Ice sheets thicker than ~15 m
  raise the rendered terrain (height field, elevation texture and the camera's ground) with the
  fractal detail damped beneath them; the surface shows wind-packed snow, crevasse fields and
  blue ice toward thin, warm margins. Plankton blooms are domain-warped swirls; mats darken wet
  ground before plants; snow algae tint melting snow pink.
* **Performance.** Quality setting (Low/Medium/High) caps the pixel ratio and sets cloud
  ray-march steps; Low/Medium scale resolution adaptively from the frame time (and undo a drop
  that did not help, when the time goes to physics rather than pixels). Exposure metering reads
  back asynchronously (PBO + fence) instead of stalling the pipeline; the night-vision pass is
  skipped in daylight; cloud density samples for rocky worlds no longer fetch the giant-planet
  noise; far cloud steps use a shorter light march; the canvas has no MSAA (the composer's
  HDR targets never used it).
* **Dots** toggle hides the markers that show where bodies too small to see are (and the
  empire flags on labels).
* **Land on rocky worlds:** quadtree LOD terrain (cube-sphere patches displaced on the GPU from the
  procedural elevation + detail noise), ocean surface, flight/walk camera near the ground.
* **Fly into clouds:** volumetric cloud layers ray-marched from the live climate cloud field on
  rocky planets; on gas giants you can descend through the ammonia, NH₄SH and water cloud decks
  into the deep murk (with pressure/temperature readouts). Distant views use cheaper cloud shells.

* Terrestrial planets: GPU-composed surface from elevation + live climate fields (oceans, sea
  ice, snow, vegetation, deserts, lava), bump-mapped terrain, specular oceans, cloud layer
  driven by the model (moving with the winds, storms rendered as spirals), physically-inspired
  atmospheric scattering coloured by composition and star colour, eclipse shadows.
* Gas giants: procedural turbulent bands, vortices, ring systems with shadows, thermal glow.
* Stars: granulation, limb darkening, sunspots, corona and bloom; white dwarfs, neutron stars
  with pulsar beams, black holes with gravitational lensing.
* Starfield + Milky Way, orbit paths and trails, habitable-zone rings, labels, debris and
  supernova effects, animated wind particles on the globe.
* Data layers on the globe and a 2D map: temperature, precipitation, clouds, wind, pressure
  (isobars), ice, biomes, habitability, insolation, elevation.

* **Galaxy light.** The unresolved stars of a galactic core are drawn on a back-faced sphere
  (0.55 rt) so the volume is covered from outside and from within. Each pixel ray-marches the
  slab |z| < 5h of an exponential disc (Rd ≈ rt/9, h ≈ 0.006 rt for spirals) with logarithmic
  arms (cos^3 of the arm phase, pitch from the preset), star-forming knots from noise strung
  along the arms, and a thinner dust layer concentrated on the arms' inner edges that absorbs
  light behind it (edge-on, a dark mid-plane lane). The bulge or elliptical body is an analytic
  oblate Sérsic (n = 2) profile at the ray's closest approach, dimmed by half the dust optical
  depth. The arm pattern turns at about a quarter of the stars' angular speed (a density wave),
  so stars drift through the arms. Inside a galaxy, its own band replaces the background
  Milky Way.

## 6. Gameplay

* **Sandbox tools**: add stars/planets/moons/asteroids/comets/black holes by clicking in the
  scene (auto circular orbit), edit mass, orbit, spin, tilt, atmosphere gases, water, internal
  heat, sunshades/mirrors; seed life; bombard with comets; delete/duplicate.
* **Time**: pause to 1 Gyr per second, automatic integrator switching.
* **Scenarios**: Solar System (today), Earth & Moon, TRAPPIST-1, Proxima b eyeball world,
  twin suns, Alpha Centauri, hot Jupiter & lava world, Snowball Earth, early Mars, Earth in a
  billion years, red-giant Sun, rogue star flyby, starless rogue planet, brown-dwarf habitable
  zone, reaching the stars, rival empires, empty system.
* **Custom systems** (✨ Create): choose a star (G, K, M, ultracool, brown dwarf, F, A, white
  dwarf, close binary) and generate a planetary system: period ratios of ~1.4–2.4, rocky
  worlds inside the snow line, giants beyond it (rarer around small stars), ice giants and icy
  dwarfs farther out, moons inside 0.35 Hill radii, an optional belt. Neighbours are spaced at
  least 8–10 mutual Hill radii apart for long-term stability. A guaranteed habitable world is
  placed at the Earth-equivalent flux for the star's spectrum, and its CO₂ is tuned by
  geometric bisection against the climate model (a stand-in for the carbonate–silicate
  thermostat). **🎲 Random rocky / giant** adds one random planet to the current system on an
  orbit ≥ 8–10 mutual Hill radii from its neighbours; **Design a planet** sets mass, orbit,
  spin, tilt, air, water, terrain, life and civilization by hand.
* **Brown dwarfs** have habitable zones too: they glow from contraction heat and fade as
  L ∝ age^−1.3, so their zones (and worlds' climates) slide inward over time. White dwarfs
  likewise. HZ rings, inspector values and a "zone in 1 Gyr" readout show it.
* **City lights** are the lit urban fraction of land (urban dwellers × ~380 m² of lit ground
  each), rendered as clusters at metro, town and street scales whose mean matches that
  fraction — not a continent-wide glow.
* **Challenges**: terraform Mars, cool Venus, escape Snowball Earth, save Earth from the
  brightening Sun, make an eyeball world habitable. Objectives must be sustained for a
  period of simulated time.
* **Empires and war.** Every civilization belongs to an empire (name, flag colour, capital,
  temperament). Colonies keep their founders' flag; colonies in other star systems may declare
  independence. Empires *present* in the same star system (worlds, or settlers terraforming in
  orbit) make contact; tension then drifts with their temperaments, rises by a step whenever
  one settles or terraforms in the other's system, and decays through diplomacy. Above a
  threshold the more warlike side declares war. In war, armed worlds bombard enemy worlds of
  the same system (casualties ∝ relative strength, dust that cools the climate, rare all-out
  strikes = nuclear winter), raid enemy terraforming stations, and invade worlds they
  overwhelm 4:1; interstellar empires send war fleets at 3% c, which conquer a world if 1.5×
  stronger or are destroyed inflicting losses. Strength = population × technology. Losses
  breed war-weariness; peace follows when both are weary, one is beaten, or after 400 years of
  stalemate. Empires with no worlds left fall. An invasion must overcome the whole system's
  defence (the world plus half the armed strength of its owner's other worlds there); the
  conquerors leave a garrison that fades over ~two centuries, and a newly occupied world cannot
  change hands again for 80 years — so conquests stick instead of flipping back and forth. Terraformed colonies keep steering their own
  climate (mirrors, sunshades, CO₂ drawdown), and hopeless projects are abandoned after 3000
  years. The Life tab shows the empire, its relations and diplomacy buttons; labels carry
  flags (⚔ at war); fleets are drawn in red. Scenario *Rival empires*.
* **Analysis**: weather stations (click the map), time-series charts, climate diagrams.
* **Save/load** to browser storage and JSON files.

## 7. Milestones

1. Scaffold, plan, constants, maths, noise.
2. Physics core (N-body, Kepler mode, collisions, classification) + tests.
3. Stars (evolution, colour, HZ) + tests.
4. Climate model (terrestrial + gas giant + storms + hydrology) + calibration tests.
5. Simulation orchestration + scenarios + challenges.
6. Renderer, shaders, effects.
7. UI (toolbox, inspector, time bar, map, charts, notifications, help, settings).
8. Headless browser smoke tests & screenshot review; performance tuning.
9. README, Pages deployment.
10. Custom system generator, planet designer, brown-dwarf habitable zones.

## 8. Future ideas

Web Worker climate, ocean currents (gyres), Milankovitch secular perturbations, plate
tectonics, multiplayer sharing of systems, VR.
