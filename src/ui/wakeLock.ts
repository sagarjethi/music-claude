/**
 * Keeps the screen on between hold() and release(): a player steps back and does not touch the phone for minutes.
 * The browser drops the lock when the page is hidden, so this asks again when it is back. Does nothing where there
 * is no wake lock or it is refused, as on low battery.
 */
export function createWakeLock(): { hold(): void; release(): void } {
  let wanted: AbortController | null = null;

  async function request(signal: AbortSignal): Promise<void> {
    // Missing in some browsers, whatever the DOM types say.
    const { wakeLock }: Partial<Pick<Navigator, "wakeLock">> = navigator;
    if (!wakeLock || document.hidden) return;
    try {
      const lock = await wakeLock.request("screen");
      const release = () => void lock.release().catch(() => undefined);
      if (signal.aborted) release();
      else signal.addEventListener("abort", release, { once: true });
    } catch {
      // Refused. The screen may dim, nothing else is affected.
    }
  }

  return {
    hold() {
      if (wanted) return;
      const { signal } = (wanted = new AbortController());
      document.addEventListener("visibilitychange", () => void request(signal), { signal });
      void request(signal);
    },
    release() {
      wanted?.abort();
      wanted = null;
    },
  };
}
