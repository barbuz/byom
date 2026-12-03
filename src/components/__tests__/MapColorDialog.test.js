import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import MapColorDialog from '../MapColorDialog.svelte';
import {
  DEFAULT_OVERLAY_COLOR,
  hexToHsl,
  spectrumOverlayColor,
} from '../../lib/overlayColor.js';

const BASE = hexToHsl(DEFAULT_OVERLAY_COLOR);
const spectrumColor = (hue) => spectrumOverlayColor(hue, BASE.s, BASE.l);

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
  return screen.getByLabelText('Color');
}

async function setHue(hue) {
  await fireEvent.input(spectrum(), { target: { value: String(hue) } });
}

describe('MapColorDialog', () => {
  it('renders a compact bottom sheet with only a Color slider and the actions', async () => {
    mount({ initialColor: '#047857' });

    expect(document.querySelector('.color-sheet')).toBeTruthy();
    expect(document.querySelectorAll('.color-spectrum')).toHaveLength(1);
    expect(screen.queryByText('Spectrum')).toBe(null);
    expect(document.querySelector('.color-chip')).toBe(null);
    expect(document.querySelector('.color-hex')).toBe(null);
    expect(document.activeElement).toBe(spectrum());

    await waitFor(() => expect(document.activeElement).toBe(spectrum()));
  });

  it('falls back to the default colour for an invalid initial value', async () => {
    const { onpreview } = mount({ initialColor: 'not-a-colour' });
    await waitFor(() => expect(onpreview).toHaveBeenCalledWith('#1d4ed8'));
  });

  it('previews every slider change without confirming', async () => {
    const { onpreview, onconfirm } = mount();

    await waitFor(() => expect(onpreview).toHaveBeenCalledWith('#1d4ed8'));
    await setHue(120);

    expect(onpreview).toHaveBeenLastCalledWith(spectrumColor(120));
    expect(onconfirm).not.toHaveBeenCalled();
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
