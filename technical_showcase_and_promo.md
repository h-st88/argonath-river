# The Argonath — Technical Showcase & Promo Video Storyboard

> [!IMPORTANT]
> **Live Production Demo:** https://argonath-river-phi.vercel.app *(programmatic FPS, frame time, draw call, and triangle telemetry available via `window.__ARGONATH__.getPerf()`)*  
> **Source Repository:** https://github.com/h-st88/argonath-river

This brief summarizes the end-to-end engineering capabilities demonstrated by building, profiling, visually QA-ing, and shipping a real-time 60 FPS 3D WebGL experience from scratch through an autonomous multimodal agent workflow.

---

## End-to-End Multimodal Agent Architecture

```mermaid
flowchart LR
    A["Reference Stills & Creative Brief"] --> B["Blender 5.3.1 Python Sculpting (bmesh + Metal Cycles AO)"]
    A --> C["Nano Banana Macro Texture & Atlas Generation"]
    C --> D["Sharp PBR Pipeline (Sobel Normals, Roughness, Alpha)"]
    D --> B
    B --> E["Draco + WebP GLB Compression (Self-Hosted WASM)"]
    E --> F["Three.js Custom GLSL Engine + Web Audio Synth"]
    F --> G["Autonomous Headless Browser Visual QA Loop"]
    G -->|"Detects 3D geometry & shader defects"| B
    G -->|"Detects GPU & render bottlenecks"| F
    G -->|"Verified 60 FPS, 0 console errors"| H["GitHub + Vercel MCP Cloud Production Deploy"]
```

---

## 8 Technical Highlights for Your Engineering Team

### 1. Code-Driven 3D Sculpting, Rigging & Metal GPU Cycles Baking (`blender/*.py`)
Rather than assembling primitives in Three.js or pulling stock 3D assets, the model authored procedural **Blender 5.3.1 `bmesh` Python scripts** that sculpt, UV-unwrap, rig, bake Cycles Ambient Occlusion on Apple Silicon Metal GPU into vertex colors, and export Draco+WebP glTF hierarchies:
- **Colossal 360m Argonath Statues** ([build_movie_argonath.py](blender/build_movie_argonath.py), [upgrade_highpoly_models.py](blender/upgrade_highpoly_models.py)): Full 360° high-poly sculpted Anárion (`285K tris`) and Isildur (`261K tris`) with contoured Gondorian breastplate/collar stonework, keystone waist girdle, articulated 5-fingered armored gauntlet & fullered Narsil greatsword, fluted forearm vambraces, 360° winged helm crests & neck-guards, deepened frontal facial/hand relief, continuous world-space Voronoi granite fracture planes, and fresh unified Cycles Metal GPU raytraced AO.
- **High-Poly Cliffs, Fauna & Flora**: Angular Voronoi-fractured Fiordland buttresses (`22.5K tris`) & Tol Brandir spire (`27.6K tris`), 300×360 concentrated gorge terrain with cumulative surface arc-length UVs (zero cliff texture stretching), watertight subdivided Landroval (`89K tris`), Elven Swan-skiff (`211K tris`, 0 flat faces), Watch-Shrine Pavilion (`141K tris`), and triple-layered alpine conifers (`~7K tris` each).
- **Articulated Landroval Great Eagle & Lothlórien Swan-Boat** ([build_hero_upgrades.py](blender/build_hero_upgrades.py)): 10 slotted primary wingtip feathers, 13-feather wedge tail, hinged `EagleJaw` mandible bone, clinker-planked swan hull with 11 interior ribs, swinging `ProwLantern` pivot, and horizontal leaf-blade oars.
- **Skinned First-Person Hooded Elven Boatman** ([build_fp_boatman.py](blender/build_fp_boatman.py)): Continuous Armature-skinned draped Lothlórien wool sleeves, pointed Elven cloak hood with dark-haired head crown, emerald & hammered silver Leaf of Lórien cloak brooch, 3-strap embossed chestnut leather vambraces, 5-fingered articulated espresso leather gloves, split-front ranger tunic, breeches, and cuffed riding boots.

