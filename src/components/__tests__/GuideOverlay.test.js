import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/svelte";
import GuideOverlay from "../GuideOverlay.svelte";

describe("GuideOverlay", () => {
  it("renders the guide and closes from the close button", () => {
    const onclose = vi.fn();
    render(GuideOverlay, { props: { onclose } });

    expect(
      screen.getByRole("dialog", { name: /Getting the best from BYOM/ }),
    ).toBeTruthy();
    expect(screen.getByText(/Two points: place, scale and rotate/)).toBeTruthy();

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
});
