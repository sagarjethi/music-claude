## Global Constraints

- Never use the em dash character in code, copy or docs; use a plain hyphen.
- Camera frames never leave the device. A recording leaves the device only when the user submits that one clip to the shared gallery from the preview sheet, after ticking a consent box that the video, face and audio will be public. No account, no automatic upload.
- Start screen copy includes one privacy line: "Your camera stays on your device. Nothing is uploaded unless you choose to submit a reel."
- MediaPipe models and WASM are self-hosted under `public/mediapipe/`; no runtime CDN fetch.
- Audio scheduler: 25 ms timer, 100 ms lookahead window.
- Talas: teentaal 16 beats, keherwa 8, dadra 6; each beat subdivided into 4 sixteenths; Sam marked X, Khali marked O.
- Jam strikes are quantized to the next sixteenth.
- Play-along windows: Perfect within +/- 70 ms, Good within +/- 140 ms, else Miss, after subtracting the calibrated offset.
- Recording output 1080x1920; MP4 (H.264 + AAC) when `MediaRecorder.isTypeSupported`, else WebM; Jam clips capped at 30 s; 3-2-1 countdown.
- Watermark with app name and URL is always drawn in recordings.
- Performance budget: 30 fps or better on a 2020-era laptop; below 20 fps tracking drops to pose-only at lower resolution.
- Samples: only self-made, synthesized or CC0/permissive; every sample file listed in `public/samples/LICENSES.md`.
- No copyrighted songs: charts are traditional thekas, tihais and original compositions.
- Templates in build order: Classical Baithak, Baraat, Bollywood Stage, Garba Night.

## Review Focus

- Camera permission denied or no camera: the start screen shows a clear message and a retry button, never a blank stage.
- Person partly out of frame (hips or one hand missing): instruments keep their last anchor and fade, no jumping or NaN positions.
- Tab hidden or AudioContext suspended: audio resumes on return and the scheduler does not burst-play missed notes.
- Tracking jitter in low light: no phantom strikes (a strike needs a velocity spike plus a 120 ms per-hand cooldown).
- MediaRecorder unsupported (or no supported mime): the record button is hidden with a one-line reason; the rest works.


