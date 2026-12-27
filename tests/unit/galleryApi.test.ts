import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** An in-memory private store. Only the network is replaced: links and callback signatures are the library's own. */
const store = vi.hoisted(() => new Map<string, { body: string; uploadedAt: Date }>());
vi.mock("@vercel/blob", async (original) => ({
  ...(await original<object>()),
  list: async ({ prefix }: { prefix: string }) => ({ hasMore: false, blobs: [...store].filter(([p]) => p.startsWith(prefix)).map(([pathname, b]) => ({ pathname, uploadedAt: b.uploadedAt })) }),
  get: async (p: string) => (store.has(p) ? { statusCode: 200, stream: new Response(store.get(p)!.body).body } : null),
  put: async (p: string, body: string, o: { access: string }) => { expect(o.access).toBe("private"); store.set(p, { body, uploadedAt: new Date() }); },
  del: async (p: string | string[]) => { for (const x of [p].flat()) store.delete(x); },
  issueSignedToken: async (o: { pathname?: string; operations: string[]; validUntil: number }) => {
    const scope = Buffer.from(JSON.stringify({ storeId: "store_test", ownerId: "o", pathname: o.pathname ?? "*", operations: o.operations, validUntil: o.validUntil, iat: 0 })).toString("base64url");
    return { delegationToken: `${scope}.sig`, clientSigningToken: "test-signing-key", validUntil: o.validUntil };
  },
}));

const { GET: gallery } = await import("../../api/recordings");
const { GET: reviewList, POST: reviewAct } = await import("../../api/review");
const { POST: upload } = await import("../../api/upload");

const PASSWORD = "a test pässword, long";
const keys = generateKeyPairSync("ed25519");
const bearer = (p: string) => ({ authorization: `Bearer ${Buffer.from(p, "utf8").toString("base64")}` });
const askReview = (password = PASSWORD) => reviewList(new Request("https://airtaal.test/api/review", { headers: bearer(password) }));
const act = (body: object, password = PASSWORD) => reviewAct(new Request("https://airtaal.test/api/review", { method: "POST", headers: bearer(password), body: JSON.stringify(body) }));
const askUpload = (headers: Record<string, string> = { origin: "https://airtaal.test" }, pathname = "recordings/airtaal.mp4") =>
  upload(new Request("https://airtaal.test/api/upload", {
    method: "POST",
    headers: { host: "airtaal.test", ...headers },
    body: JSON.stringify({ type: "blob.generate-presigned-url", payload: { pathname, multipart: false, clientPayload: JSON.stringify({ title: "<b>My jam</b>" }) } }),
  }));
/** What the storage service sends when an upload is finished. */
const finishUpload = (name: string, forged = false) => {
  const pathname = `recordings/${name}.mp4`;
  store.set(pathname, { body: "video", uploadedAt: new Date() });
  const body = JSON.stringify({ type: "blob.upload-completed", payload: { blob: { pathname, url: `https://x.private.blob.vercel-storage.com/${pathname}`, uploadedAt: new Date() }, tokenPayload: JSON.stringify({ title: "My jam" }) } });
  const signature = forged ? "0".repeat(128) : sign(null, Buffer.from(body), keys.privateKey).toString("hex");
  return upload(new Request("https://airtaal.test/api/upload", { method: "POST", headers: { "x-vercel-signature": signature }, body }));
};
const titles = async (res: Response) => ((await res.json()) as { recordings: { id: string }[] }).recordings.map((r) => r.id);

