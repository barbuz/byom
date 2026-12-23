import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/svelte';
import InstallPrompt from '../InstallPrompt.svelte';

const installMocks = vi.hoisted(() => ({
  initInstallPrompt: vi.fn(),
  getInstallState: vi.fn(),
  subscribeInstall: vi.fn(),
  promptInstall: vi.fn(),
  dismissInstall: vi.fn(),
}));

vi.mock('../../lib/install.js', () => installMocks);

let state;
let listener;

beforeEach(() => {
  vi.clearAllMocks();
  state = { canPrompt: false, isIos: false, standalone: false, dismissed: false };
  listener = null;

  installMocks.getInstallState.mockImplementation(() => ({ ...state }));
  installMocks.subscribeInstall.mockImplementation((fn) => {
    listener = fn;
    return () => {};
  });
  installMocks.promptInstall.mockResolvedValue('accepted');
  installMocks.dismissInstall.mockImplementation(() => {
    state = { ...state, dismissed: true };
    listener?.();
  });
});

describe('InstallPrompt', () => {
  it('offers Install when Chromium can prompt', async () => {
    state.canPrompt = true;
    render(InstallPrompt);

    expect(screen.getByRole('region', { name: 'Install Muaps' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    expect(installMocks.promptInstall).toHaveBeenCalled();
  });

  it('shows Add to Home Screen instructions on iOS', () => {
    state.isIos = true;
    render(InstallPrompt);

    expect(screen.getByText(/Add to Home Screen/)).toBeTruthy();
    // The reason, not just the steps: Safari evicts storage for sites that are
    // not on the home screen, so installing is what keeps the maps.
    expect(screen.getByText(/keep your saved maps/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
  });

  it('stays hidden when dismissed, installed, or not installable', () => {
    state.dismissed = true;
    const { unmount } = render(InstallPrompt);
    expect(screen.queryByRole('region', { name: 'Install Muaps' })).toBeNull();
    unmount();

    state = { canPrompt: true, isIos: false, standalone: true, dismissed: false };
    const second = render(InstallPrompt);
    expect(screen.queryByRole('region', { name: 'Install Muaps' })).toBeNull();
    second.unmount();

    state = { canPrompt: false, isIos: false, standalone: false, dismissed: false };
    render(InstallPrompt);
    expect(screen.queryByRole('region', { name: 'Install Muaps' })).toBeNull();
  });

  it('hides after the user dismisses it', async () => {
    state.canPrompt = true;
    render(InstallPrompt);

    await fireEvent.click(screen.getByRole('button', { name: 'Dismiss install prompt' }));
    expect(installMocks.dismissInstall).toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Install Muaps' })).toBeNull();
  });
});
