import { afterEach, describe, expect, it, vi } from "vitest";
import type { NoteEvent } from "../../src/engine/noteEvents";
import type { GridPos } from "../../src/engine/tala";
import { DEFAULT_STAGE, computeLayout, hitTest, toStage, type StageView } from "../../src/layout/stageLayout";
import { APP_HOST } from "../../src/brand";
import { forgetArt, loadArt } from "../../src/render/assets";
import { Stage } from "../../src/render/stage";
import { textOf, textReady, type SdfText } from "../../src/render/text";
import { BAITHAK } from "../../src/templates/baithak";
import type { BodyFrame, Vec2 } from "../../src/tracking/bodyFrame";

/** A player standing where the visual spec's reference player stands, in normalized mirrored video space. */
const FRAME: BodyFrame = {
  t: 0,
  present: true,
  head: { nose: { x: 0.5, y: 0.34 }, leftEar: { x: 0.49, y: 0.335 }, rightEar: { x: 0.51, y: 0.335 } },
  shoulders: { l: { x: 0.4725, y: 0.4167 }, r: { x: 0.5275, y: 0.4167 } },
  hips: { l: { x: 0.483, y: 0.5677 }, r: { x: 0.517, y: 0.5677 } },
  wrists: { l: { x: 0.44, y: 0.56 }, r: { x: 0.566, y: 0.59 } },
  hands: {},
};
const POS: GridPos = { cycle: 0, beat: 1, sixteenth: 0 };

let stage: Stage | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  stage?.destroy();
  stage = undefined;
  document.body.replaceChildren();
});

async function baithakStage(): Promise<Stage> {
  const host = document.createElement("div");
  document.body.append(host);
  stage = await Stage.create(host, { width: 1080, height: 1920, adaptiveQuality: false });
  await stage.setTemplate(BAITHAK);
  return stage;
}

