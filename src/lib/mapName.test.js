import { describe, it, expect } from 'vitest';
import { deriveMapName } from './mapName.js';

const NOV_2023 = new Date(2023, 10, 14);

describe('deriveMapName', () => {
  it('strips the extension and turns separators into spaces', () => {
    expect(deriveMapName('harbour_walk.png')).toBe('Harbour walk');
    expect(deriveMapName('Lake-District.jpg')).toBe('Lake District');
    expect(deriveMapName('Map.of.Rome.png')).toBe('Map of Rome');
  });

  it('recognises camera timestamp names', () => {
    expect(deriveMapName('IMG_20231114_123456.jpg')).toBe('14 Nov 2023');
    expect(deriveMapName('PXL_20231114_123456789.png')).toBe('14 Nov 2023');
  });

  it('falls back to the file date for a bare camera code', () => {
    expect(deriveMapName('DSC_0042.JPG', { fallbackDate: NOV_2023 })).toBe('Map · 14 Nov 2023');
    expect(deriveMapName('IMG_4821.jpg', { fallbackDate: NOV_2023 })).toBe('Map · 14 Nov 2023');
  });

  it('keeps the kind word for dated screenshots', () => {
    expect(deriveMapName('Screenshot 2024-01-05 at 10.11.12.png')).toBe('Screenshot · 5 Jan 2024');
    expect(deriveMapName('Screenshot_2024-01-05-10-11-12.png')).toBe('Screenshot · 5 Jan 2024');
  });

  it('cleans WhatsApp image names', () => {
    expect(deriveMapName('WhatsApp Image 2023-11-14 at 10.11.12.jpeg'))
      .toBe('WhatsApp Image · 14 Nov 2023');
  });

  it('keeps the words that accompany a date', () => {
    expect(deriveMapName('Holiday 2023-11-14.jpg')).toBe('Holiday · 14 Nov 2023');
  });

  it('formats a compact date', () => {
    expect(deriveMapName('20231114.jpg')).toBe('14 Nov 2023');
  });

  it('keeps the PDF page suffix', () => {
    expect(deriveMapName('atlas.pdf (page 3/5)')).toBe('Atlas (page 3/5)');
    expect(deriveMapName('IMG_4821.pdf (page 2/4)', { fallbackDate: NOV_2023 }))
      .toBe('Map · 14 Nov 2023 (page 2/4)');
  });

  it('falls back to the file date when the name carries no meaning', () => {
    expect(deriveMapName('12345678.jpg', { fallbackDate: NOV_2023 })).toBe('Map · 14 Nov 2023');
    expect(deriveMapName('untitled.png', { fallbackDate: NOV_2023 })).toBe('Map · 14 Nov 2023');
    expect(deriveMapName('Screenshot.png', { fallbackDate: NOV_2023 })).toBe('Map · 14 Nov 2023');
  });

  it('falls back to "Untitled map" without a usable date', () => {
    expect(deriveMapName('IMG_4821.jpg')).toBe('Untitled map');
    expect(deriveMapName('IMG_4821.jpg', { fallbackDate: 'not a date' })).toBe('Untitled map');
    expect(deriveMapName('IMG_4821.jpg', { fallbackDate: 0 })).toBe('Untitled map');
    expect(deriveMapName('')).toBe('Untitled map');
    expect(deriveMapName('   ')).toBe('Untitled map');
    expect(deriveMapName(null)).toBe('Untitled map');
  });

  it('ignores a directory and keeps a meaningful name', () => {
    expect(deriveMapName('/tmp/Photos/Downtown.png')).toBe('Downtown');
    expect(deriveMapName('C:\\maps\\Old town.jpg')).toBe('Old town');
    expect(deriveMapName('my map.png')).toBe('My map');
    expect(deriveMapName('iOS Map.png')).toBe('iOS Map');
  });

  it('does not use the fallback date when the name is meaningful', () => {
    expect(deriveMapName('Harbour.png', { fallbackDate: NOV_2023 })).toBe('Harbour');
  });

  it('prettifies scan numbering', () => {
    expect(deriveMapName('scan0001.jpg')).toBe('Scan 1');
  });

  it('rejects an impossible date and falls back', () => {
    expect(deriveMapName('2023-13-45.jpg', { fallbackDate: NOV_2023 })).toBe('Map · 14 Nov 2023');
  });

  it('caps very long names', () => {
    expect(deriveMapName(`${'a'.repeat(120)}.png`)).toHaveLength(80);
  });

  it('takes the words and the date format from the caller', () => {
    const labels = {
      untitled: 'Unbenannte Karte',
      formatDate: () => '14. Nov. 2023',
      withDate: (dateText) => `Karte · ${dateText}`,
    };
    expect(deriveMapName('IMG_4821.jpg', { ...labels, fallbackDate: NOV_2023 })).toBe(
      'Karte · 14. Nov. 2023',
    );
    expect(deriveMapName('Holiday 2023-11-14.jpg', labels)).toBe('Holiday · 14. Nov. 2023');
    expect(deriveMapName('IMG_4821.jpg', { untitled: labels.untitled })).toBe('Unbenannte Karte');
  });
});
