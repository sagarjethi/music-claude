import { expect, test } from "vitest";
import { NoteBus, type NoteEvent } from "../../src/engine/noteEvents";

const note = (time: number): NoteEvent => ({
  time,
  instrument: "dayan",
  stroke: "na",
  velocity: 1,
  source: "player",
  grid: { cycle: 0, beat: 0, sixteenth: 0 },
});

function listen(bus: NoteBus): number[] {
  const times: number[] = [];
  bus.on((e) => times.push(e.time));
  return times;
}

test("events emitted out of order are delivered in time order", () => {
  const bus = new NoteBus();
  const times = listen(bus);
  for (const t of [1.2, 1.1, 1.3, 1.1, 1]) bus.emitAt(note(t));
  bus.flush(1.2);
  expect(times).toEqual([1, 1.1, 1.1, 1.2]);
  bus.flush(1.3);
  expect(times).toEqual([1, 1.1, 1.1, 1.2, 1.3]);
});

test("an unsubscribed listener hears nothing more", () => {
  const bus = new NoteBus();
  const times: number[] = [];
  const off = bus.on((e) => times.push(e.time));
  bus.emitAt(note(1));
  bus.flush(1);
  off();
  bus.emitAt(note(2));
  bus.flush(2);
  expect(times).toEqual([1]);
});

test("clear drops pending events and listeners", () => {
  const bus = new NoteBus();
  const times = listen(bus);
  bus.emitAt(note(1));
  bus.clear();
  bus.emitAt(note(2));
  bus.flush(3);
  expect(times).toEqual([]);
});

test("events more than 250 ms late are dropped, not burst out after a stall", () => {
  const bus = new NoteBus();
  const times = listen(bus);
  for (const t of [1, 2, 3, 4.8, 5]) bus.emitAt(note(t));
  bus.flush(5);
  expect(times).toEqual([4.8, 5]);
});

test("pending events stay bounded when nobody flushes", () => {
  const bus = new NoteBus();
  for (let i = 0; i < 10000; i++) bus.emitAt(note(i / 100));
  expect(bus.size).toBeLessThanOrEqual(1024);
  const times = listen(bus);
  bus.flush(100);
  // The newest events are the ones kept.
  expect(times.at(-1)).toBe(99.99);
});