describe("Stage", () => {
  it("answers a dayan Na with a drum reaction and a bol label in Latin and Devanagari", async () => {
    const s = await baithakStage();
    expect(s.canvas.width).toBe(1080);
    expect(s.canvas.height).toBe(1920);

    const layout = computeLayout(FRAME, BAITHAK, null, s.view);
    s.update(FRAME, layout, POS, 1.0);
    expect(s.debug.reactionScale("dayan")).toBe(1);
    expect(s.debug.bolLabels()).toEqual([]);

    const note: NoteEvent = {
      time: 1.0,
      instrument: "dayan",
      stroke: "na",
      velocity: 0.9,
      source: "player",
      zoneId: "zone-dayan-rim",
      grid: POS,
    };
    s.onNote(note);
    for (let i = 1; i <= 3; i++) s.update(FRAME, layout, POS, 1.0 + i / 60);

    expect(s.debug.reactionScale("dayan")).not.toBe(1);
    expect(s.debug.reactionScale("baya")).toBe(1);
    expect(s.debug.bolLabels()).toContain("Na");
    expect(s.debug.bolLabels()).toContain("ना");
  }, 60_000);

  it("draws the watermark, the real address included, inside its place at the top left", async () => {
    const s = await baithakStage();
    s.update(FRAME, computeLayout(FRAME, BAITHAK, null, s.view), POS, 1.0);
    // Everything the HUD writes left of the tala ring.
    const texts: SdfText[] = [];
    s.scene.traverse((o) => {
      if ("fontSize" in o && o.position.x >= 60 && o.position.x < 300 && o.position.y < 420) texts.push(o as SdfText);
    });
    await Promise.all(texts.map(textReady));
    const lines = texts.filter((t) => t.outlineWidth > 0).sort((a, b) => a.position.y - b.position.y);
    expect(lines.map(textOf).join("")).toBe(`AirTaal${APP_HOST}`);
    for (const t of texts) {
      const [minX, minY, maxX, maxY] = t.textRenderInfo!.visibleBounds;
      // The place of the watermark in the visual spec (section 5), in stage pixels with y down.
      expect(t.position.x + minX).toBeGreaterThanOrEqual(60);
      expect(t.position.x + maxX).toBeLessThanOrEqual(330);
      expect(t.position.y - maxY).toBeGreaterThanOrEqual(262);
      expect(t.position.y - minY).toBeLessThanOrEqual(370);
      // Nothing smaller survives a feed thumbnail.
      expect(t.fontSize).toBeGreaterThanOrEqual(26);
    }
  }, 60_000);

  it("draws a hand where the hit test finds it, for a 4:3 camera as for a 16:9 one", async () => {
    const s = await baithakStage();
    expect(s.view).toEqual(DEFAULT_STAGE);

    for (const videoAspect of [4 / 3, 16 / 9]) {
      const view: StageView = { width: 1080, height: 1920, videoAspect };
      s.setView(view);
      expect(s.view).toEqual(view);
      const layout = computeLayout(FRAME, BAITHAK, null, s.view);
      const drum = layout.dayan!.center;
      // The wrist that sits exactly on the dayan's head centre: cover-fit inverted by hand. The picture is
      // 1920 tall and 1920 * aspect wide, centred on the 1080-wide stage.
      const pictureW = 1920 * videoAspect;
      const wrist: Vec2 = { x: (drum.x - (1080 - pictureW) / 2) / pictureW, y: drum.y / 1920 };
      const frame: BodyFrame = { ...FRAME, wrists: { r: wrist } };

      s.update(frame, layout, POS, 2.0);

      // The stage drew the hand mark on the drum centre...
      expect(s.state.wristR.ok).toBe(true);
      expect(s.state.wristR.x).toBeCloseTo(drum.x, 6);
      expect(s.state.wristR.y).toBeCloseTo(drum.y, 6);
      // ...which is the pixel the hit test is given, and it is the dayan's centre zone.
      const hit = hitTest(toStage(wrist, s.view), layout, BAITHAK);
      expect(hit?.instrument).toBe("dayan");
      expect(hit?.zone.id).toBe("zone-dayan-syahi");
    }
  }, 60_000);

  it("rejects a view that is not the 1080 x 1920 stage", async () => {
    const s = await baithakStage();
    expect(() => s.setView({ width: 720, height: 1280, videoAspect: 16 / 9 })).toThrow(RangeError);
    expect(() => s.setView({ width: 1080, height: 1920, videoAspect: 0 })).toThrow(RangeError);
  }, 60_000);

  it("keeps the canvas at 1080 x 1920 on every quality rung, so a recording never shrinks", async () => {
    const s = await baithakStage();
    const layout = computeLayout(FRAME, BAITHAK, null, s.view);
    for (const rung of [0, 1, 2, 3, 4, 0] as const) {
      s.debug.setQuality(rung);
      s.update(FRAME, layout, POS, 3.0 + rung);
      expect(s.debug.quality()).toBe(rung);
      expect([s.canvas.width, s.canvas.height]).toEqual([1080, 1920]);
    }
  }, 60_000);

  it("survives being destroyed while a template is still loading, and a second setTemplate overtaking the first", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const s = await Stage.create(host, { width: 1080, height: 1920, adaptiveQuality: false });
    const first = s.setTemplate(BAITHAK);
    const second = s.setTemplate(BAITHAK);
    await Promise.all([first, second]);
    expect(s.template).toBe(BAITHAK);
    s.update(FRAME, computeLayout(FRAME, BAITHAK, null, s.view), POS, 1.0);

    const loading = s.setTemplate(BAITHAK);
    s.destroy();
    await expect(loading).resolves.toBeUndefined();
    expect(host.querySelector("canvas")).toBeNull();
  }, 60_000);

  it("stays within 60 draw calls at intensity 3 with eight pops live, both hands moving and the Khali dimmer on", async () => {
    const s = await baithakStage();
    s.setVideo(Object.assign(document.createElement("canvas"), { width: 64, height: 36 }));
    s.setHud({ mode: "jam", intensity: 3, recording: null });
    // Matra 9 of teentaal is Khali: the pond dims.
    const khali: GridPos = { cycle: 0, beat: 8, sixteenth: 0 };
    const layout = computeLayout(FRAME, BAITHAK, null, s.view);
    // Both wrists sweeping fast enough to leave trails, a new tracker frame every display frame.
    const moving = (i: number): BodyFrame => ({
      ...FRAME,
      t: i * 16.7,
      wrists: { l: { x: 0.44, y: 0.5 + 0.012 * i }, r: { x: 0.566, y: 0.5 + 0.012 * i } },
    });
    let now = 5.0;
    let frame = 0;
    const advance = () => s.update(moving(frame++), layout, khali, (now += 1 / 60));
    for (let i = 0; i < 4; i++) advance();

    // The densest burst there can be: a stroke every frame, alternating drums, the theka sounding underneath.
    // A pop is cleared when the next stroke lands on its drum, so only a burst this tight has all eight alive.
    const strokes = [
      ["dayan", "na", "zone-dayan-rim"],
      ["baya", "ge", "zone-baya-open"],
      ["dayan", "tin", "zone-dayan-center"],
      ["baya", "ke", "zone-baya-syahi"],
    ] as const;
    let worst = 0;
    for (let n = 0; n < 8; n++) {
      const [instrument, stroke, zoneId] = strokes[n % 4]!;
      s.onNote({ time: now, instrument, stroke, velocity: 0.9, source: "player", zoneId, grid: khali });
      s.onNote({ time: now, instrument: "tabla", stroke: n % 2 ? "ge" : "na", bol: "Dha", velocity: 0.7, source: "backing", grid: khali });
      advance();
      worst = Math.max(worst, s.debug.drawCalls());
    }

    // All eight pops are on screen at once (two strings each), with Dhin and Tin among them.
    expect(s.debug.bolLabels()).toHaveLength(16);
    expect(s.debug.bolLabels()).toContain("तिं");
    expect(s.dim).toBeGreaterThan(0.2);
    expect(worst).toBeGreaterThan(30);
    expect(worst).toBeLessThanOrEqual(60);
  }, 60_000);

  it("leaves nothing in the scene when a template's art fails to load, and loads on the next try", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    stage = await Stage.create(host, { width: 1080, height: 1920, adaptiveQuality: false });
    const s = stage;
    const empty = s.scene.children.length;

    forgetArt();
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
      String(input).includes("tanpura") ? Promise.reject(new TypeError("network down")) : realFetch(input, init),
    );
    await expect(s.setTemplate(BAITHAK)).rejects.toThrow("network down");
    expect(s.scene.children.length).toBe(empty);
    expect(() => s.template).toThrow();

    vi.restoreAllMocks();
    await s.setTemplate(BAITHAK);
    expect(s.scene.children.length).toBeGreaterThan(empty);
    s.update(FRAME, computeLayout(FRAME, BAITHAK, null, s.view), POS, 1.0);
  }, 60_000);
});

describe("loadArt", () => {
  it("does not remember a failed load, so the next call fetches again", async () => {
    forgetArt();
    const realFetch = globalThis.fetch;
    const fetched = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => Promise.reject(new TypeError("network down")));
    await expect(loadArt("lotus")).rejects.toThrow("network down");
    fetched.mockImplementation(realFetch);
    const art = await loadArt("lotus");
    expect(art.doc.querySelector("#lotus-petal")).not.toBeNull();
    // A good load is remembered: asking again does not fetch.
    const calls = fetched.mock.calls.length;
    await loadArt("lotus");
    expect(fetched.mock.calls.length).toBe(calls);
  });
});
