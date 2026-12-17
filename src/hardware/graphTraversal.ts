export type TraversalMode = 'bfs' | 'dfs';
export type NodeVisitState = 'unvisited' | 'frontier' | 'active' | 'visited';

export interface GraphEdgeDef {
  id: string;
  from: number;
  to: number;
  name: string;
  role: string;
}

export interface GraphNodeDef {
  id: number;
  partId: string;
  name: string;
  level: number;
  assembledPos: [number, number, number];
  explodeOffset: [number, number, number];
}

interface RawNodeSpec {
  id: number;
  level: number;
  x: number;
  parent: number | null;
  branchTag?: string;
}

// Balanced 8-level hierarchy (Level 0 root down to Level 7 leaves, 45 nodes total):
// Level counts: 1 -> 2 -> 4 -> 6 -> 8 -> 10 -> 8 -> 6 = 45 nodes
const RAW_GRAPH_NODES: readonly RawNodeSpec[] = [
  // Level 0 (1 node)
  { id: 0, level: 0, x: 0.0, parent: null, branchTag: 'Root' },

  // Level 1 (2 nodes)
  { id: 1, level: 1, x: -1.65, parent: 0, branchTag: 'Branch A' },
  { id: 2, level: 1, x: 1.65, parent: 0, branchTag: 'Branch B' },

  // Level 2 (4 nodes)
  { id: 3, level: 2, x: -2.75, parent: 1 },
  { id: 4, level: 2, x: -0.85, parent: 1 },
  { id: 5, level: 2, x: 0.85, parent: 2 },
  { id: 6, level: 2, x: 2.75, parent: 2 },

  // Level 3 (6 nodes)
  { id: 7, level: 3, x: -3.45, parent: 3 },
  { id: 8, level: 3, x: -1.95, parent: 3 },
  { id: 9, level: 3, x: -0.8, parent: 4 },
  { id: 10, level: 3, x: 0.8, parent: 5 },
  { id: 11, level: 3, x: 1.95, parent: 6 },
  { id: 12, level: 3, x: 3.45, parent: 6 },

  // Level 4 (8 nodes)
  { id: 13, level: 4, x: -4.05, parent: 7 },
  { id: 14, level: 4, x: -2.85, parent: 7 },
  { id: 15, level: 4, x: -1.85, parent: 8 },
  { id: 16, level: 4, x: -0.75, parent: 9 },
  { id: 17, level: 4, x: 0.75, parent: 10 },
  { id: 18, level: 4, x: 1.85, parent: 11 },
  { id: 19, level: 4, x: 2.85, parent: 12 },
  { id: 20, level: 4, x: 4.05, parent: 12 },

  // Level 5 (10 nodes)
  { id: 21, level: 5, x: -4.4, parent: 13 },
  { id: 22, level: 5, x: -3.45, parent: 14 },
  { id: 23, level: 5, x: -2.5, parent: 14, branchTag: 'Depth-5 Leaf' },
  { id: 24, level: 5, x: -1.65, parent: 15 },
  { id: 25, level: 5, x: -0.65, parent: 16 },
  { id: 26, level: 5, x: 0.65, parent: 17 },
  { id: 27, level: 5, x: 1.65, parent: 18 },
  { id: 28, level: 5, x: 2.5, parent: 19, branchTag: 'Depth-5 Leaf' },
  { id: 29, level: 5, x: 3.45, parent: 19 },
  { id: 30, level: 5, x: 4.4, parent: 20 },

  // Level 6 (8 nodes)
  { id: 31, level: 6, x: -4.35, parent: 21 },
  { id: 32, level: 6, x: -3.35, parent: 22 },
  { id: 33, level: 6, x: -1.95, parent: 24, branchTag: 'Depth-6 Leaf' },
  { id: 34, level: 6, x: -0.75, parent: 25 },
  { id: 35, level: 6, x: 0.75, parent: 26 },
  { id: 36, level: 6, x: 1.95, parent: 27, branchTag: 'Depth-6 Leaf' },
  { id: 37, level: 6, x: 3.35, parent: 29 },
  { id: 38, level: 6, x: 4.35, parent: 30 },

  // Level 7 (6 deepest leaf nodes)
  { id: 39, level: 7, x: -4.2, parent: 31, branchTag: 'Depth-7 Leaf' },
  { id: 40, level: 7, x: -3.05, parent: 32, branchTag: 'Depth-7 Leaf' },
  { id: 41, level: 7, x: -0.85, parent: 34, branchTag: 'Depth-7 Leaf' },
  { id: 42, level: 7, x: 0.85, parent: 35, branchTag: 'Depth-7 Leaf' },
  { id: 43, level: 7, x: 3.05, parent: 37, branchTag: 'Depth-7 Leaf' },
  { id: 44, level: 7, x: 4.2, parent: 38, branchTag: 'Depth-7 Leaf' },
];

