import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import PointSheet from '../PointSheet.svelte';

const FIX = { latitude: 40.7128, longitude: -74.006, accuracy: 8 };
const POINT = { id: 7, u: 0.25, v: 0.75, lat: 41.123456, lon: -72.654321, accuracy: 12 };

function renderSheet(props = {}) {
  return render(PointSheet, {
    props: {
      position: FIX,
      gpsState: 'granted',
      pointNumber: 3,
      ...props,
    },
  });
}

function renderEdit(props = {}) {
  return renderSheet({ mode: 'edit', point: POINT, ...props });
}

describe('PointSheet', () => {
  it('shows the live fix, its accuracy and the point number', () => {
    renderSheet();

    expect(screen.getByText('40.712800')).toBeTruthy();
    expect(screen.getByText('-74.006000')).toBeTruthy();
    expect(screen.getByText('±8 m')).toBeTruthy();
    expect(screen.getByText('Good')).toBeTruthy();
    expect(screen.getByText('Point 3')).toBeTruthy();
    expect(screen.getByText('Add reference point')).toBeTruthy();
    expect(screen.getByText('Your location')).toBeTruthy();
  });

  it('puts the accuracy meter on the coordinates line', () => {
    renderSheet();

    const fix = document.querySelector('.point-sheet-fix');
    expect(fix.querySelector('.point-sheet-coords')).toBeTruthy();
    expect(fix.querySelector('.accuracy-row')).toBeTruthy();
  });

  it('colours a coarse fix as poor and caps the bar', () => {
    renderSheet({ position: { ...FIX, accuracy: 120 } });

    expect(screen.getByText('±120 m')).toBeTruthy();
    expect(screen.getByText('Poor')).toBeTruthy();
    const fill = document.querySelector('.accuracy-fill');
    expect(fill.style.width).toBe('100%');
    expect(fill.classList.contains('poor')).toBe(true);
  });

  it('says the accuracy is unknown when the browser omits it', () => {
    renderSheet({ position: { ...FIX, accuracy: null } });

    expect(screen.getByText('Accuracy unknown', { selector: '.accuracy-value' })).toBeTruthy();
    expect(screen.getByText('Accuracy unknown', { selector: '.accuracy-label' })).toBeTruthy();
  });

  it('enables I am here only with a fix', async () => {
    const onhere = vi.fn();
    const { unmount } = renderSheet({ position: null, gpsState: 'waiting', onhere });

    const button = screen.getByRole('button', { name: "I'm here" });
    expect(button.disabled).toBe(true);
    expect(screen.getByText('Locating…')).toBeTruthy();

    unmount();

    renderSheet({ onhere });
    const enabled = screen.getByRole('button', { name: "I'm here" });
    expect(enabled.disabled).toBe(false);
    await fireEvent.click(enabled);
    expect(onhere).toHaveBeenCalledOnce();
  });

  it('offers the two other methods side by side', async () => {
    const onmap = vi.fn();
    const onmanual = vi.fn();
    renderSheet({ onmap, onmanual });

    await fireEvent.click(screen.getByRole('button', { name: 'Use online map' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));

    expect(onmap).toHaveBeenCalledOnce();
    expect(onmanual).toHaveBeenCalledOnce();
  });

  it('hides the other methods when the demo needs GPS only', () => {
    renderSheet({ showMethods: false });

    expect(screen.queryByRole('button', { name: 'Use online map' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enter coordinates' })).toBeNull();
  });

  it('explains a denied fix and offers a retry', async () => {
    const onretry = vi.fn();
    renderSheet({ position: null, gpsState: 'denied', error: 'GPS error: denied', onretry });

    expect(screen.getByText('GPS error: denied')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(onretry).toHaveBeenCalledOnce();
  });

  it('keeps the last fix visible when the watch errors', () => {
    renderSheet({ error: 'GPS error: timeout' });

    expect(screen.getByText(/showing the last known location/)).toBeTruthy();
    expect(screen.getByText('40.712800')).toBeTruthy();
  });

  it('shows a fit error without closing', () => {
    renderSheet({ actionError: 'Cannot add this point: duplicate coordinates' });

    expect(screen.getByRole('alert').textContent).toContain('duplicate coordinates');
  });

  it('closes on a backdrop tap and on Escape', async () => {
    const onclose = vi.fn();
    renderSheet({ onclose });

    const backdrop = document.querySelector('.point-sheet-backdrop');
    await fireEvent.click(backdrop);
    expect(onclose).toHaveBeenCalledOnce();

    await fireEvent.keyDown(backdrop, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledTimes(2);
  });

  it('does not close when the sheet itself is clicked', async () => {
    const onclose = vi.fn();
    renderSheet({ onclose });

    await fireEvent.click(document.querySelector('.point-sheet'));
    expect(onclose).not.toHaveBeenCalled();
  });

  describe('edit mode', () => {
    it('shows both the point and the live fix', () => {
      renderEdit();

      expect(screen.getByText('Edit reference point')).toBeTruthy();
      expect(screen.getByText('Point 3')).toBeTruthy();
      expect(screen.getByText('This point')).toBeTruthy();
      expect(screen.getByText('Your location')).toBeTruthy();

      const rows = document.querySelectorAll('.point-sheet-fix');
      expect(rows).toHaveLength(2);
      expect(rows[0].textContent).toContain('41.123456');
      expect(rows[0].textContent).toContain('-72.654321');
      expect(rows[0].textContent).toContain('±12 m');
      expect(rows[1].textContent).toContain('40.712800');
    });

    it('omits the accuracy line for a manual or OSM point', () => {
      renderEdit({ point: { ...POINT, accuracy: null } });

      const rows = document.querySelectorAll('.point-sheet-fix');
      expect(rows[0].textContent).toContain('41.123456');
      expect(rows[0].querySelector('.accuracy-row')).toBeNull();
      expect(rows[1].querySelector('.accuracy-row')).toBeTruthy();
    });

    it('makes Move on image the primary action', async () => {
      const onmove = vi.fn();
      renderEdit({ onmove });

      const primary = document.querySelector('.point-sheet-primary');
      expect(primary.textContent).toContain('Move on image');
      expect(primary.disabled).toBe(false);
      await fireEvent.click(primary);
      expect(onmove).toHaveBeenCalledOnce();
    });

    it('offers all three ground-position methods', async () => {
      const onmap = vi.fn();
      const onmanual = vi.fn();
      const onhere = vi.fn();
      renderEdit({ onmap, onmanual, onhere });

      const secondary = document.querySelector('.point-sheet-secondary');
      expect(secondary.classList.contains('point-sheet-secondary--three')).toBe(true);

      await fireEvent.click(screen.getByRole('button', { name: 'Use online map' }));
      await fireEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));
      // The primary action is Move on image, so the only "I'm here" is the
      // secondary one.
      await fireEvent.click(screen.getByRole('button', { name: "I'm here" }));

      expect(onmap).toHaveBeenCalledOnce();
      expect(onmanual).toHaveBeenCalledOnce();
      expect(onhere).toHaveBeenCalledOnce();
    });

    it('disables the secondary I am here without a fix', () => {
      renderEdit({ position: null, gpsState: 'waiting' });

      expect(screen.getByRole('button', { name: "I'm here" }).disabled).toBe(true);
    });

    it('deletes the point from the footer', async () => {
      const ondelete = vi.fn();
      renderEdit({ ondelete });

      await fireEvent.click(screen.getByRole('button', { name: /Delete point/ }));
      expect(ondelete).toHaveBeenCalledOnce();
    });

    it('does not offer Delete while adding', () => {
      renderSheet();

      expect(screen.queryByRole('button', { name: /Delete point/ })).toBeNull();
    });
  });
});
