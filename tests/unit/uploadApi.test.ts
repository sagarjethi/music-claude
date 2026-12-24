import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST } from "../../api/upload";

const tokenRequest = (headers: Record<string, string>, pathname = "recordings/airtaal.mp4") =>
  new Request("https://airtaal.test/api/upload", {
    method: "POST",
    headers: { host: "airtaal.test", ...headers },
    body: JSON.stringify({ type: "blob.generate-client-token", payload: { pathname, multipart: false, clientPayload: null } }),
  });

beforeEach(() => {
  // A made-up token in the right shape: signing a client token happens locally, without the network.
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_teststore_notarealsecret");
  vi.stubEnv("VERCEL_BLOB_CALLBACK_URL", "https://airtaal.test");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("a page on this site gets an upload token", async () => {
  const res = await POST(tokenRequest({ origin: "https://airtaal.test" }));
  expect(res.status).toBe(200);
  expect(await res.json()).toHaveProperty("clientToken");
});

test.each([["another site", { origin: "https://evil.example" }], ["a lookalike host", { origin: "https://airtaal.test.evil.example" }], ["no origin", {}], ["an opaque origin", { origin: "null" }]])(
  "%s is refused",
  async (_name, headers) => {
    expect((await POST(tokenRequest(headers as Record<string, string>))).status).toBe(403);
  },
);

test("a path outside the video rules is refused without internal details", async () => {
  const res = await POST(tokenRequest({ origin: "https://airtaal.test" }, "recordings/x.json"));
  expect(res.status).toBe(400);
  expect((await res.json()).message).toBe("The upload was rejected.");
});

test("a forged storage callback is refused", async () => {
  const body = JSON.stringify({ type: "blob.upload-completed", payload: { blob: { pathname: "recordings/x.mp4", url: "https://evil.example/x.mp4" }, tokenPayload: "{}" } });
  const res = await POST(new Request("https://airtaal.test/api/upload", { method: "POST", headers: { "x-vercel-signature": "00" }, body }));
  expect(res.status).toBe(400);
});
