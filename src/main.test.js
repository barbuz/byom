import { describe, it, expect, vi, afterEach } from "vitest";

// Bootstrap regression test. main.js is the one entry point unit tests never
// exercised: components are mounted via @testing-library/svelte, so a broken
// mount call in main.js left every test green while the real app threw
// effect_orphan and rendered a blank page.
const dbMocks = vi.hoisted(() => ({
  initDB: vi.fn(async () => ({})),
  backfillImageDimensions: vi.fn(async () => {}),
  getAllMaps: vi.fn(async () => []),
  getAllReferencePoints: vi.fn(async () => []),
  addMap: vi.fn(),
  deleteMap: vi.fn(),
}));

vi.mock("./lib/db.js", () => dbMocks);

afterEach(() => {
  vi.resetModules();
  window.location.hash = "";
  document.body.innerHTML = "";
  delete navigator.serviceWorker;
});

describe("main bootstrap", () => {
  it("mounts the app into #app", async () => {
    const target = document.createElement("div");
    target.id = "app";
    document.body.appendChild(target);

    await import("./main.js");

    expect(target.textContent).toContain("Maps usually are paper sheets");
  });

  it("registers the worker past the HTTP cache so deploys are noticed promptly", async () => {
    const register = vi.fn(async () => ({}));
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register },
    });
    const target = document.createElement("div");
    target.id = "app";
    document.body.appendChild(target);

    await import("./main.js");
    window.dispatchEvent(new Event("load"));

    expect(register).toHaveBeenCalledWith("/muaps/sw.js", { updateViaCache: "none" });
  });
});
