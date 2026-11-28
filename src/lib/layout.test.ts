import { describe, expect, it } from 'vitest';
import { buildLayout, fitSize, toBBox } from './layout';

describe('toBBox', () => {
  it('matches the documented MOSS example (1024x1024 title box)', () => {
    // top-left y 96..224, x 128..896  ->  [-416, -384, -288, 384]
    const b = { x: 128 / 1024, y: 96 / 1024, w: (896 - 128) / 1024, h: (224 - 96) / 1024 };
    expect(toBBox(b, 1024, 1024)).toEqual([-416, -384, -288, 384]);
  });

  it('is yxyx on non-square canvases', () => {
    expect(toBBox({ x: 0, y: 0, w: 1, h: 1 }, 1280, 720)).toEqual([-360, -640, 360, 640]);
    expect(toBBox({ x: 0.5, y: 0.25, w: 0.25, h: 0.5 }, 800, 400)).toEqual([-100, 0, 100, 200]);
  });

  it('clamps boxes that leave the canvas', () => {
    expect(toBBox({ x: -0.2, y: 0.9, w: 0.5, h: 0.5 }, 100, 100)).toEqual([40, -50, 50, -20]);
  });
});

describe('buildLayout', () => {
  it('emits text only for text items and keeps MOSS keys', () => {
    const l = buildLayout(
      ' A poster ',
      [
        { x: 0, y: 0, w: 1, h: 0.2, prompt: 'bold headline', label: 'text', text: 'SALE' },
        { x: 0.2, y: 0.3, w: 0.6, h: 0.6, prompt: 'a sneaker', label: 'object', text: 'ignored' },
      ],
      1024,
      1024,
      ['poster'],
    );
    expect(l.summary).toEqual({ caption: 'A poster', meta: ['poster'] });
    expect(l.items[0]).toMatchObject({ label: 'text', text: 'SALE' });
    expect(l.items[1]).not.toHaveProperty('text');
    expect(l.bbox_coord_space).toBe('abs_centralized');
    expect(l.bbox_format).toBe('yxyx');
  });
});

describe('fitSize', () => {
  it('square ~1MP', () => expect(fitSize(1)).toEqual({ width: 1008, height: 1008 }));
  it('outputs multiples of 16 within range', () => {
    for (const a of [9 / 16, 4 / 5, 3 / 2, 16 / 9, 1 / 3, 3]) {
      const { width, height } = fitSize(a);
      expect(width % 16).toBe(0);
      expect(height % 16).toBe(0);
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(512);
      expect(Math.max(width, height)).toBeLessThanOrEqual(2048);
    }
  });
});
