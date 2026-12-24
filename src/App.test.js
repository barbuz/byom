import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/svelte";
import App from "./App.svelte";

const dbMocks = vi.hoisted(() => ({
  initDB: vi.fn(async () => ({})),
  backfillImageDimensions: vi.fn(async () => {}),
  getAllMaps: vi.fn(async () => []),
  addMap: vi.fn(),
  deleteMap: vi.fn(),
  getMap: vi.fn(async () => ({ id: 1, name: "Test", imageBlob: { blob: true } })),
  getReferencePoints: vi.fn(async () => []),
  getAllReferencePoints: vi.fn(async () => []),
  addReferencePoint: vi.fn(),
  updateReferencePoint: vi.fn(),
  deleteReferencePoint: vi.fn(),
}));

vi.mock("./lib/db.js", () => dbMocks);

afterEach(() => {
  window.location.hash = "";
});

describe("App", () => {
  it("renders the map list by default", async () => {
    render(App);
    await screen.findByText(/Maps usually are paper sheets/i);
  });

  it("backfills image dimensions on startup", async () => {
    // The backfill must run from the app entry point, before any map is opened,
    // so the landing page can classify without decoding a blob per map.
    dbMocks.backfillImageDimensions.mockClear();
    render(App);
    await screen.findByText(/Maps usually are paper sheets/i);
    expect(dbMocks.backfillImageDimensions).toHaveBeenCalled();
  });

  it("keeps rendering when storage initialization fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    dbMocks.initDB.mockRejectedValueOnce(
      Object.assign(new Error("blocked"), { name: "SecurityError" }),
    );

    render(App);
    await screen.findByText(/Maps usually are paper sheets/i);
    await vi.waitFor(() =>
      expect(errorSpy).toHaveBeenCalledWith(
        "Error initializing storage:",
        expect.any(Error),
      ),
    );
    errorSpy.mockRestore();
  });

  it("routes to the viewer when the hash points to a map", async () => {
    window.location.hash = "#map/1";
    render(App);
    await screen.findByRole("button", { name: /Open menu/ });
    expect(dbMocks.getMap).toHaveBeenCalledWith(1);
  });

  it("routes to the demo without loading a map", async () => {
    dbMocks.getMap.mockClear();
    window.location.hash = "#demo";
    render(App);
    await screen.findByText(/See your position on any picture/);
    expect(dbMocks.getMap).not.toHaveBeenCalled();
  });

  it("routes to the add-muap prompt for a received file", async () => {
    // A sender's share text links here, so a recipient must land on the list
    // already asking for the file rather than on an empty library.
    window.location.hash = "#add-muap";
    render(App);
    await screen.findByText(/You have been sent a Muaps map/i);
  });

  it("routes to the about page", async () => {
    // The privacy, safety and map-copyright statements are what outdoor
    // communities ask for before they will look at the app, so they need a
    // stable address to link to.
    window.location.hash = "#about";
    render(App);
    await screen.findByRole("heading", { name: /About Muaps/i });
    expect(screen.getByText(/Where your data goes/i)).toBeTruthy();
  });

  it("gives each route its own document title", async () => {
    // A pasted muaps.app/#about link is one document to a crawler, so the title
    // is the only per-route signal a tab, a bookmark or a preview carries.
    window.location.hash = "#about";
    render(App);
    await screen.findByRole("heading", { name: /About Muaps/i });
    expect(document.title).toBe("About — Muaps");

    window.location.hash = "";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await screen.findByText(/Maps usually are paper sheets/i);
    expect(document.title).toBe("Muaps — Maps usually are paper sheets");
  });

  it("reloads the viewer when the hash changes to another map", async () => {
    // Deep-linking from one map to another without a hash-less hop must reload
    // the viewer; a one-shot load would leave the previous map on screen.
    dbMocks.getMap.mockImplementation(async (id) => ({
      id,
      name: `Map ${id}`,
      imageBlob: { blob: true },
    }));

    window.location.hash = "#map/1";
    render(App);
    await screen.findByRole("button", { name: /Open menu/ });
    expect(dbMocks.getMap).toHaveBeenCalledWith(1);

    dbMocks.getMap.mockClear();
    window.location.hash = "#map/2";
    window.dispatchEvent(new Event("hashchange"));

    await vi.waitFor(() => expect(dbMocks.getMap).toHaveBeenCalledWith(2));
  });

  it("routes to the feedback form in this app", async () => {
    window.location.hash = "#feedback";
    render(App);
    await screen.findByRole("heading", { name: /^Feedback$/ });
    expect(screen.getByRole("radio", { name: /report a bug/i }).checked).toBe(true);
  });

  it("opens the feedback form asking for a note from the guide link", async () => {
    window.location.hash = "#feedback/note";
    render(App);
    await screen.findByRole("heading", { name: /^Feedback$/ });
    expect(screen.getByRole("radio", { name: /tell me something/i }).checked).toBe(true);
  });

  it("keeps the page the form was opened from mounted behind it", async () => {
    // Reporting a bug should not reset the map (or the prompt) behind the form.
    window.location.hash = "#add-muap";
    render(App);
    await screen.findByText(/You have been sent a Muaps map/i);

    window.location.hash = "#feedback";
    await screen.findByRole("heading", { name: /^Feedback$/ });
    expect(screen.getByText(/You have been sent a Muaps map/i)).toBeTruthy();
  });

  it("returns to the page the form was opened from", async () => {
    window.location.hash = "#add-muap";
    render(App);
    await screen.findByText(/You have been sent a Muaps map/i);

    window.location.hash = "#feedback";
    await screen.findByRole("heading", { name: /^Feedback$/ });

    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    await vi.waitFor(() => expect(window.location.hash).toBe("#add-muap"));
    await vi.waitFor(() =>
      expect(screen.queryByRole("heading", { name: /^Feedback$/ })).toBe(null),
    );
    expect(screen.getByText(/You have been sent a Muaps map/i)).toBeTruthy();
  });
});

