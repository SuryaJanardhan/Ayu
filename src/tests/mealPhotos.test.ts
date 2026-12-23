import { afterEach, describe, expect, it, vi } from 'vitest';
import { combineMealPhotos } from '../utils/imageOptimizer';
afterEach(() => vi.unstubAllGlobals());
describe('Multiple photos for one meal', () => {
  it('keeps a single image unchanged and rejects an empty selection', async () => {
    expect(await combineMealPhotos(['photo-one'])).toBe('photo-one');
    await expect(combineMealPhotos([])).rejects.toThrow('Add a photo');
  });
  it('draws all selected photos into one image for a single vision request', async () => {
    const drawImage = vi.fn();
    const canvas = { width: 0, height: 0, getContext: () => ({ fillRect: vi.fn(), drawImage, fillStyle: '' }),
      toDataURL: vi.fn(() => 'data:image/jpeg;base64,combined') };
    vi.stubGlobal('document', { createElement: () => canvas });
    vi.stubGlobal('Image', class {
      width = 640; height = 480; onload?: () => void;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    });
    expect(await combineMealPhotos(['first-photo', 'second-photo'])).toBe('data:image/jpeg;base64,combined');
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect(canvas.width).toBe(1280);
    expect(canvas.height).toBe(640);
    expect(drawImage.mock.calls[1][1]).toBeGreaterThan(drawImage.mock.calls[0][1]);
  });
});