export const GRAPH_DEPTH_LEVELS = 8;
const LAYER_SPACING_Y = 0.85;
const TOP_LEVEL_Y = 4.75;

const levelCounters = new Map<number, number>();

export const GRAPH_NODES: readonly GraphNodeDef[] = RAW_GRAPH_NODES.map((raw) => {
  const indexInLevel = levelCounters.get(raw.level) ?? 0;
  levelCounters.set(raw.level, indexInLevel + 1);

  const y = Number((TOP_LEVEL_Y - raw.level * LAYER_SPACING_Y).toFixed(3));
  const z = Number(
    (
      (raw.level % 2 === 0 ? 0.2 : -0.2) +
      (indexInLevel % 2 === 0 ? 0.18 : -0.18)
    ).toFixed(3),
  );

  const explodeX = Number((raw.x * 0.22).toFixed(3));
  const explodeY = Number(((3.5 - raw.level) * 0.11).toFixed(3));
  const explodeZ = Number((z * 1.4).toFixed(3));

  const tag = raw.branchTag ?? `Depth ${raw.level}`;

  return {
    id: raw.id,
    partId: `graph_node_${raw.id}`,
    name: `Node ${raw.id} (${tag})`,
    level: raw.level,
    assembledPos: [raw.x, y, z],
    explodeOffset: [explodeX, explodeY, explodeZ],
  };
});

const CROSS_LINKS: readonly [number, number][] = [
  [16, 17],
  [34, 35],
];

const buildEdgesAndAdjacency = (): {
  edges: GraphEdgeDef[];
  adjacency: Record<number, number[]>;
} => {
  const edges: GraphEdgeDef[] = [];
  const adjacency: Record<number, number[]> = {};

  for (const node of RAW_GRAPH_NODES) {
    adjacency[node.id] = [];
  }

  for (const node of RAW_GRAPH_NODES) {
    if (node.parent === null) continue;
    const edgeIdx = edges.length;
    edges.push({
      id: `graph_edge_${edgeIdx}`,
      from: node.parent,
      to: node.id,
      name: `Edge ${node.parent} → ${node.id}`,
      role: `Connects Level-${GRAPH_NODES[node.parent].level} Node ${node.parent} down to Level-${node.level} Node ${node.id}.`,
    });
    adjacency[node.parent].push(node.id);
    adjacency[node.id].push(node.parent);
  }

  for (const [a, b] of CROSS_LINKS) {
    const edgeIdx = edges.length;
    edges.push({
      id: `graph_edge_${edgeIdx}`,
      from: a,
      to: b,
      name: `Cross-Edge ${a} ↔ ${b}`,
      role: `Lateral Level-${GRAPH_NODES[a].level} edge demonstrating cycle and visited-set guarding during traversal.`,
    });
    adjacency[a].push(b);
    adjacency[b].push(a);
  }

  return { edges, adjacency };
};

const { edges: BUILT_EDGES, adjacency: BUILT_ADJACENCY } = buildEdgesAndAdjacency();

export const GRAPH_EDGES: readonly GraphEdgeDef[] = BUILT_EDGES;
export const GRAPH_ADJACENCY: Record<number, number[]> = BUILT_ADJACENCY;

export function buildGraphPartCatalog(
  mode: TraversalMode,
): Record<string, { id: string; name: string; role: string }> {
  const parts: Record<string, { id: string; name: string; role: string }> = {};
  const structure = mode === 'bfs' ? 'FIFO queue' : 'LIFO stack';

  for (const node of GRAPH_NODES) {
    parts[node.partId] = {
      id: node.partId,
      name: node.name,
      role:
        node.id === 0
          ? `Starting vertex placed in the ${structure} to traverse all ${GRAPH_DEPTH_LEVELS} depth levels (0–7).`
          : `Level-${node.level} vertex in the 8-level traversal graph (${mode.toUpperCase()}).`,
    };
  }

  for (const edge of GRAPH_EDGES) {
    parts[edge.id] = {
      id: edge.id,
      name: edge.name,
      role: edge.role,
    };
  }

  return parts;
}

export interface TraversalState {
  mode: TraversalMode;
  frontier: number[]; // Queue for BFS, Stack for DFS
  visitedOrder: number[];
  activeNode: number | null;
  discovered: number[]; // Seen or pushed into frontier/visited
  stepCount: number;
  finished: boolean;
  lastAction: string;
}

export function createInitialTraversalState(mode: TraversalMode): TraversalState {
  return {
    mode,
    frontier: [0],
    visitedOrder: [],
    activeNode: null,
    discovered: [0],
    stepCount: 0,
    finished: false,
    lastAction:
      mode === 'bfs'
        ? 'Node 0 enqueued in FIFO queue; ready for 8-level breadth-first sweep.'
        : 'Node 0 pushed onto LIFO stack; ready for 8-level depth-first dive.',
  };
}

