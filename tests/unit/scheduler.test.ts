import { afterEach, expect, test, vi } from "vitest";
import { Scheduler } from "../../src/engine/scheduler";

afterEach(() => vi.useRealTimers());

test("scheduler fires within lookahead only", () => {
  let now = 0;
  const s = new Scheduler(() => now);
  const fired: number[] = [];
  s.schedule(0.05, t => fired.push(t));
  s.schedule(0.5, t => fired.push(t));
  s.tick();
  expect(fired).toEqual([0.05]);
  now = 0.45;
  s.tick();
  expect(fired).toEqual([0.05, 0.5]);
});

test("scheduler drops stale callbacks after a stall", () => {
  let now = 0;
  const s = new Scheduler(() => now);
  const fired: number[] = [];
  s.schedule(0.2, t => fired.push(t));
  now = 5;
  s.tick();
  expect(fired).toEqual([]);
});

test("callbacks fire in time order regardless of schedule order", () => {
  const s = new Scheduler(() => 0);
  const fired: number[] = [];
  s.schedule(0.09, t => fired.push(t));
  s.schedule(0.01, t => fired.push(t));
  s.schedule(0.05, t => fired.push(t));
  s.tick();
  expect(fired).toEqual([0.01, 0.05, 0.09]);
});

test("start ticks every 25 ms and stop clears the timer", () => {
  vi.useFakeTimers();
  let now = 0;
  const s = new Scheduler(() => now);
  const fired: number[] = [];
  s.schedule(0.3, t => fired.push(t));
  s.start();
  now = 0.25;
  vi.advanceTimersByTime(25);
  expect(fired).toEqual([0.3]);
  s.stop();
  s.schedule(0.31, t => fired.push(t));
  vi.advanceTimersByTime(100);
  expect(fired).toEqual([0.3]);
});
