import { it, expect } from 'vitest';
import { cityPrompt } from '../engine/modelContext';
import { toOpenAiTools } from '../engine/toolRegistry';
it('freezes prompt and wire at 4ca9029', async () => {
  const hash = async (value: string) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
  expect(await hash(cityPrompt())).toBe('3e5c26682449fbd9c253613edb6bd20a010eeb7dbf3b70c000754445ad3b387d');
  for (const version of ['v1.0', 'v1.1'] as const) {
    const tools = toOpenAiTools(version);
    expect(tools).toHaveLength(14);
    expect(await hash(JSON.stringify(tools))).toBe(
      '9971a75c37b29078780fb636cbfd21c5bd99f1f310245580c709f1e3182f8170',
    );
  }
});
