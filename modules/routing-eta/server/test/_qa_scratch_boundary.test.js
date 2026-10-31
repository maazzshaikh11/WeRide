// QA scratch probe (subagent): boundary behavior of astar() at graph map edges.
// NOT a production test — records actual behavior for the QA report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { astar } from '../astar.js';

test('QA probe: unreachable goal (disconnected island) returns null, no hang', () => {
  const graph = {
    nodes: { A: { lat: 0, lng: 0 }, B: { lat: 0.001, lng: 0 }, X: { lat: 0.5, lng: 0.5 } },
    edges: { A: [{ to: 'B', weight: 1000 }], B: [], X: [] },
  };
  const t0 = Date.now();
  const r = astar(graph, 'A', 'X');
  assert.equal(Date.now() - t0 < 1000, true, 'must terminate quickly');
  assert.equal(r, null);
});

test('QA probe: cycle graph terminates (no infinite loop)', () => {
  const graph = {
    nodes: { A: { lat: 0, lng: 0 }, B: { lat: 0.001, lng: 0 } },
    edges: {
      A: [{ to: 'B', weight: 100 }, { to: 'A', weight: 10 }],
      B: [{ to: 'A', weight: 10 }, { to: 'B', weight: 5 }, { to: 'A', weight: 10 }],
    },
  };
  const r = astar(graph, 'A', 'B');
  assert.ok(r, 'should find the path');
  assert.deepEqual(r.path, ['A', 'B']);
});

test('QA probe: goal id not present in graph.nodes (with outbound edges) -> outcome?', () => {
  const graph = { nodes: { A: { lat: 0, lng: 0 }, B: { lat: 0.001, lng: 0 } }, edges: { A: [{ to: 'B', weight: 100 }], B: [] } };
  let error = null;
  let result;
  try {
    result = astar(graph, 'A', 'GHOST');
  } catch (e) {
    error = e;
  }
  console.log(`GHOST goal -> ${error ? 'THROWS ' + error.constructor.name + ': ' + error.message : 'returns ' + JSON.stringify(result)}`);
  assert.ok(error || result === null); // probe: accept either, just record
});

test('QA probe: edge pointing at a missing node inside the loop -> outcome?', () => {
  const graph = {
    nodes: { A: { lat: 0, lng: 0 }, B: { lat: 0.001, lng: 0 } },
    edges: { A: [{ to: 'B', weight: 100 }, { to: 'MISSING', weight: 1 }], B: [] },
  };
  let error = null;
  let result;
  try {
    result = astar(graph, 'A', 'B');
  } catch (e) {
    error = e;
  }
  console.log(`missing edge target -> ${error ? 'THROWS ' + error.constructor.name + ': ' + error.message : 'returns ' + JSON.stringify(result)}`);
  assert.ok(error || result !== undefined); // probe: accept either, just record
});
