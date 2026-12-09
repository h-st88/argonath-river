# The Argonath — Gate of Kings

Interactive real-time 60 FPS 3D WebGL experience down the River Anduin past Anárion and Isildur, built with Three.js, Blender 5.3.1, Nano Banana PBR materials, and procedural Web Audio synthesis.

- **Live Demo:** https://argonath-river-phi.vercel.app
- **Technical Showcase & Architecture Brief:** [technical_showcase_and_promo.md](technical_showcase_and_promo.md)

## Controls

| Key | Action |
| --- | --- |
| `WASD` / Arrow keys | Row boat / soar as Landroval / walk inside Overlook Watch-Shrine |
| `Shift` | Speed boost (boat, eagle dive/boost, Overlook jog) |
| `Drag` | Look around / steer eagle |
| `E` | Toggle Landroval Eagle flight mode |
| `F` | Sound the Horn of Gondor (boat/overlook) or Eagle cry (flying) |
| `Space` | Toggle auto-drift (boat) / climb (eagle) |
| `C` | Descend / dive (eagle) |
| `V` | Toggle first-person eagle view |
| `Q` | Cycle atmosphere (`Dawn` / `Glacial` / `Starlight`) |
| `T` | Toggle 44-second 4-act Cinematic Tour (`?tour=1`) |
| `M` | Toggle Misty Mountains soundtrack & ambience |
| `?` | Toggle in-experience Controls panel |
| `H` | Hide / show interface |
| `1`–`4` | Switch camera (`Bow`, `Chase`, `Overlook`, `Eagle`) |

## Local Development

```bash
npm install
npm run dev
```

## Deploying on Vercel

This repository is configured with `vercel.json` for zero-config Vite builds and long-lived immutable caching on Draco `.glb`, `.webp`, and `.wasm` assets. Connect the repository to Vercel and every push to `main` builds and deploys automatically.
