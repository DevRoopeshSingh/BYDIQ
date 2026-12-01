export type WsConnState = "connecting" | "connected" | "reconnecting" | "disconnected";

export const MAX_WS_RETRIES = 8;
export const MIN_STABLE_MS = 10_000;
export const MAX_BACKOFF_MS = 30_000;

export function isFatalWsCloseCode(code: number): boolean {
  return code === 4401 || code === 4403 || code === 4404;
}

export function computeBackoffDelay(attempt: number, rng: () => number = Math.random): number {
  const base = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt);
  const jitter = Math.floor(rng() * 500);
  return base + jitter;
}

export interface WsLike {
  onopen: ((ev: Event) => unknown) | null;
  onmessage: ((ev: MessageEvent) => unknown) | null;
  onclose: ((ev: CloseEvent) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null;
  close(): void;
}

export function createWsReconnectManager(opts: {
  createSocket: () => WsLike;
  onState: (state: WsConnState) => void;
  onMessage: () => void;
  onSync: () => void;
  onAuthExpired: () => void;
  rng?: () => number;
}) {
  let disposed = false;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let stableTimer: ReturnType<typeof setTimeout> | null = null;
  let ws: WsLike | null = null;

  const clearTimers = () => {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (stableTimer) {
      clearTimeout(stableTimer);
      stableTimer = null;
    }
  };

  const detachSocket = () => {
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    ws.close();
    ws = null;
  };

  const connect = () => {
    if (disposed) return;
    clearTimers();
    opts.onState(attempt === 0 ? "connecting" : "reconnecting");
    const sock = opts.createSocket();
    ws = sock;

    sock.onopen = () => {
      if (disposed || ws !== sock) return;
      opts.onState("connected");
      opts.onSync();
      // Only reset retry counter once the connection stays healthy for MIN_STABLE_MS,
      // preventing rapid open->close flaps from resetting backoff forever.
      stableTimer = setTimeout(() => {
        if (!disposed && ws === sock) attempt = 0;
      }, MIN_STABLE_MS);
    };

    sock.onmessage = () => {
      if (disposed || ws !== sock) return;
      opts.onMessage();
    };

    sock.onclose = (ev) => {
      if (disposed || ws !== sock) return;
      if (stableTimer) {
        clearTimeout(stableTimer);
        stableTimer = null;
      }
      if (isFatalWsCloseCode(ev.code)) {
        opts.onState("disconnected");
        if (ev.code === 4401) opts.onAuthExpired();
        return;
      }
      if (attempt >= MAX_WS_RETRIES) {
        opts.onState("disconnected");
        return;
      }
      const delay = computeBackoffDelay(attempt, opts.rng);
      attempt += 1;
      opts.onState("reconnecting");
      retryTimer = setTimeout(connect, delay);
    };

    sock.onerror = () => {
      // onclose handles state transition and backoff
    };
  };

  connect();

  return {
    getAttempts: () => attempt,
    dispose: () => {
      disposed = true;
      clearTimers();
      detachSocket();
    },
  };
}
