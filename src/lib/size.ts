import { fitSize } from './layout';

export type AspectChoice = 'match' | 'style' | '1:1' | '4:5' | '3:4' | '2:3' | '9:16' | '16:9' | '3:2' | '4:3';

export const ASPECTS: { id: AspectChoice; label: string }[] = [
  { id: 'match', label: 'Match photo' },
  { id: 'style', label: 'Style default' },
  { id: '1:1', label: '1:1 square' },
  { id: '4:5', label: '4:5 portrait' },
  { id: '3:4', label: '3:4 portrait' },
  { id: '2:3', label: '2:3 portrait' },
  { id: '9:16', label: '9:16 story' },
  { id: '4:3', label: '4:3 landscape' },
  { id: '3:2', label: '3:2 landscape' },
  { id: '16:9', label: '16:9 wide' },
];

export const RESOLUTIONS = [0.5, 0.75, 1, 1.5, 2];

/** Width/height ratio for a choice. `style` falls back to the photo when there is no style aspect. */
export function aspectOf(choice: AspectChoice, photoAspect: number | null, styleAspect?: number): number {
  if (choice === 'style') return styleAspect ?? photoAspect ?? 1;
  if (choice === 'match') return photoAspect ?? styleAspect ?? 1;
  const [w, h] = choice.split(':').map(Number);
  return w / h;
}

export function outputSize(choice: AspectChoice, megapixels: number, photoAspect: number | null, styleAspect?: number) {
  return fitSize(aspectOf(choice, photoAspect, styleAspect), megapixels);
}
