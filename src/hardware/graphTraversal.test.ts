import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialTraversalState,
  describeGraphNode,
  getNodeVisitState,
  stepTraversal,
} from './graphTraversal';

test('BFS visits nodes strictly level-by-level using FIFO queue', () => {
  let state = createInitialTraversalState('bfs');
  assert.equal(getNodeVisitState(state, 0), 'frontier');

  while (!state.finished) {
    state = stepTraversal(state);
  }

  // Level 0: [0], Level 1: [1, 2], Level 2: [3, 4, 5, 6], Level 3: [7]
  assert.deepEqual(state.visitedOrder, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(getNodeVisitState(state, 7), 'active');
  assert.equal(getNodeVisitState(state, 0), 'visited');
});

test('DFS dives along branches and backtracks using LIFO stack', () => {
  let state = createInitialTraversalState('dfs');
  while (!state.finished) {
    state = stepTraversal(state);
  }

  // Deep branch 0 -> 1 -> 3 -> 7, backtrack to 4, then 2 -> 5 -> 6
  assert.deepEqual(state.visitedOrder, [0, 1, 3, 7, 4, 2, 5, 6]);
  assert.equal(state.finished, true);
});

test('describeGraphNode reports accurate dynamic traversal state', () => {
  const initial = createInitialTraversalState('bfs');
  const desc0 = describeGraphNode(initial, 0);
  assert.match(desc0.name, /Frontier/);
  assert.match(desc0.role, /FIFO queue/);

  const afterOne = stepTraversal(initial);
  const active0 = describeGraphNode(afterOne, 0);
  assert.match(active0.name, /Active/);
});
