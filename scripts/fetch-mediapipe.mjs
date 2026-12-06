// Self-hosts MediaPipe WASM + models under public/mediapipe/ (no runtime CDN fetch).
import { cpSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "mediapipe");
const wasmSrc = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const wasmDest = join(outDir, "wasm");

const base = "https://storage.googleapis.com/mediapipe-models";
const models = [
  [`${base}/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task`, "pose_landmarker_lite.task"],
  [`${base}/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task`, "hand_landmarker.task"],
  [`${base}/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`, "selfie_segmenter.tflite"],
];

mkdirSync(outDir, { recursive: true });

if (!existsSync(wasmSrc)) {
  console.error(`fetch-mediapipe: missing ${wasmSrc}; run npm install first`);
  process.exit(1);
}
if (existsSync(wasmDest)) {
  console.log("fetch-mediapipe: wasm exists, skipping");
} else {
  cpSync(wasmSrc, wasmDest, { recursive: true });
  console.log("fetch-mediapipe: copied wasm");
}

for (const [url, name] of models) {
  const dest = join(outDir, name);
  if (existsSync(dest) && statSync(dest).size > 0) {
    console.log(`fetch-mediapipe: ${name} exists, skipping`);
    continue;
  }
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`fetch-mediapipe: HTTP ${res.status} for ${url}`);
    process.exit(1);
  }
  const tmp = `${dest}.part`;
  writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  renameSync(tmp, dest);
  console.log(`fetch-mediapipe: downloaded ${name}`);
}
