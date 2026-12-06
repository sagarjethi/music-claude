import { describe, expect, it } from "vitest";
import { VIDEO_PATHNAME, cleanText, idFromPathname, isBlobUrl, parseEntry, sanitizeMeta } from "../../api/_meta";

describe("sanitizeMeta", () => {
  it("keeps clean metadata as is", () => {
    expect(sanitizeMeta({ title: "Teental groove", mode: "playalong", template: "teental", grade: "A+", accuracy: 87.6 })).toEqual({
      title: "Teental groove",
      mode: "playalong",
      template: "teental",
      grade: "A+",
      accuracy: 88,
    });
  });

  it("accepts a JSON string client payload", () => {
    expect(sanitizeMeta(JSON.stringify({ title: "Hi", mode: "jam", template: "dadra" }))).toEqual({
      title: "Hi",
      mode: "jam",
      template: "dadra",
    });
  });

  it("strips HTML and control characters", () => {
    const m = sanitizeMeta({ title: '<img src=x onerror="alert(1)">Dhol<script>x</script> \u0000night', template: "<b>kaharwa</b>" });
    expect(m.title).toBe("Dhol x night");
    expect(m.template).toBe("kaharwa");
    expect(m.title).not.toMatch(/[<>]/);
  });

  it("clamps lengths", () => {
    const m = sanitizeMeta({ title: "a".repeat(500), template: "b".repeat(500), grade: "ABCDEFG" });
    expect(m.title).toHaveLength(60);
    expect(m.template).toHaveLength(40);
    expect(m.grade).toBe("ABCD");
  });

  it("falls back on garbage input", () => {
    for (const raw of [null, undefined, 42, "not json", { mode: "evil", title: 5 }]) {
      expect(sanitizeMeta(raw)).toEqual({ title: "Untitled jam", mode: "jam", template: "freestyle" });
    }
  });

  it("clamps accuracy to 0..100 and drops non-numbers", () => {
    expect(sanitizeMeta({ accuracy: 140 }).accuracy).toBe(100);
    expect(sanitizeMeta({ accuracy: -3 }).accuracy).toBe(0);
    expect(sanitizeMeta({ accuracy: "72" }).accuracy).toBe(72);
    expect(sanitizeMeta({ accuracy: Infinity }).accuracy).toBeUndefined();
    expect(sanitizeMeta({ accuracy: "lots" }).accuracy).toBeUndefined();
  });
});

describe("cleanText", () => {
  it("returns empty string for non-strings", () => {
    expect(cleanText(undefined, 10)).toBe("");
    expect(cleanText({}, 10)).toBe("");
  });
});

describe("pathnames and entries", () => {
  it("allows only recording videos", () => {
    expect(VIDEO_PATHNAME.test("recordings/airtaal.mp4")).toBe(true);
    expect(VIDEO_PATHNAME.test("recordings/airtaal.webm")).toBe(true);
    expect(VIDEO_PATHNAME.test("recordings/evil.json")).toBe(false);
    expect(VIDEO_PATHNAME.test("other/airtaal.mp4")).toBe(false);
    expect(VIDEO_PATHNAME.test("recordings/../x.mp4")).toBe(false);
    expect(VIDEO_PATHNAME.test("recordings/a/b.mp4")).toBe(false);
  });

  it("derives ids from pathnames", () => {
    expect(idFromPathname("recordings/airtaal-Ab12xY.mp4")).toBe("airtaal-Ab12xY");
  });

  it("only trusts Vercel Blob video URLs", () => {
    expect(isBlobUrl("https://abc.public.blob.vercel-storage.com/recordings/a.mp4")).toBe(true);
    expect(isBlobUrl("javascript:alert(1)")).toBe(false);
    expect(isBlobUrl("https://evil.example/a.mp4")).toBe(false);
    expect(isBlobUrl("http://abc.public.blob.vercel-storage.com/a.mp4")).toBe(false);
  });

  it("parses and re-sanitizes stored sidecars", () => {
    const entry = parseEntry({
      id: "airtaal-1",
      videoUrl: "https://abc.public.blob.vercel-storage.com/recordings/airtaal-1.mp4",
      createdAt: "2026-12-01T10:00:00.000Z",
      title: "<b>Hi</b>",
      mode: "jam",
      template: "teental",
    });
    expect(entry).toEqual({
      id: "airtaal-1",
      videoUrl: "https://abc.public.blob.vercel-storage.com/recordings/airtaal-1.mp4",
      createdAt: "2026-12-01T10:00:00.000Z",
      title: "Hi",
      mode: "jam",
      template: "teental",
    });
    expect(parseEntry({ id: "x", videoUrl: "https://evil.example/a.mp4", createdAt: "2026-12-01" })).toBeNull();
    expect(parseEntry({ id: "x", videoUrl: "https://a.public.blob.vercel-storage.com/a.mp4", createdAt: "nope" })).toBeNull();
    expect(parseEntry("str")).toBeNull();
  });
});
