# AirTaal

**Jam on tabla, dhol and shehnai in thin air, then post the reel.**

AirTaal turns your webcam into an Indian band.
Stand in front of the camera, swing your hands at the drums drawn on screen, and they play.
Every hit lands on the beat and in key, so it sounds good even if you have never touched a tabla.
The stage fills whatever screen you have, from a phone to an ultrawide monitor.
One tap records it, full screen or as a vertical 9:16 reel for Instagram, TikTok and X.

No install and no account.
Open the link, allow the camera, and you are jamming within 5 seconds.
Everything runs in your browser, and your camera feed never leaves your device.
A clip is uploaded only if you submit it to the gallery, and it stays private until it is approved.

## Why it exists

Webcam music demos are fun for ten seconds and then forgotten, because they give you nothing to post.
AirTaal is built the other way round: the reel is the product.
You play inside a living painting, the painting dances with your rhythm, and what you get at the end is a clip that looks better than a phone video of you air-drumming ever could.

## What you can do

- **Jam.** Free play that always sounds musical.
  Strikes snap to the next beat of the rhythm cycle (tala), and melodies stay in key.
- **Play along.** Follow on-screen cues for a traditional rhythm, get every hit judged as Perfect, Good or Miss, and finish with a score card.
- **Play without a camera.** Click or touch the drums, or use the keys shown on them: `A` `S` and `J` `K` `L` for the drums, `M` for the manjira, `N` for the shehnai.
- **Record a reel.** One tap captures you, the backdrop, the instruments, the visuals and the sound in the shape on screen.
  **Reel view** (`V`) switches a wide screen to the vertical 9:16 shape.
  Share it straight from the phone or download it.
- **Pick a stage.** Each template reimagines an Indian art tradition, with its own instruments, rhythm and tempo:
  - Classical Baithak, a Pichwai lotus pond at night
  - Baraat, a Madhubani wedding procession
  - Bollywood Stage, spotlights and a filmi groove
  - Garba Night, bandhani cloth and mirror work that spins with you

## The instruments

Tabla, dhol, shehnai, tanpura and sitar.
Your hands hit the drums, spreading both hands brings in the full ensemble, and the big beat of each cycle (sam) sets the whole scene off: lotuses open, peacock fans spread, mirrors flash.

## How it works

Camera tracking (MediaPipe pose and hands) finds your body and fingers about 30 times a second.
Gestures become musical events, a Web Audio engine places each one exactly on the rhythm grid, and Three.js draws the instruments and the art around you.
The recording is made in the browser with MediaRecorder.

## Status

In development for a hackathon demo.
Done so far: rhythm scheduler, audio engine, visual design and art, and camera tracking.
Next: gestures, templates, the full app and reel recording.
See [docs/](docs/README.md) for the spec, plan and progress.

## Build and run

Requires Node.js 22+.

```bash
npm install          # also downloads MediaPipe models into public/mediapipe/
npx playwright install chromium
npm run dev          # http://localhost:5173 (sound test page: /?soundcheck)
npm test             # unit + browser tests
npm run lint
npm run build        # production build in dist/
```

## The gallery

Submitted clips go to a private store, and nobody can watch one until it is approved at `/review`.
The gallery stays closed until these are set up in Vercel:

1. In the project's **Storage** tab, create a **Blob** store with access set to **Private** and connect it to the project.
   Check that the project now has `BLOB_STORE_ID` and `BLOB_WEBHOOK_PUBLIC_KEY`.
2. Add an environment variable `GALLERY_ADMIN_PASSWORD` with a password of 16 characters or more.
3. Redeploy, open `/review`, and sign in with that password to approve or delete clips.

Uploads stop while 50 clips are waiting for review.