### 2. Generative Macro Texture & Automated PBR Pipeline (`scripts/prep-detail-maps.mjs`)
- Synthesized studio-lit macro botanical, Golden Eagle dorsal plumage (`landroval_plumage`), 4-quadrant aquatic flora (`aquatic_flora_rgba`), and Lothlórien twill wool / herringbone tunic / weathered full-grain leather PBR textures with Nano Banana.
- Automatically generated mathematically seamless periodic tiles, matched **Sobel tangent-space normal maps**, micro-roughness maps, and clean edge-feathered alpha channels in Node.js with `sharp`.

### 3. Zero-Pixelation Analytic GLSL Shaders & Terrain-Conforming Waterfalls
- **Analytic River Water** ([water.js](src/water.js)): 6-octave rotated trochoidal wave derivatives computed analytically per pixel in 32-bit float with Nyquist distance anti-aliasing (eliminating normal-map texel grid artifacts centimeters from the lens), combined with planar `HalfFloatType` mirror reflections, Fresnel refraction, dynamic boat wakes, and waterfall plunge rings.
- **Branch-Cut-Free 360° Sky, Volumetric God-Rays & Infinite-Resolution Starfield** ([skyAndLighting.js](src/skyAndLighting.js)): Eliminated the 180° `atan()` polar seam with smooth hemisphere projection, replaced raster night textures with a 3-layer 3D hash-grid analytic Milky Way, twinkling Airy-disc stars, and aurora shader, and added multi-frequency central-chasm volumetric god-rays (including delicate Starlight moonbeams) with near-camera fade and automatic planar-reflection culling.
- **Tactile Oar-Splash & Swan-Prow Spray Particles** ([boat.js](src/boat.js)): Zero-GC preallocated 240-particle GPU spray pool bursting ballistic droplets and mist right at the wooden oar blades on every `oarDipTriggered` and peeling shimmering bow-wave spray off the swan prow at speed.
- **Terrain-Conforming Physics Waterfalls** ([waterfalls.js](src/waterfalls.js)): Samples live `getTerrainHeight(wx, wz)` along each parabolic streamline to clear real rock ledges, computes physical rock-ledge rebound aeration (`aBounce`), and renders 4 braided Rayleigh-Taylor horsetail liquid curtains with curl-noise mist planes and radiating plunge aprons.

### 4. Real-Time Skeletal IK, Hydrodynamics & 3D Collision
- **2-Bone Skeletal IK & Over-the-Hood Bow Camera** ([boat.js](src/boat.js), [main.js](src/main.js)): Real-time minimal-arc skeletal IK binds the sculpted `SkinnedMesh` sleeves, vambraces, and 5-fingered leather gloves directly to the moving ribbed-leather oar grips with ergonomic forward torso lean. Looking down smoothly arcs the rigidly boat-locked camera over the pointed Lothlórien cloak hood with zero velocity lag even at full `Shift` sprint.
- **Anisotropic 2D Hydrodynamic Boat Physics** ([boat.js](src/boat.js)): World-space velocity with low longitudinal drag (momentum glide), high lateral keel resistance (drifting turns), underwater blade-bite impulses, 4-point spring-damped Archimedes buoyancy, and pendulum lantern sway.
- **Biomechanical Flight, 3D Contrail Ribbons & Walkable Shrine** ([eagle.js](src/eagle.js), [main.js](src/main.js)): Flap-then-soar eagle cadence with carpal wing fold, stoop-dive tuck, camera-facing tapered 3D wingtip condensation ribbons anchored to the slotted primary feather tips, 3D canyon/statue/cave collision, plus first-person walking with circular balustrade clamping and 5-column cylindrical collision inside the 112m Overlook Watch-Shrine.
- **One-Click 44-Second Cinematic Tour & Landmark Discovery** ([main.js](src/main.js), [caves.js](src/caves.js)): Press `T`, click **Cinematic tour**, or append `?tour=1` to launch an automated 4-act showcase (Dawn approach & skinned ranger look-down → Landroval surging between the Kings → rowing into *The Vault of Elendil* → Starlight Watch-Shrine Overlook), paired with diegetic portal shimmer motes outside all three cave mouths and cinematic landmark discovery banners.

