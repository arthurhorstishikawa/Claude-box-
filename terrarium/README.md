# Terrarium

A living world behind glass for Android, iOS and the browser. You build a terrarium from soil, stone, water and plants, put animals in it, and watch what happens. Nothing in it is scripted: every animal decides for itself, and every milligram of carbon, nitrogen and water is accounted for.

## Playing

- Drag to turn, pinch or scroll to zoom, two fingers (or right button) to pan. Tap anything to read about it. Hold a finger on the glass to tap it.
- **Add** places animals, plants, ground, water, wood and stone. **Climate** sets the room, light and lid. **Journal** charts populations and air.
- Space pauses. One terrarium day lasts four minutes at 1×; 5×, 20× and 60× speed it up.
- Six containers, five of them also ready planted. The aviary is a metre wide and holds birds; the others hold only small animals.

## What is simulated

| Part | Where | What it does |
| --- | --- | --- |
| Climate | `src/sim/env.ts` | Light through the day, heat, humidity, condensation, soil water, oxygen and carbon dioxide, microbes, mineral nitrogen |
| Plants | `src/sim/plants.ts` | Photosynthesis per leaf with shading, wilting, nitrogen shortage, spreading, leaf fall |
| Animals | `src/sim/agents.ts`, `species.ts` | Hunger, water, energy, heat, health and age; searching, hiding, hunting, fleeing, mating, laying |
| Birds | `src/sim/birds.ts` | Flight between perches, seed and insects, bathing, song, pairs, nests, brooding, feeding chicks |
| Books | `src/sim/world.ts` | `ledger()` sums all matter inside plus everything that crossed the glass; the tests hold it constant |

The simulation has no graphics code in it and can run alone in Node, which is how the tests work. The renderer in `src/render` only reads from it.

## Working on it

```
npm install
npm run dev        # play in the browser
npm test           # simulation tests, about a minute
npm run build      # dist/, which the phone apps wrap
npm run sync       # copy dist/ into android/ and ios/ (Capacitor needs Node 24)
```

Then open `android/` in Android Studio, or `ios/App` in Xcode, and run it on a device. Pushing a change here also builds an installable Android test APK, found under Actions → Terrarium → Artifacts.

To add a species, describe it in `species.ts`, give it a diet in `agents.ts` and a body in `render/anatomy.ts` (or `birdBody.ts`). To add a container, add its shape to `container.ts`.

`tools/` holds the scripts that photograph the game: `shots.mjs` for scenes, `ui.mjs` with a `tour*.mjs` for the interface, `cards.sh`, `lod.sh` and `icons.sh` for the pictures shipped in the app.

## Credits

Room lighting from [Poly Haven](https://polyhaven.com) (CC0). Typefaces Spectral and Hanken Grotesk (SIL Open Font License). Built on three.js and Capacitor (MIT). The companies in the opening sequence, Thimblewren, Loamlight and Skitterwork, are invented.
