import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import MapColorDialog from '../MapColorDialog.svelte';

function mount(props = {}) {
  const onconfirm = vi.fn();
  const oncancel = vi.fn();
  const result = render(MapColorDialog, {
    props: { initialColor: '#1d4ed8', onconfirm, oncancel, ...props },
  });
  return { ...result, onconfirm, oncancel };
}

function colorInput() {
  return document.querySelector('input[type="color"]');
}

describe('MapColorDialog', () => {
  it('renders the title, presets and the current colour, and focuses the picker', () => {
    mount({ initialColor: '#047857' });

    expect(screen.getByRole('heading', { name: 'Map color' })).toBeTruthy();
    const green = screen.getByRole('button', { name: 'Green' });
    expect(green.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Blue' }).getAttribute('aria-pressed')).toBe('false');
    expect(colorInput().value).toBe('#047857');
    expect(document.activeElement).toBe(colorInput());
  });

  it('falls back to the default colour for an invalid initial value', () => {
    mount({ initialColor: 'not-a-colour' });
    expect(colorInput().value).toBe('#1d4ed8');
  });

  it('confirms a chosen preset', async () => {
    const { onconfirm } = mount();

    await fireEvent.click(screen.getByRole('button', { name: 'Red' }));
    expect(screen.getByRole('button', { name: 'Red' }).getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onconfirm).toHaveBeenCalledWith('#c81e1e');
  });

  it('confirms a custom colour', async () => {
    const { onconfirm } = mount();

    await fireEvent.input(colorInput(), { target: { value: '#123456' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onconfirm).toHaveBeenCalledWith('#123456');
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

    await fireEvent.click(document.querySelector('.color-dialog'));
    expect(oncancel).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole('dialog'));
    expect(oncancel).toHaveBeenCalledTimes(1);
  });
});
