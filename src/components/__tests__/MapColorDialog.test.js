import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import MapColorDialog from '../MapColorDialog.svelte';

function mount(props = {}) {
  const onpreview = vi.fn();
  const onconfirm = vi.fn();
  const oncancel = vi.fn();
  const result = render(MapColorDialog, {
    props: { initialColor: '#1d4ed8', onpreview, onconfirm, oncancel, ...props },
  });
  return { ...result, onpreview, onconfirm, oncancel };
}

function sliders() {
  return {
    hue: screen.getByLabelText('Hue'),
    saturation: screen.getByLabelText('Saturation'),
    lightness: screen.getByLabelText('Lightness'),
  };
}

async function setColor({ hue, saturation, lightness }) {
  const inputs = sliders();
  if (hue !== undefined) await fireEvent.input(inputs.hue, { target: { value: String(hue) } });
  if (saturation !== undefined) await fireEvent.input(inputs.saturation, { target: { value: String(saturation) } });
  if (lightness !== undefined) await fireEvent.input(inputs.lightness, { target: { value: String(lightness) } });
}

describe('MapColorDialog', () => {
  it('renders a compact bottom sheet with the current colour and focuses the hue slider', async () => {
    mount({ initialColor: '#047857' });

    expect(screen.getByRole('heading', { name: 'Map color' })).toBeTruthy();
    expect(document.querySelector('.color-sheet')).toBeTruthy();
    expect(document.querySelector('.color-hex').textContent).toBe('#047857');
    expect(document.querySelector('.color-chip').style.color).toBe('rgb(255, 255, 255)');
    expect(document.activeElement).toBe(sliders().hue);

    await waitFor(() => expect(document.querySelector('.color-hex').textContent).toBe('#047857'));
  });

  it('falls back to the default colour for an invalid initial value', () => {
    mount({ initialColor: 'not-a-colour' });
    expect(document.querySelector('.color-hex').textContent).toBe('#1d4ed8');
  });

  it('previews every slider change without confirming', async () => {
    const { onpreview, onconfirm } = mount();

    await waitFor(() => expect(onpreview).toHaveBeenCalledWith('#1d4ed8'));
    await setColor({ hue: 120, saturation: 100, lightness: 50 });

    expect(onpreview).toHaveBeenLastCalledWith('#00ff00');
    expect(onconfirm).not.toHaveBeenCalled();
    expect(document.querySelector('.color-hex').textContent).toBe('#00ff00');
  });

  it('turns the sample flag number dark for a very light colour', async () => {
    mount();

    await setColor({ saturation: 0, lightness: 100 });

    const chip = document.querySelector('.color-chip');
    expect(chip.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(chip.style.color).toBe('rgb(17, 24, 39)');
  });

  it('confirms the selected colour', async () => {
    const { onconfirm } = mount();

    await setColor({ hue: 240, saturation: 100, lightness: 50 });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onconfirm).toHaveBeenCalledWith('#0000ff');
  });

  it('cancels from the button', async () => {
    const { oncancel } = mount();

    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(oncancel).toHaveBeenCalledTimes(1);
  });

  it('cancels on Escape', async () => {
    const { oncancel } = mount();

    await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(oncancel).toHaveBeenCalledTimes(1);
  });

  it('cancels on a backdrop click but not on a click inside', async () => {
    const { oncancel } = mount();

    await fireEvent.click(document.querySelector('.color-sheet'));
    expect(oncancel).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole('dialog'));
    expect(oncancel).toHaveBeenCalledTimes(1);
  });
});
