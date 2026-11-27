import { beforeEach, expect, it, vi } from "vitest";
import { reviewWebsiteScreenshots } from "./websiteVisualFindings";

const fixture = vi.hoisted(() => ({ invoke: vi.fn(), release: vi.fn(), supportsImages: vi.fn(), model: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: fixture.invoke }));
vi.mock("@/apps/xdesign/htmlPreviewBridge", () => ({ prepareHtmlPreview: () => ({ srcDoc: "safe-frame", release: fixture.release }) }));
vi.mock("@/features/agents/dispatchSend", () => ({ selectionSupportsImages: fixture.supportsImages }));
vi.mock("@/features/agents/textCall", () => ({ runSurfaceAnalysis: fixture.model }));
vi.mock("@/store/modelPrefsStore", () => ({ useModelPrefs: { getState: () => ({ modelFor: () => "model" }) } }));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  fixture.supportsImages.mockReturnValue(true);
  fixture.invoke.mockResolvedValueOnce({ id: "review-id", path: "/cache/review.png" }).mockResolvedValueOnce(undefined);
});

it("sends the real capture to the reviewed model and cleans it up after reading the findings", async () => {
  const check = vi.fn();
  fixture.model.mockResolvedValue('{"observations":["On phone, the menu covers the headline."]}');
  const signal = new AbortController().signal;
  await expect(reviewWebsiteScreenshots("page", signal, check)).resolves.toEqual({ state: "reviewed", observations: ["On phone, the menu covers the headline."] });
  expect(check).toHaveBeenCalled();
  expect(fixture.invoke).toHaveBeenNthCalledWith(1, "rosie_website_capture", { srcDoc: "safe-frame" });
  expect(fixture.model).toHaveBeenCalledWith(expect.any(String), "orion", expect.objectContaining({ imagePath: "/cache/review.png", beforeSend: check, signal }));
  expect(fixture.invoke).toHaveBeenNthCalledWith(2, "rosie_website_capture_remove", { id: "review-id" });
  expect(fixture.release).toHaveBeenCalledOnce();
});

it("reports an unavailable review with a text-only model and skips capture", async () => {
  fixture.supportsImages.mockReturnValue(false);
  await expect(reviewWebsiteScreenshots("page", new AbortController().signal, () => {})).resolves.toMatchObject({ state: "unavailable" });
  expect(fixture.invoke).not.toHaveBeenCalled();
  expect(fixture.model).not.toHaveBeenCalled();
});

it("removes the image even when the model returns an invalid review", async () => {
  fixture.model.mockResolvedValue('{"observations":[false]}');
  await expect(reviewWebsiteScreenshots("page", new AbortController().signal, () => {})).resolves.toMatchObject({ state: "unavailable" });
  expect(fixture.invoke).toHaveBeenLastCalledWith("rosie_website_capture_remove", { id: "review-id" });
});
