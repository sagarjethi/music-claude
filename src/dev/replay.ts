import type { BodySource } from "../session";
import type { BodyFrame } from "../tracking/bodyFrame";
import { createReplayTracker } from "../tracking/replayTracker";
import { drawStandIn } from "./stagePreview";

/**
 * Dev-only stand-in for the camera, opened with `/studio?replay=<name>`: the body frames of
 * tests/fixtures/bodyframes/<name>.json, looping, with a drawn figure as the picture. `jam` is the fixture that
 * plays both drums on the 9:16 stage.
 */
const FIXTURES = import.meta.glob<BodyFrame[]>("../../tests/fixtures/bodyframes/*.json", { import: "default" });

export async function openReplaySource(name: string): Promise<BodySource> {
  const load = FIXTURES[`../../tests/fixtures/bodyframes/${name}.json`];
  if (!load) throw new Error(`No fixture "${name}". There are: ${Object.keys(FIXTURES).join(", ")}`);
  const frames = await load();
  const tracker = createReplayTracker(frames);
  const video = document.createElement("video");
  const picture = document.createElement("canvas");
  picture.width = 1280;
  picture.height = 720;
  const g = picture.getContext("2d")!;
  let loops = 0;

  return {
    picture,
    aspect: () => picture.width / picture.height,
    async start(onFrame) {
      const run = ++loops;
      let left = frames.length;
      const play = (): Promise<void> =>
        tracker.start(video, (f) => {
          drawStandIn(g, f);
          onFrame(f);
          if (--left > 0 || run !== loops) return;
          left = frames.length;
          void play();
        });
      await play();
    },
    wake: () => undefined,
    stop() {
      loops++;
      tracker.stop();
    },
    close() {
      loops++;
      tracker.stop();
    },
  };
}
