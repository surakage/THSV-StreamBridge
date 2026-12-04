import type { Logger } from './logger.js';

export interface ObsBroadcastStateMonitorOptions {
  readonly query: () => Promise<boolean>;
  readonly onStarted: () => Promise<void>;
  readonly onStopped: () => Promise<void>;
  readonly logger: Logger;
  readonly intervalMs?: number;
  /**
   * Optional push signal (for example OBS `StreamStateChanged` on the open
   * scene socket). When present, every signal triggers an immediate sample and
   * `intervalMs` only acts as a slow fallback poll. Returns an unsubscribe.
   */
  readonly subscribe?: (onSignal: () => void) => () => void;
  /**
   * While streaming, OBS refusing connections for this long means OBS closed or crashed, so the
   * stream is over even though OBS never reported stopping. Defaults to 30 seconds.
   */
  readonly closedAfterMs?: number;
  /**
   * While streaming, the app failing to answer in any other way (a pairing that broke, a timeout) for this long ends
   * the session too: nobody can tell any more, and a session left open forever keeps timed messages running and
   * blocks safe restarts. A fresh live answer starts it again. Defaults to 5 minutes.
   */
  readonly unknownAfterMs?: number;
  readonly now?: () => number;
}

/** Nothing is listening on the OBS WebSocket port: OBS is not running. */
function obsNotRunning(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  const message = error instanceof Error ? error.message : String(error);
  return code === 'ECONNREFUSED' || /ECONNREFUSED/u.test(message);
}

export class ObsBroadcastStateMonitor {
  private state: 'unknown' | 'active' | 'inactive' = 'unknown';
  private timer: NodeJS.Timeout | undefined;
  private sampling = false;
  private resampleRequested = false;
  private unsubscribe: (() => void) | undefined;
  private unavailableLogged = false;
  private attempts = 0;
  private lastAttemptAt: string | undefined;
  private lastSuccessAt: string | undefined;
  private lastError: string | undefined;
  private unreachableSince: number | undefined;
  private failingSince: number | undefined;

  public constructor(private readonly options: ObsBroadcastStateMonitorOptions) {}

  public async start(): Promise<void> {
    if (this.timer !== undefined) return;
    await this.sample();
    this.timer = setInterval(() => void this.sample(), this.options.intervalMs ?? 5_000);
    this.timer.unref();
    this.unsubscribe = this.options.subscribe?.(() => { if (this.timer !== undefined) void this.sample(); });
  }

  public stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.unsubscribe?.(); this.unsubscribe = undefined;
  }

  /**
   * The creator ended the session by hand (Wizard End Session): every stop step runs, as when the app stops streaming.
   * If the app really is still streaming, the next answer starts a fresh session.
   */
  public async endSession(): Promise<void> {
    this.state = 'inactive';
    this.options.logger.warn('Live session ended by hand in the Wizard');
    // A later step failing (Streamer.bot offline) must not undo the part that already closed the session.
    try { await this.options.onStopped(); }
    catch (error) { this.options.logger.warn('A step after the session was ended by hand failed', { error }); }
    // Ask the app at once, so a stream that is really still on starts again before the Wizard is told it ended.
    if (this.timer !== undefined) await this.sample();
  }

  /** true while the streaming app is live, false when it is not, undefined until the first answer. */
  public live(): boolean | undefined { return this.state === 'unknown' ? undefined : this.state === 'active'; }

  public status(): Readonly<Record<string, unknown>> {
    return {
      state: this.lastError === undefined ? this.state : 'error',
      running: this.timer !== undefined,
      recoveryPolicy: this.options.subscribe === undefined ? 'continuous fixed-interval polling' : 'event-driven with fixed-interval fallback polling',
      intervalMs: this.options.intervalMs ?? 5_000,
      attempts: this.attempts,
      ...(this.lastAttemptAt === undefined ? {} : { lastAttemptAt: this.lastAttemptAt }),
      ...(this.lastSuccessAt === undefined ? {} : { lastSuccessAt: this.lastSuccessAt }),
      ...(this.lastError === undefined ? {} : { lastError: this.lastError }),
    };
  }

  private async sample(): Promise<void> {
    if (this.sampling) { this.resampleRequested = true; return; }
    this.sampling = true;
    this.lastAttemptAt = new Date().toISOString();
    try {
      const active = await this.options.query();
      this.unreachableSince = undefined;
      this.failingSince = undefined;
      this.unavailableLogged = false;
      this.attempts = 0;
      this.lastSuccessAt = new Date().toISOString();
      this.lastError = undefined;
      const next = active ? 'active' : 'inactive';
      if (next === this.state) return;
      const previous = this.state;
      // The new state is kept even when a start or stop step fails (for example Streamer.bot being offline when the
      // start event is sent). Otherwise the monitor never sees itself as live and so never notices the stream stop,
      // leaving StreamBridge "live" until it restarts.
      this.state = next;
      this.options.logger.info('Streaming app broadcast state changed', { state: next });
      try {
        if (active) await this.options.onStarted();
        else if (previous === 'active') await this.options.onStopped();
      } catch (error) {
        this.options.logger.warn('A step after the streaming app went ' + (active ? 'live' : 'offline') + ' failed; the new state still stands', { state: next, error });
      }
    } catch (error) {
      this.attempts += 1;
      this.lastError = error instanceof Error ? error.message : String(error);
      const now = this.options.now?.() ?? Date.now();
      this.failingSince ??= now;
      if (obsNotRunning(error)) this.unreachableSince ??= now;
      else this.unreachableSince = undefined;
      const closed = this.unreachableSince !== undefined && now - this.unreachableSince >= (this.options.closedAfterMs ?? 30_000);
      const unknown = now - this.failingSince >= (this.options.unknownAfterMs ?? 300_000);
      if (this.state === 'active' && (closed || unknown)) {
        // The app crashed, was closed or stopped answering mid-stream: it will never report the stream stopping, so
        // close the session here (TikTok LIVE, timed messages and live state all follow the normal stop path).
        this.state = 'inactive';
        if (closed) this.options.logger.warn('OBS closed or crashed while streaming; treating the stream as ended', { unreachableForMs: now - (this.unreachableSince ?? now) });
        else this.options.logger.warn('The streaming app stopped answering while streaming; treating the stream as ended', { failingForMs: now - this.failingSince, error: this.lastError });
        try { await this.options.onStopped(); }
        catch (stopError) { this.options.logger.warn('A step after the stream ended failed', { error: stopError }); }
      }
      if (!this.unavailableLogged) {
        this.options.logger.info('Direct OBS broadcast-state monitoring is temporarily unavailable; platform lifecycle signals remain active', { error });
        this.unavailableLogged = true;
      }
    } finally {
      this.sampling = false;
      // A signal that arrived mid-sample (for example STARTING then STARTED)
      // must not be lost until the fallback poll.
      if (this.resampleRequested) { this.resampleRequested = false; if (this.timer !== undefined) void this.sample(); }
    }
  }
}