export function stepTraversal(state: TraversalState): TraversalState {
  if (state.finished) return state;

  const discoveredSet = new Set(state.discovered);
  const visitedSet = new Set(state.visitedOrder);

  if (state.mode === 'bfs') {
    if (state.frontier.length === 0) {
      return {
        ...state,
        activeNode: null,
        finished: true,
        lastAction: 'BFS queue empty; all 8 depth levels visited level-by-level.',
      };
    }

    const nextFrontier = [...state.frontier];
    const current = nextFrontier.shift()!;
    visitedSet.add(current);
    const nextVisitedOrder = state.visitedOrder.includes(current)
      ? state.visitedOrder
      : [...state.visitedOrder, current];

    const newlyQueued: number[] = [];
    for (const neighbor of GRAPH_ADJACENCY[current] ?? []) {
      if (!discoveredSet.has(neighbor)) {
        discoveredSet.add(neighbor);
        nextFrontier.push(neighbor);
        newlyQueued.push(neighbor);
      }
    }

    const isNowDone = nextFrontier.length === 0;
    const action =
      newlyQueued.length > 0
        ? `Dequeued Node ${current} (Level ${GRAPH_NODES[current].level}) and enqueued [${newlyQueued.join(', ')}].`
        : `Dequeued Node ${current} (Level ${GRAPH_NODES[current].level}); no unvisited neighbors left.`;

    return {
      ...state,
      frontier: nextFrontier,
      visitedOrder: nextVisitedOrder,
      activeNode: current,
      discovered: Array.from(discoveredSet),
      stepCount: state.stepCount + 1,
      finished: isNowDone,
      lastAction: action,
    };
  }

  // DFS mode using explicit stack
  const nextStack = [...state.frontier];
  let popped: number | undefined;
  while (nextStack.length > 0) {
    const candidate = nextStack.pop()!;
    if (!visitedSet.has(candidate)) {
      popped = candidate;
      break;
    }
  }

  if (popped === undefined) {
    return {
      ...state,
      frontier: [],
      activeNode: null,
      finished: true,
      lastAction: 'DFS stack empty; all 8 depth levels explored and backtracked.',
    };
  }

  visitedSet.add(popped);
  discoveredSet.add(popped);
  const nextVisitedOrder = [...state.visitedOrder, popped];

  const neighbors = [...(GRAPH_ADJACENCY[popped] ?? [])].reverse();
  const pushed: number[] = [];
  for (const neighbor of neighbors) {
    if (!visitedSet.has(neighbor)) {
      nextStack.push(neighbor);
      discoveredSet.add(neighbor);
      pushed.unshift(neighbor);
    }
  }

  const hasRemainingUnvisited = nextStack.some((n) => !visitedSet.has(n));
  const action =
    pushed.length > 0
      ? `Popped Node ${popped} (Level ${GRAPH_NODES[popped].level}); diving toward [${pushed.join(', ')}].`
      : `Popped leaf Node ${popped} (Level ${GRAPH_NODES[popped].level}); backtracking up stack.`;

  return {
    ...state,
    frontier: hasRemainingUnvisited ? nextStack : [],
    visitedOrder: nextVisitedOrder,
    activeNode: popped,
    discovered: Array.from(discoveredSet),
    stepCount: state.stepCount + 1,
    finished: !hasRemainingUnvisited,
    lastAction: action,
  };
}

export function getNodeVisitState(
  state: TraversalState,
  nodeId: number,
): NodeVisitState {
  if (state.activeNode === nodeId) return 'active';
  if (state.visitedOrder.includes(nodeId)) return 'visited';
  if (state.frontier.includes(nodeId)) return 'frontier';
  return 'unvisited';
}

export function describeGraphNode(
  state: TraversalState,
  nodeId: number,
): { name: string; role: string } {
  const node = GRAPH_NODES[nodeId] ?? GRAPH_NODES[0];
  const visitState = getNodeVisitState(state, nodeId);
  const structure = state.mode === 'bfs' ? 'FIFO queue' : 'LIFO stack';

  let statusLine: string;
  switch (visitState) {
    case 'active':
      statusLine = `Active — Currently popped from ${structure} at depth ${node.level}.`;
      break;
    case 'frontier':
      statusLine = `Frontier — Discovered at depth ${node.level}, waiting in ${structure}.`;
      break;
    case 'visited':
      statusLine = `Visited — Already expanded (#${state.visitedOrder.indexOf(nodeId) + 1} in ${state.mode.toUpperCase()} order).`;
      break;
    default:
      statusLine = `Unvisited — Depth ${node.level} vertex awaiting discovery.`;
      break;
  }

  return {
    name: `${node.name} · ${visitState.charAt(0).toUpperCase() + visitState.slice(1)}`,
    role: statusLine,
  };
}
