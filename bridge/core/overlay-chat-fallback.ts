/**
 * Overlay results in chat.
 *
 * Several extensions show their result on an overlay page (a greeting bubble, a caption card, a hydration
 * reminder). A creator who does not add that page to their scenes still wants the feedback, so the host can
 * post the same result as a chat message instead. Each extension below names the overlay topics that carry a
 * result worth saying in chat and how to word it. Extensions that already say the same thing in chat, and
 * overlays that only draw something (clocks, timers, bars, sounds), are not listed: they need no change.
 *
 * The creator picks, per extension:
 * - auto: overlay when one of its pages is open, otherwise chat (the default);
 * - overlay: overlay only;
 * - chat: chat only, the overlay is not sent;
 * - both: overlay and chat.
 */

export const OVERLAY_OUTPUT_MODES = ['auto', 'overlay', 'chat', 'both'] as const;
export type OverlayOutputMode = typeof OVERLAY_OUTPUT_MODES[number];
export const DEFAULT_OVERLAY_OUTPUT_MODE: OverlayOutputMode = 'auto';

export function isOverlayOutputMode(value: unknown): value is OverlayOutputMode {
  return typeof value === 'string' && (OVERLAY_OUTPUT_MODES as readonly string[]).includes(value);
}

type Payload = Readonly<Record<string, unknown>>;
type Settings = Readonly<Record<string, unknown>>;

interface ChatFallback {
  /** Short plain description for the wizard: what goes to chat. */
  readonly sends: string;
  /** Overlay topic suffixes (after "<moduleId>.") that carry a result. */
  readonly topics: readonly string[];
  readonly format: (payload: Payload, settings: Settings) => string | undefined;
}

const MAXIMUM_MESSAGE = 450;

function text(value: unknown, maximum = MAXIMUM_MESSAGE): string {
  if (typeof value !== 'string') return '';
  return Array.from(value.replace(/[\p{Cc}]+/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, maximum).join('');
}

function joined(...parts: readonly string[]): string | undefined {
  const message = parts.map((part) => part.trim()).filter((part) => part !== '').join(' - ');
  return message === '' ? undefined : text(message);
}

/** A card with a title and a line of text, the shape most extension cards share. */
function titleAndText(payload: Payload): string | undefined {
  const title = text(payload['title'], 120) || text(payload['headline'], 120);
  const body = text(payload['text']) || text(payload['subtitle'], 200);
  return joined(title, body);
}

const FALLBACKS: Readonly<Record<string, ChatFallback>> = Object.freeze({
  'thsv.accessibility-captions': {
    sends: 'Each caption card as a chat message.',
    topics: ['card.show'],
    format: titleAndText,
  },
  'thsv.chatter-greeting': {
    sends: 'The welcome for each new or returning chatter.',
    topics: ['greeting.show'],
    format: (payload) => text(payload['greeting']) || undefined,
  },
  'thsv.chat-first': {
    sends: 'Who was first in chat on each platform, when its own chat message is off.',
    topics: ['firsts.update'],
    format: (payload, settings) => {
      // The extension already posts its own message when this is on.
      if (settings['chatMessage'] !== false) return undefined;
      const latest = text(payload['latest'], 20);
      const entries = Array.isArray(payload['entries']) ? payload['entries'] as readonly Record<string, unknown>[] : [];
      const entry = entries.find((item) => item['platform'] === latest);
      if (entry === undefined) return undefined;
      const name = text(entry['name'], 60); const platform = text(entry['platformLabel'], 20);
      return name === '' ? undefined : `🥇 ${name} was first in ${platform || 'chat'}!`;
    },
  },
  'thsv.first-five': {
    sends: 'The First Five arrival board.',
    topics: ['card.show'],
    format: titleAndText,
  },
  'thsv.fan-crown': {
    sends: 'Who holds the Fan Crown and the next cost.',
    topics: ['card.show'],
    format: titleAndText,
  },
  'thsv.village-roll-call': {
    sends: 'The monthly check-in leaderboard.',
    topics: ['card.show'],
    format: (payload) => payload['mode'] === 'preview' ? undefined : titleAndText(payload),
  },
  'thsv.village-hydration-station': {
    sends: 'Hydration reminders and logged sips.',
    topics: ['hydration.update'],
    format: (payload) => {
      const notice = payload['notice'];
      if (notice !== null && typeof notice === 'object' && !Array.isArray(notice)) {
        const message = text((notice as Record<string, unknown>)['text']);
        if (message !== '') return `💧 ${message}`;
      }
      const message = text(payload['message']) || text(payload['text']);
      return message === '' ? undefined : `💧 ${message}`;
    },
  },
  'thsv.viewer-spotlight': {
    sends: 'The Spotlight card and the Stream Score.',
    topics: ['card.show'],
    format: titleAndText,
  },
});

/** The extensions that can send their overlay result to chat, with what they send. */
export function overlayChatFallbacks(): readonly { readonly moduleId: string; readonly sends: string }[] {
  return Object.entries(FALLBACKS).map(([moduleId, fallback]) => ({ moduleId, sends: fallback.sends }));
}

export function hasOverlayChatFallback(moduleId: string): boolean {
  return Object.hasOwn(FALLBACKS, moduleId);
}

/**
 * The chat message for one overlay publish, or undefined when this topic is not a result (or the extension
 * already says it in chat). Template previews are never sent.
 */
export function overlayChatMessage(moduleId: string, topic: string, payload: Payload, settings: Settings = {}): string | undefined {
  const fallback = FALLBACKS[moduleId];
  if (fallback === undefined || payload['templatePreview'] === true) return undefined;
  const suffix = topic.startsWith(`${moduleId}.`) ? topic.slice(moduleId.length + 1) : '';
  if (!fallback.topics.includes(suffix)) return undefined;
  return fallback.format(payload, settings);
}

/** What one publish should do, given the creator's choice and whether an overlay page for it is open. */
export function overlayOutputPlan(mode: OverlayOutputMode, overlayOpen: boolean): { readonly overlay: boolean; readonly chat: boolean } {
  switch (mode) {
    case 'overlay': return { overlay: true, chat: false };
    case 'chat': return { overlay: false, chat: true };
    case 'both': return { overlay: true, chat: true };
    default: return { overlay: true, chat: !overlayOpen };
  }
}
