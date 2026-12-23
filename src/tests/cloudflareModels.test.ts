import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkCloudflareModel } from '../utils/cloudflareAi';

const config = { accountId: 'test-account', apiToken: 'test-token',
  visionModel: '@cf/meta/llama-3.2-11b-vision-instruct', textModel: '@cf/meta/llama-3.1-8b-instruct-fast' };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('Model checks', () => {
  it('checks the configured vision endpoint with an image and surfaces the license blocker', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect() {} }),
      toDataURL: () => 'data:image/png;base64,test' }) });
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 403,
      text: async () => JSON.stringify({ errors: [{ message: 'Model Agreement: submit agree' }] }) });
    vi.stubGlobal('fetch', fetch);
    const result = checkCloudflareModel(config, true);
    const assertion = expect(result).rejects.toThrow('HTTP 403: Model Agreement');
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetch.mock.calls[0][0]).toContain(`/ai/run/${config.visionModel}`);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.messages[0].content[1].type).toBe('image_url');
    expect(body.prompt).toBeUndefined();
  });
});
