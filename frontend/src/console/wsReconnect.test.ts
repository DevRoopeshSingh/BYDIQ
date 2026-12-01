import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_WS_RETRIES,
  MIN_STABLE_MS,
  computeBackoffDelay,
  createWsReconnectManager,
  type WsConnState,
  type WsLike,
} from "./wsReconnect";

describe("wsReconnect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not reset retry counter on repeated short-lived open->close flaps and stops at MAX_WS_RETRIES", () => {
    const sockets: WsLike[] = [];
    const states: WsConnState[] = [];
    const mgr = createWsReconnectManager({
      createSocket: () => {
        const s: WsLike = { onopen: null, onmessage: null, onclose: null, onerror: null, close: vi.fn() };
        sockets.push(s);
        return s;
      },
      onState: (st) => states.push(st),
      onMessage: vi.fn(),
      onSync: vi.fn(),
      onAuthExpired: vi.fn(),
      rng: () => 0,
    });

    // Simulate 8 short-lived connections (< MIN_STABLE_MS) that open and immediately close
    for (let i = 0; i < MAX_WS_RETRIES; i++) {
      const s = sockets[i];
      s.onopen?.({} as Event);
      vi.advanceTimersByTime(500); // much shorter than MIN_STABLE_MS
      s.onclose?.({ code: 1006 } as CloseEvent);
      expect(mgr.getAttempts()).toBe(i + 1);
      vi.advanceTimersByTime(computeBackoffDelay(i, () => 0));
    }

    // 9th connection also flaps -> retry limit exhausted -> disconnected, no more timers
    const last = sockets[MAX_WS_RETRIES];
    last.onopen?.({} as Event);
    vi.advanceTimersByTime(500);
    last.onclose?.({ code: 1006 } as CloseEvent);
    expect(states[states.length - 1]).toBe("disconnected");
    vi.advanceTimersByTime(60_000);
    expect(sockets.length).toBe(MAX_WS_RETRIES + 1);
    mgr.dispose();
  });

  it("resets retry counter only after connection remains open for MIN_STABLE_MS", () => {
    const sockets: WsLike[] = [];
    const mgr = createWsReconnectManager({
      createSocket: () => {
        const s: WsLike = { onopen: null, onmessage: null, onclose: null, onerror: null, close: vi.fn() };
        sockets.push(s);
        return s;
      },
      onState: vi.fn(),
      onMessage: vi.fn(),
      onSync: vi.fn(),
      onAuthExpired: vi.fn(),
      rng: () => 0,
    });

    sockets[0].onopen?.({} as Event);
    vi.advanceTimersByTime(100);
    sockets[0].onclose?.({ code: 1006 } as CloseEvent);
    expect(mgr.getAttempts()).toBe(1);

    vi.advanceTimersByTime(1000);
    sockets[1].onopen?.({} as Event);
    vi.advanceTimersByTime(MIN_STABLE_MS);
    expect(mgr.getAttempts()).toBe(0);
    mgr.dispose();
  });

  it("stops immediately on fatal auth/permission close codes and cleans up on dispose", () => {
    const sockets: WsLike[] = [];
    const states: WsConnState[] = [];
    const onAuthExpired = vi.fn();
    const mgr = createWsReconnectManager({
      createSocket: () => {
        const s: WsLike = { onopen: null, onmessage: null, onclose: null, onerror: null, close: vi.fn() };
        sockets.push(s);
        return s;
      },
      onState: (st) => states.push(st),
      onMessage: vi.fn(),
      onSync: vi.fn(),
      onAuthExpired,
    });

    sockets[0].onclose?.({ code: 4401 } as CloseEvent);
    expect(onAuthExpired).toHaveBeenCalledTimes(1);
    expect(states[states.length - 1]).toBe("disconnected");
    vi.advanceTimersByTime(60_000);
    expect(sockets.length).toBe(1);

    mgr.dispose();
    expect(sockets[0].close).toHaveBeenCalled();
  });
});
