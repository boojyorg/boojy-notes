import { useEffect, useRef, useState } from "react";

/** How long the tick stands after a pass ends, before the arrows come back or the mark goes. */
export const DONE_SHOWS_MS = 1500;

/**
 * Whether sync's turning arrows have just ended in "synced": true for a
 * moment (the tick), for Home's menu and the mark in its Search field alike.
 * Turning that ends in anything else (a problem, offline) is no tick.
 */
export function useSyncedTick(turning: boolean, state: string): boolean {
  const [done, setDone] = useState(false);
  const wasTurning = useRef(turning);
  useEffect(() => {
    const ended = wasTurning.current && !turning && state === "synced";
    wasTurning.current = turning;
    setDone(ended);
    if (!ended) return;
    const timer = setTimeout(() => setDone(false), DONE_SHOWS_MS);
    return () => clearTimeout(timer);
  }, [turning, state]);
  return done;
}