### 5. Zero-Asset Procedural Web Audio Synthesizer (`src/audio.js`)
- **0 KB of audio files downloaded.** Synthesizes a slow D Aeolian *"Misty Mountains"* bass-baritone formant choir (3-band morphing vocal formants + chest fundamental rumble + French horns), spatial stereo waterfall roar, cave acoustic impulse-response reverb, **Horn of Gondor** (`F` in boat/overlook) with 4-tap canyon slapback echoes, and **Landroval's eagle cry** (`F` while flying) using syrinx FM rasp and dual nasal formants.

### 6. Profiling-Driven 60 FPS GPU & Asset Optimization
| Metric | Before Optimization | After Optimization | Technique |
| --- | --- | --- | --- |
| Live Frame Rate (`1440×900` & `390×844`) | Choppy on Retina | **60 FPS (`16.7 ms` @ DPR 1.50)** | Adaptive DPR governor, half-res bloom, reflection-culled god-rays/spray, true manual GPU call/tri telemetry |
| Active Forward `PointLight`s | 20 lights/pixel | **5 lights/pixel (-75% PBR loops)** | 2 pooled dynamic cave lights tracking active cavern zone |
| Steady-State Shadow Cost | `2048²` every frame | **0.0 ms steady-state** | On-demand shadow caching (`autoUpdate = false`, dirty only on sun transitions) |
| Planar Water Reflection | `1536px` full scene | **`768×512` culled pass (-75%)** | Micro-foliage, particle, god-ray & outdoor cave culling + fast sky reflect |
| Aquatic Flora Animation | ~950 CPU matrices/frame | **0.0 ms CPU (`onBeforeCompile`)** | Moved instanced lily-pad/leaf wave bobbing entirely to GPU vertex shader |
| Static Rock Draw Calls | ~65 separate clones | **2 `InstancedMesh` calls** | Batched 26 cliff buttresses, 14 river boulders & 25 cave rock caps |
| JS & Production Bundle (`dist/`) | `818 kB` single JS chunk / `57 MB` | **`206 kB` app + split `three` vendor chunks / ~33 MB** | Vite `manualChunks`, non-blocking Eagle preload, Draco/WebP GLBs & self-hosted WASM |

### 7. Closed-Loop Multimodal Visual QA
Instead of shipping blind, the model repeatedly inspected rendered screenshots across desktop (`1440×900`), mobile (`390×844`), look-down POV, waterfall close-ups, and both hidden Easter-egg caves (*The Vault of Elendil* & *Grotto of the Stars*). Visual self-inspection directly caught and resolved real geometric & rigging defects:
- Open-bottomed cliff buttress slabs overhead at cave portals → replaced with solid closed multi-octave displaced granite arch boulders ([caves.js](src/caves.js)).
- Detached crystal geodes inside cave walls → anchored on underwater basalt outcrop pedestals and deep wall spurs.
- Un-applied Blender oar shaft rotation pointing oars vertically in Chase view → baked transforms around exact `(0,0,0)` oarlock pivots.
- Dry terrain V-notch slicing through waterfall sheets → added live `getTerrainHeight` streamline clearance.
- Unweighted fingertip cap vertices and camera velocity-lag behind the seated rower → fixed vertex-group weighting on cap centers and locked the Bow eye arc directly to `playerSkiff.group.matrixWorld`.

### 8. Autonomous Cloud Deployment via MCP
Connected the GitHub repo `h-st88/argonath-river` through the official **Vercel MCP server**, configured immutable CDN caching headers (`max-age=31536000, immutable`) + `application/wasm` MIME type in [vercel.json](vercel.json), enabled preview-only protection so production is globally public, and verified `HTTP/2 200` and `0` runtime errors.

---

## 90-Second Live Demo Script for Your Team

