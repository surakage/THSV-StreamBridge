import { readFileSync } from 'node:fs';
import { writeJsonAtomic } from './atomic-state.js';
import { DEFAULT_OVERLAY_OUTPUT_MODE, hasOverlayChatFallback, isOverlayOutputMode, overlayChatFallbacks, type OverlayOutputMode } from '../core/overlay-chat-fallback.js';

/** The creator's "Overlay / Chat / Both / Auto" choice for each extension that can say its overlay result in chat. */
export class OverlayOutputStore {
  private readonly modes = new Map<string, OverlayOutputMode>();

  public constructor(private readonly path: string) {
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [moduleId, mode] of Object.entries(raw as Record<string, unknown>)) if (hasOverlayChatFallback(moduleId) && isOverlayOutputMode(mode)) this.modes.set(moduleId, mode);
      }
    } catch { /* No saved choices yet: every extension uses Auto. */ }
  }

  public mode(moduleId: string): OverlayOutputMode { return this.modes.get(moduleId) ?? DEFAULT_OVERLAY_OUTPUT_MODE; }

  public list(): readonly { readonly moduleId: string; readonly sends: string; readonly mode: OverlayOutputMode }[] {
    return overlayChatFallbacks().map((entry) => ({ ...entry, mode: this.mode(entry.moduleId) }));
  }

  public async set(moduleId: string, mode: unknown): Promise<OverlayOutputMode> {
    if (!hasOverlayChatFallback(moduleId)) throw new Error('That extension has no overlay result to send to chat.');
    if (!isOverlayOutputMode(mode)) throw new Error('Pick Auto, Overlay, Chat or Both.');
    this.modes.set(moduleId, mode);
    await writeJsonAtomic(this.path, Object.fromEntries(this.modes));
    return mode;
  }
}
