import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import MapColorDialog from '../MapColorDialog.svelte';
import {
  DEFAULT_OVERLAY_COLOR,
  hexToHsl,
  hslToHex,
} from '../../lib/overlayColor.js';

const BASE = hexToHsl(DEFAULT_OVERLAY_COLOR);
const spectrumColor = (hue) => hslToHex(hue, BASE.s, BASE.l);

function mount(props = {}) {
  const onpreview = vi.fn();
  const onconfirm = vi.fn();
  const oncancel = vi.fn();
  const result = render(MapColorDialog, {
    props: { initialColor: '#1d4ed8', onpreview, onconfirm, oncancel, ...props },
  });
  return { ...result, onpreview, onconfirm, oncancel };
}

function spectrum() {
  return screen.getByLabelText('Spectrum');
}

async function setHue(hue) {
  await fireEvent.input(spectrum(), { target: { value: String(hue) } });
}

describe('MapColorDialog', () => {
  it('renders a compact bottom sheet with one spectrum slider and the current colour', async () => {
    mount({ initialColor: '#047857' });

    expect(screen.getByRole('heading', { name: 'Map color' })).toBeTruthy();
    expect(document.querySelector('.color-sheet')).toBeTruthy();
    expect(document.querySelectorAll('.color-spectrum')).toHaveLength(1);
    expect(document.querySelector('.color-hex').textContent).toBe('#047857');
    expect(document.querySelector('.color-chip').style.color).toBe('rgb(255, 255, 255)');
    expect(document.activeElement).toBe(spectrum());

    await waitFor(() => expect(document.querySelector('.color-hex').textContent).toBe('#047857'));
  });

  it('falls back to the default colour for an invalid initial value', () => {
    mount({ initialColor: 'not-a-colour' });
    expect(document.querySelector('.color-hex').textContent).toBe('#1d4ed8');
  });

  it('previews every spectrum change without confirming', async () => {
    const { onpreview, onconfirm } = mount();

    await waitFor(() => expect(onpreview).toHaveBeenCalledWith('#1d4ed8'));
    await setHue(120);

    const expected = spectrumColor(120);
    expect(onpreview).toHaveBeenLastCalledWith(expected);
    expect(onconfirm).not.toHaveBeenCalled();
    expect(document.querySelector('.color-hex').textContent).toBe(expected);
  });

  it('turns the sample flag number dark for a light part of the spectrum', async () => {
    mount();
    await setHue(60);

    const expected = spectrumColor(60);
    const chip = document.querySelector('.color-chip');
    expect(document.querySelector('.color-hex').textContent).toBe(expected);
    expect(chip.style.color).toBe('rgb(17, 24, 39)');
  });

  it('confirms the selected colour', async () => {
    const { onconfirm } = mount();

    await setHue(240);
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onconfirm).toHaveBeenCalledWith(spectrumColor(240));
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
