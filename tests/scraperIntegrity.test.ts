import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

describe('Original musicmu-scrape.js Integrity', () => {
  it('loads musicmu-scrape.js without breaking creator header hash check', () => {
    const scraper = require('../musicmu-scrape.js') as Record<string, unknown>;
    const expectedFunctions = [
      'apiRequest',
      'search',
      'suggest',
      'trending',
      'ythome',
      'audio',
      'track',
      'radio',
      'lyrics',
      'translate',
      'ytsearch',
      'ytart',
      'ytlist',
    ];

    for (const fn of expectedFunctions) {
      expect(typeof scraper[fn]).toBe('function');
    }
  });
});
