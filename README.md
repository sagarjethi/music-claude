# AirTaal

Play an Indian ensemble (tabla, dhol, shehnai, tanpura, sitar) in the air with your webcam, inside living art-form templates, and record a clip to share.
Everything runs in the browser; the camera never leaves the device.

Status: in development. See [docs/](docs/README.md) for the spec, plan and progress.

## Build and run

Requires Node.js 20+.

```bash
npm install          # also downloads MediaPipe models into public/mediapipe/
npx playwright install chromium
npm run dev          # http://localhost:5173 (sound test page: /?soundcheck)
npm test             # unit + browser tests
npm run lint
npm run build        # production build in dist/
```
