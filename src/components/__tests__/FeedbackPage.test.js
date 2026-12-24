import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import FeedbackPage from '../../components/FeedbackPage.svelte';
import {
  attachFeedbackLog,
  clearFeedbackAttachment,
  getFeedbackAttachment,
} from '../../lib/feedback.js';

const snapshot = {
  version: '2026.12.59',
  demo: false,
  standalone: true,
  position: { latitude: 51.507351, longitude: -0.127758, accuracy: 12 },
  transformType: null,
  referencePoints: [],
  imageWidth: 800,
  imageHeight: 600,
  canvasWidth: 390,
  canvasHeight: 844,
  scale: 1,
  translateX: 0,
  translateY: 0,
  rotationDeg: 0,
};

const okFetch = () => vi.fn(async () => ({ ok: true, json: async () => ({ success: true }) }));

function renderPage(props = {}) {
  const onclose = vi.fn();
  const result = render(FeedbackPage, { kind: 'bug', onclose, ...props });
  return { onclose, ...result };
}

function writeReport(text = 'the pin landed in the sea') {
  fireEvent.input(screen.getByLabelText(/what happened/i), { target: { value: text } });
}

afterEach(() => {
  clearFeedbackAttachment();
  vi.unstubAllGlobals();
  delete navigator.clipboard;
});

describe('FeedbackPage', () => {
  it('opens as a bug report with the prepared log in full', async () => {
    await attachFeedbackLog(snapshot);
    renderPage();

    expect(screen.getByRole('radio', { name: /report a bug/i }).checked).toBe(true);
    expect(screen.getByText(/Muaps — diagnostic log/)).toBeTruthy();
    expect(screen.getByText(/GPS fix: 51\.507351, -0\.127758/)).toBeTruthy();

    const download = screen.getByRole('link', { name: /download/i });
    expect(download.getAttribute('href')).toMatch(/^blob:/);
    expect(download.getAttribute('download')).toMatch(/^muaps-diagnostic-log-\d{4}-\d{2}-\d{2}\.txt$/);
  });

  it('opens as a note from the guide, with no log attached', () => {
    renderPage({ kind: 'note' });

    expect(screen.getByRole('radio', { name: /tell me something/i }).checked).toBe(true);
    expect(screen.queryByText(/attached/i)).toBe(null);
    expect(screen.queryByRole('link', { name: /download/i })).toBe(null);
  });

  it('will not send an empty report', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /send it/i }).disabled).toBe(true);
  });

  it('sends the report and the log through Web3Forms', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    await attachFeedbackLog(snapshot);
    renderPage();

    writeReport();
    fireEvent.input(screen.getByLabelText(/email/i), { target: { value: 'me@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /send it/i }));

    await screen.findByText(/Sent\. Thank you\./);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.subject).toBe('Muaps bug report');
    expect(body.email).toBe('me@example.com');
    expect(body.message).toContain('the pin landed in the sea');
    expect(body.message).toContain('app: Muaps');
    expect(body.message).toContain('browser: ');
    expect(body.message).toContain('--- diagnostic log (muaps 2026.12.59) ---');
    expect(body.message).toContain('GPS fix: 51.507351, -0.127758');
    // The log was handed over in memory, and is gone once it has been sent.
    expect(getFeedbackAttachment()).toBe(null);
  });

  it('leaves the log out when the reader unticks it', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    await attachFeedbackLog(snapshot);
    renderPage();

    writeReport();
    fireEvent.click(screen.getByLabelText(/send the log with it/i));
    fireEvent.click(screen.getByRole('button', { name: /send it/i }));

    await screen.findByText(/Sent\. Thank you\./);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.message).not.toContain('diagnostic log');
    expect(body.message).toContain('the pin landed in the sea');
  });

  it('shows the service refusing the report instead of claiming it went', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => ({ success: false, message: 'Invalid access key' }),
      })),
    );
    renderPage();

    writeReport();
    fireEvent.click(screen.getByRole('button', { name: /send it/i }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Invalid access key');
    expect(screen.queryByText(/Sent\. Thank you\./)).toBe(null);
  });

  it('copies the report instead of sending it', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPage();

    writeReport('a copy of the report');
    fireEvent.click(screen.getByRole('button', { name: /copy instead/i }));

    await waitFor(() => expect(screen.getByRole('button', { name: /copied/i })).toBeTruthy());
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toContain('a copy of the report');
  });

  it('selects the report when the clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
      configurable: true,
    });
    renderPage();

    writeReport('select me');
    fireEvent.click(screen.getByRole('button', { name: /copy instead/i }));

    await screen.findByText(/couldn't reach the clipboard/i);
    const fallback = document.querySelector('.feedback-copy-fallback textarea');
    expect(fallback.value).toContain('select me');
    expect(document.activeElement).toBe(fallback);
  });

  it('accepts a filled honeypot quietly and sends nothing', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    writeReport();
    fireEvent.input(document.querySelector('#feedback-website'), { target: { value: 'spam' } });
    fireEvent.click(screen.getByRole('button', { name: /send it/i }));

    await screen.findByText(/Sent\. Thank you\./);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops the log from the message when the kind becomes a note', async () => {
    await attachFeedbackLog(snapshot);
    renderPage();

    fireEvent.click(screen.getByRole('radio', { name: /tell me something/i }));
    expect(screen.queryByText(/Muaps — diagnostic log/)).toBe(null);
    expect(screen.queryByRole('link', { name: /download/i })).toBe(null);
  });

  it('closes on Escape, on Back and forgets the pending log', async () => {
    await attachFeedbackLog(snapshot);
    const { onclose } = renderPage();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledOnce();
    expect(getFeedbackAttachment()).toBe(null);
  });

  it('closes from the Back button', () => {
    const { onclose } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    expect(onclose).toHaveBeenCalledOnce();
  });
});
