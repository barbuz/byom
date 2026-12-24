import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/svelte";
import GuideOverlay from "../GuideOverlay.svelte";

describe("GuideOverlay", () => {
  it("renders the guide and closes from the close button", () => {
    const onclose = vi.fn();
    render(GuideOverlay, { props: { onclose } });

    expect(
      screen.getByRole("dialog", { name: /Getting the best from Muaps/ }),
    ).toBeTruthy();
    expect(screen.getByText(/Two points: place, scale and rotate/)).toBeTruthy();
    expect(screen.getByText(/Points mode and view mode/)).toBeTruthy();
    expect(screen.getByText(/Grounding a point on the online map/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Close guide/ }));
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape and on a backdrop click", () => {
    const onclose = vi.fn();
    const { container } = render(GuideOverlay, { props: { onclose } });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onclose).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector(".guide-backdrop"));
    expect(onclose).toHaveBeenCalledTimes(2);
  });

  it("points at the about page for the full network list", () => {
    // The guide used to claim "nothing is uploaded" on its own, which read as a
    // contradiction of the about page's list of requests. One claim, one place.
    render(GuideOverlay, { props: { onclose: vi.fn() } });
    const link = screen.getByRole("link", { name: /about page/i });
    expect(link.getAttribute("href")).toBe("#about");
  });

  it("offers the tutorial only when asked", () => {
    const { unmount } = render(GuideOverlay, {
      props: { onclose: vi.fn(), showTutorial: true },
    });
    const link = screen.getByRole("link", { name: /short tutorial/i });
    expect(link.getAttribute("href")).toBe("#demo");

    unmount();
    render(GuideOverlay, { props: { onclose: vi.fn() } });
    expect(screen.queryByRole("link", { name: /short tutorial/i })).toBeNull();
  });
});