1. **0:00 — Opening Frame (`https://argonath-river-phi.vercel.app`)**: Clean cinema opening vista with zero HUD clutter, mirror planar reflections, sculpted high-poly 360m Argonath Kings, and sharp arc-length-mapped canyon cliffs. Click **Set sail** (or **Cinematic tour**) to trigger the procedural Web Audio *Misty Mountains* choir (`0 KB` of MP3s); click **Controls** (`?`) inside the experience for shortcuts.
2. **0:15 — First-Person Skinned Boatman & Hydrodynamics**: Drag straight down inside the boat to show the pointed Lothlórien cloak hood, dark-haired crown, 3-strap leather vambraces, and 2-bone skeletal IK 5-fingered gloves gripping the oars as you row with `W` + `Shift`. Press **`F`** to blow the **Horn of Gondor** (listen to the canyon slapback echoes and watch canyon birds flare).
3. **0:35 — Aerial Transformation (`E`)**: Press **`E`** to launch **Landroval, Prince of Eagles**, hold `Shift` to surge right between the Kings' raised palms, and press **`F`** to hear the FM-synthesized eagle cry with animated `EagleJaw`.
4. **0:55 — Easter-Egg Cave & Geology**: Swoop down (or row) into the glowing West cliff portal (**The Vault of Elendil**) to show stratified karst vaults, dripstone stalactites, grounded glowing crystal geodes, and live cavern impulse-response reverb.
5. **1:15 — Atmosphere & Overlook**: Switch to **Overlook** (`3`), walk to the cliff balustrade with `WASD`, and press **`Q`** twice to transition smoothly into **Starlight** (procedural 3D hash Milky Way + 240 rising golden Elven sky lanterns).

---

## Visual Gallery (Nano Banana Keyframes & Real-Time 60 FPS WebGL Captures)

| Nano Banana Keyframe — Dawn Approach | Nano Banana Keyframe — Landroval Flight |
| :---: | :---: |
| ![Shot 1: Dawn Approach](docs/assets/promo_shot1_dawn_approach.jpg) | ![Shot 2: Landroval Aerial Surge](docs/assets/promo_shot2_eagle_flight.jpg) |

| Nano Banana Keyframe — Starlight Finale | Live 60 FPS WebGL — Landroval Flight |
| :---: | :---: |
| ![Shot 3: Starlight Finale](docs/assets/promo_shot3_starlight_finale.jpg) | ![Real-Time 60 FPS WebGL Eagle Capture](docs/assets/live_eagle_webgl.jpg) |

| Live 60 FPS WebGL — Skinned Hooded Elven Boatman Look-Down |
| :---: |
| ![Live 60 FPS WebGL Hooded Boatman Look-Down](docs/assets/live_hooded_boatman.jpg) |

---

## Promo Trailer Cut & Ready-to-Run Veo Motion Prompts

| Beat | Timing | Source Keyframe | Veo / Motion Direction Prompt | On-Screen Super |
| --- | --- | --- | --- | --- |
| **1. Scale & Awe** | `0:00 – 0:07` | `promo_shot1_dawn_approach.jpg` | Slow low-altitude dolly-in gliding behind the Elven swan-boat as oars dip into mirror-like turquoise water, golden sunrise god-rays shimmering across twin roaring waterfalls and rising canyon mist. Subtle handheld IMAX inertia, 24fps film grain. | *BUILT AUTONOMOUSLY IN REAL-TIME WEBGL* |
| **2. Aerial Surge** | `0:07 – 0:14` | `promo_shot2_eagle_flight.jpg` | Dynamic swooping aerial camera tracking close behind the colossal Golden Eagle as its broad slotted wings bank sharply between the towering stone faces of the Argonath, mist droplets glittering past the lens, rushing waterfalls plunging hundreds of meters below. | *BLENDER SCULPTING · ANALYTIC GLSL · 60 FPS* |
| **3. Live Interactive Cut** | `0:14 – 0:18` | Live browser capture (`https://argonath-river-phi.vercel.app`) | Crisp 4-second real-time screen recording gliding through the glowing Vault of Elendil cave mouth and switching `Dawn → Starlight` live in Chrome. | *LIVE IN YOUR BROWSER — ZERO DOWNLOAD* |
| **4. Starlight End-Card** | `0:18 – 0:24` | `promo_shot3_starlight_finale.jpg` | Ethereal slow push-in toward the moonlit Argonath gate as hundreds of warm golden Elven lanterns rise peacefully toward a sparkling Milky Way and aurora, cyan cliff runes glowing softly on mirror water. | **THE ARGONATH** / `argonath-river-phi.vercel.app` |
