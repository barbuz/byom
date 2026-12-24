// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { pageTitle } from './pageTitle.js';

describe('pageTitle', () => {
  it('titles the routes that are not the app itself', () => {
    expect(pageTitle('about')).toBe('About — Muaps');
    expect(pageTitle('demo')).toBe('How Muaps works — Muaps');
    expect(pageTitle('add-muap')).toBe('Open a map you were sent — Muaps');
    expect(pageTitle('feedback')).toBe('Feedback — Muaps');
  });

  it('keeps the app title for the list and the viewer', () => {
    expect(pageTitle('list')).toBe('Muaps — Maps usually are paper sheets');
    expect(pageTitle('viewer')).toBe('Muaps — Maps usually are paper sheets');
    expect(pageTitle(undefined)).toBe('Muaps — Maps usually are paper sheets');
  });
});