beforeEach(() => {
  store.clear();
  vi.stubEnv("BLOB_STORE_ID", "store_test");
  vi.stubEnv("BLOB_WEBHOOK_PUBLIC_KEY", keys.publicKey.export({ type: "spki", format: "pem" }).toString());
  vi.stubEnv("GALLERY_ADMIN_PASSWORD", PASSWORD);
  vi.stubEnv("VERCEL_BLOB_CALLBACK_URL", "https://airtaal.test");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("a finished upload waits for review, and only shows once approved", async () => {
  expect((await finishUpload("airtaal-one")).status).toBe(200);
  expect(await titles(await gallery())).toEqual([]);
  const { pending } = await (await askReview()).json();
  expect(pending).toMatchObject([{ id: "airtaal-one", title: "My jam" }]);

  expect((await act({ id: "airtaal-one", action: "approve" })).status).toBe(200);
  expect(await titles(await gallery())).toEqual(["airtaal-one"]);
  expect((await (await askReview()).json()).pending).toEqual([]);
});

test("videos are only linked through signed, expiring private links", async () => {
  await finishUpload("airtaal-one");
  const { pending } = await (await askReview()).json();
  const url = new URL(pending[0].videoUrl);
  expect(url.host).toMatch(/\.private\.blob\.vercel-storage\.com$/);
  expect([...url.searchParams.keys()].join()).toMatch(/signature/);
  expect(url.href).not.toContain("test-signing-key");
});

test("deleting removes the video and its record, waiting or public", async () => {
  await finishUpload("airtaal-one");
  await finishUpload("airtaal-two");
  await act({ id: "airtaal-two", action: "approve" });
  await act({ id: "airtaal-one", action: "delete" });
  await act({ id: "airtaal-two", action: "delete" });
  expect([...store.keys()]).toEqual([]);
  expect((await act({ id: "airtaal-one", action: "approve" })).status).toBe(404);
});

test("without the right password nothing is listed or changed", async () => {
  await finishUpload("airtaal-one");
  for (const wrong of ["", "wrong", `${PASSWORD}x`]) {
    expect((await askReview(wrong)).status).toBe(401);
    expect((await act({ id: "airtaal-one", action: "approve" }, wrong)).status).toBe(401);
  }
  expect((await reviewList(new Request("https://airtaal.test/api/review"))).status).toBe(401);
  expect(await titles(await gallery())).toEqual([]);
});

test.each([{ id: "../approved/x", action: "delete" }, { id: "x", action: "publish" }, { action: "approve" }])("a bad request is refused: %j", async (body) => {
  expect((await act(body)).status).toBe(400);
});

test.each(["BLOB_STORE_ID", "BLOB_WEBHOOK_PUBLIC_KEY", "GALLERY_ADMIN_PASSWORD"])("everything stays closed without %s", async (name) => {
  vi.stubEnv(name, "");
  for (const res of [await gallery(), await askReview(), await askUpload()]) expect(res.status).toBe(503);
});

test("a short password does not open the gallery", async () => {
  vi.stubEnv("GALLERY_ADMIN_PASSWORD", "short");
  expect((await askReview("short")).status).toBe(503);
});

test("a page on this site gets an upload link, limited to clips", async () => {
  const res = await askUpload();
  expect(res.status).toBe(200);
  const text = await res.text();
  expect(text).toContain("video/mp4");
  expect(text).not.toContain("test-signing-key");
});

test.each([["another site", { origin: "https://evil.example" }], ["a lookalike host", { origin: "https://airtaal.test.evil.example" }], ["no origin", {}], ["an opaque origin", { origin: "null" }]])(
  "%s gets no upload link",
  async (_name, headers) => { expect((await askUpload(headers as Record<string, string>)).status).toBe(403); },
);

test("a path outside the clips folder is refused without internal details", async () => {
  const res = await askUpload(undefined, "approved/x.json");
  expect(res.status).toBe(400);
  expect((await res.json()).message).toBe("The upload was rejected.");
});

test("a forged finished-upload message is refused", async () => {
  expect((await finishUpload("airtaal-one", true)).status).toBe(400);
  expect((await (await askReview()).json()).pending).toEqual([]);
});

test("uploads stop while 50 videos are unreviewed, reported or not", async () => {
  for (let i = 0; i < 50; i++) store.set(`recordings/v${i}.mp4`, { body: "", uploadedAt: new Date() });
  expect((await askUpload()).status).toBe(429);
  store.delete("recordings/v0.mp4");
  expect((await askUpload()).status).toBe(200);
});
