import test from "node:test";
import assert from "node:assert/strict";
import { createActionQueue } from "../../src/rules/queue.js";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("deduplicates pending and active keys", async () => {
  const seen = [];
  const gate = {};
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const queue = createActionQueue({
    handler: async (payload, key) => {
      seen.push(key);
      if (payload.wait) await blocked;
    },
    concurrency: 2,
  });
  assert.equal(queue.enqueue("a", { wait: true }), true);
  assert.equal(queue.enqueue("a", { wait: true }), false);
  await delay(5);
  assert.equal(queue.enqueue("a", { wait: true }), false); // still active
  release();
  await queue.idle();
  assert.equal(queue.enqueue("a", {}), true);
  await queue.idle();
  assert.equal(seen.length, 2);
});

test("respects concurrency limit", async () => {
  let active = 0;
  let maxActive = 0;
  const queue = createActionQueue({
    handler: async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await delay(10);
      active -= 1;
    },
    concurrency: 2,
  });
  for (let i = 0; i < 6; i += 1) queue.enqueue(`k${i}`, i);
  await queue.idle();
  assert.equal(maxActive, 2);
  assert.equal(queue.stats().processed, 6);
});

test("handler failure is routed to onError and does not break the queue", async () => {
  const errors = [];
  const processed = [];
  const queue = createActionQueue({
    handler: async (payload, key) => {
      if (key === "bad") throw new Error("boom");
      processed.push(key);
    },
    concurrency: 1,
    onError: (err, payload, key) => errors.push({ message: err.message, key }),
  });
  queue.enqueue("bad", 1);
  queue.enqueue("good", 2);
  await queue.idle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].key, "bad");
  assert.deepEqual(processed, ["good"]);
  assert.equal(queue.stats().failed, 1);
});

test("clearPending drops queued work and lets idle resolve", async () => {
  const started = [];
  const queue = createActionQueue({
    handler: async (payload) => {
      started.push(payload);
      await delay(20);
    },
    concurrency: 1,
  });
  queue.enqueue("a", 1);
  queue.enqueue("b", 2);
  queue.enqueue("c", 3);
  await delay(1);
  assert.equal(queue.clearPending(), 2);
  await queue.idle();
  assert.deepEqual(started, [1]);
  assert.equal(queue.enqueue("d", 4), true);
  await queue.idle();
  assert.deepEqual(started, [1, 4]);
});

test("drops work above maxPending and reports it", async () => {
  const started = [];
  const queue = createActionQueue({
    handler: async (payload) => {
      started.push(payload);
      await delay(20);
    },
    concurrency: 1,
    maxPending: 2,
  });
  queue.enqueue("a", 1);
  assert.equal(queue.enqueue("b", 2), true);
  assert.equal(queue.enqueue("c", 3), true);
  assert.equal(queue.enqueue("d", 4), false);
  await queue.idle();
  assert.deepEqual(started.sort(), [1, 2, 3]);
  assert.equal(queue.stats().dropped, 1);
});
