import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useAROptions } from '../ar/AROptionsContext';
import { createDropInAnimator } from '../ar/dropInAnimation';
import { createFloorReticle } from '../ar/floorReticle';
import { stepLiveArBob } from '../ar/liveArBob';
import { createSmoothResetController } from '../ar/smoothReset';
import { applyXRayToObject, createXRayMaterialMap } from '../ar/xrayManager';
import {
  useHandControl,
  useHandResetListener,
} from '../hand/HandControlContext';
import { applyThreeOrbitGesture } from '../hand/handGestureMath';

interface DfsViewportProps {
  topOffsetPx?: number;
}

type NodeState = 'unvisited' | 'stacked' | 'active' | 'visited';
type EdgeState = 'idle' | 'stacked' | 'traversed' | 'skipped';
type DfsPhase =
  | 'inspect'
  | 'travel_forward'
  | 'travel_skip'
  | 'travel_backtrack'
  | 'complete';

interface GraphNodeDef {
  id: number;
  level: number;
  pos: THREE.Vector3;
  neighbors: number[];
}

interface StackFrame {
  nodeId: number;
  neighborIdx: number;
  parentId: number | null;
}

interface DfsHudState {
  playing: boolean;
  finished: boolean;
  rootNodeId: number;
  activeNodeId: number | null;
  depthLevel: number;
  visitedCount: number;
  stack: number[];
  statusMessage: string;
}

const LEVEL_ROWS: ReadonlyArray<{ level: number; y: number; xs: readonly number[] }> = [
  { level: 0, y: 4.9, xs: [0] },
  { level: 1, y: 3.5, xs: [-2.4, 2.4] },
  { level: 2, y: 2.1, xs: [-4.2, -1.3, 1.3, 4.2] },
  { level: 3, y: 0.7, xs: [-5.1, -3.0, -1.2, 1.2, 3.0, 5.1] },
  { level: 4, y: -0.7, xs: [-6.0, -4.3, -2.9, -1.1, 1.1, 2.9, 4.3, 6.0] },
  { level: 5, y: -2.1, xs: [-6.3, -4.9, -3.7, -2.8, -1.0, 1.0, 2.8, 3.7, 4.9, 6.3] },
  { level: 6, y: -3.5, xs: [-6.5, -4.8, -3.1, -0.9, 0.9, 3.1, 4.8, 6.5] },
  { level: 7, y: -4.9, xs: [-6.1, -4.4, -3.4, -1.1, 1.1, 4.4, 6.1] },
];

const RAW_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [0, 2], [1, 3], [1, 4], [2, 5], [2, 6],
  [3, 7], [3, 8], [4, 9], [5, 10], [6, 11], [6, 12],
  [7, 13], [7, 14], [8, 15], [9, 16], [10, 17], [11, 18], [12, 19], [12, 20],
  [16, 17],
  [13, 21], [14, 22], [14, 23], [15, 24], [16, 25], [17, 26], [18, 27], [19, 28], [19, 29], [20, 30],
  [21, 31], [22, 32], [24, 33], [25, 34], [26, 35], [27, 36], [29, 37], [30, 38],
  [34, 35],
  [31, 39], [32, 40], [33, 41], [34, 42], [35, 43], [37, 44], [38, 45],
];

const NODE_STYLE: Record<
  NodeState,
  { base: THREE.Color; emissive: THREE.Color; ring: THREE.Color; scale: number }
> = {
  unvisited: {
    base: new THREE.Color('#64748b'),
    emissive: new THREE.Color('#000000'),
    ring: new THREE.Color('#dbe3ec'),
    scale: 1.0,
  },
  stacked: {
    base: new THREE.Color('#a855f7'),
    emissive: new THREE.Color('#7e22ce'),
    ring: new THREE.Color('#d8b4fe'),
    scale: 1.1,
  },
  active: {
    base: new THREE.Color('#facc15'),
    emissive: new THREE.Color('#ca8a04'),
    ring: new THREE.Color('#fef08a'),
    scale: 1.22,
  },
  visited: {
    base: new THREE.Color('#10b981'),
    emissive: new THREE.Color('#047857'),
    ring: new THREE.Color('#6ee7b7'),
    scale: 1.04,
  },
};

const EDGE_STYLE: Record<EdgeState, { color: THREE.Color; emissive: THREE.Color }> = {
  idle: {
    color: new THREE.Color('#64748b'),
    emissive: new THREE.Color('#000000'),
  },
  stacked: {
    color: new THREE.Color('#a855f7'),
    emissive: new THREE.Color('#9333ea'),
  },
  traversed: {
    color: new THREE.Color('#10b981'),
    emissive: new THREE.Color('#059669'),
  },
  skipped: {
    color: new THREE.Color('#f59e0b'),
    emissive: new THREE.Color('#b45309'),
  },
};

const TOTAL_NODES = 46;
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _ndc = new THREE.Vector2();

function buildGraphDefinitions(): GraphNodeDef[] {
  const nodes: GraphNodeDef[] = [];
  let id = 0;
  for (const row of LEVEL_ROWS) {
    for (const x of row.xs) {
      nodes.push({
        id,
        level: row.level,
        pos: new THREE.Vector3(x, row.y, Math.sin(id * 0.7) * 0.12),
        neighbors: [],
      });
      id++;
    }
  }

  for (const [a, b] of RAW_EDGES) {
    nodes[a].neighbors.push(b);
    nodes[b].neighbors.push(a);
  }

  for (const n of nodes) {
    n.neighbors.sort((a, b) => nodes[a].pos.x - nodes[b].pos.x);
  }

  return nodes;
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function DfsViewport({ topOffsetPx = 92 }: DfsViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();
  const [waveSpeed, setWaveSpeed] = useState<number>(1.2);
  const [hud, setHud] = useState<DfsHudState>({
    playing: false,
    finished: false,
    rootNodeId: 0,
    activeNodeId: 0,
    depthLevel: 0,
    visitedCount: 1,
    stack: [0],
    statusMessage: 'Ready at N0 (Level 0). Press Play, Step, or click any node.',
  });

  const waveSpeedRef = useRef(waveSpeed);
  waveSpeedRef.current = waveSpeed;

  const floorReticleRef = useRef(floorReticle);
  floorReticleRef.current = floorReticle;
  const xRayRef = useRef(xRay);
  xRayRef.current = xRay;
  const dropInRef = useRef(dropInAnimation);
  dropInRef.current = dropInAnimation;
  const liveArActiveRef = useRef(liveArActive);
  liveArActiveRef.current = liveArActive;

  const controllerRef = useRef<{
    togglePlay: () => void;
    stepOnce: () => void;
    reset: (rootId?: number) => void;
    syncFloorReticle: (visible: boolean) => void;
    syncXRay: (enabled: boolean) => void;
    syncDropIn: (enabled: boolean) => void;
    syncLiveAr: (active: boolean) => void;
    smoothResetView: () => void;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const containerEl = container;

    containerEl.innerHTML = '';

    const isSoftwareGl = detectSoftwareGl();
    const initialWidth = Math.max(1, containerEl.clientWidth);
    const initialHeight = Math.max(1, containerEl.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initialWidth, initialHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    renderer.setClearColor(0x000000, 0);
    containerEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const defaultCamPos = new THREE.Vector3(0, 0, 15.8);
    const defaultCamTarget = new THREE.Vector3(0, 0, 0);
    const camera = new THREE.PerspectiveCamera(
      42,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(defaultCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 6;
    controls.maxDistance = 28;
    controls.update();

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.95));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(4, 8, 10);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.85);
    fillLight.position.set(-6, -4, 6);
    scene.add(fillLight);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    const graphNodes = buildGraphDefinitions();

    // Shared node geometries
    const coreSphereGeo = trackGeo(new THREE.SphereGeometry(0.24, 32, 32));
    const orbitalRingGeo = trackGeo(new THREE.TorusGeometry(0.36, 0.032, 16, 48));
    const topCapGeo = trackGeo(new THREE.CylinderGeometry(0.105, 0.105, 0.07, 20));
    const topCapMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.75,
        roughness: 0.3,
      }),
    );

    const graphGroup = new THREE.Group();
    scene.add(graphGroup);

    const nodeGroups: THREE.Group[] = [];
    const nodeCoreMats: THREE.MeshStandardMaterial[] = [];
    const nodeRingMats: THREE.MeshStandardMaterial[] = [];
    const clickableMeshes: THREE.Mesh[] = [];

    for (const node of graphNodes) {
      const grp = new THREE.Group();
      grp.position.copy(node.pos);

      const coreMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: NODE_STYLE.unvisited.base.clone(),
          emissive: NODE_STYLE.unvisited.emissive.clone(),
          emissiveIntensity: 0.55,
          metalness: 0.25,
          roughness: 0.32,
        }),
      );
      const coreMesh = new THREE.Mesh(coreSphereGeo, coreMat);
      coreMesh.userData.nodeId = node.id;
      clickableMeshes.push(coreMesh);
      grp.add(coreMesh);

      const ringMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: NODE_STYLE.unvisited.ring.clone(),
          metalness: 0.78,
          roughness: 0.24,
        }),
      );
      const ringMesh = new THREE.Mesh(orbitalRingGeo, ringMat);
      ringMesh.rotation.x = Math.PI * 0.38;
      ringMesh.userData.nodeId = node.id;
      clickableMeshes.push(ringMesh);
      grp.add(ringMesh);

      const capMesh = new THREE.Mesh(topCapGeo, topCapMat);
      capMesh.position.y = 0.25;
      grp.add(capMesh);

      graphGroup.add(grp);
      nodeGroups.push(grp);
      nodeCoreMats.push(coreMat);
      nodeRingMats.push(ringMat);
    }

    // Edges
    const edgeMats = new Map<string, THREE.MeshStandardMaterial>();
    const edgeStates = new Map<string, EdgeState>();

    for (const [a, b] of RAW_EDGES) {
      const p1 = graphNodes[a].pos;
      const p2 = graphNodes[b].pos;
      _dir.subVectors(p2, p1);
      const len = _dir.length();
      _mid.addVectors(p1, p2).multiplyScalar(0.5);

      const eGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, len, 14));
      const eMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: EDGE_STYLE.idle.color.clone(),
          emissive: EDGE_STYLE.idle.emissive.clone(),
          emissiveIntensity: 0.5,
          metalness: 0.4,
          roughness: 0.45,
        }),
      );
      const eMesh = new THREE.Mesh(eGeo, eMat);
      eMesh.position.copy(_mid);
      eMesh.quaternion.setFromUnitVectors(_up, _dir.clone().normalize());
      graphGroup.add(eMesh);

      const key = edgeKey(a, b);
      edgeMats.set(key, eMat);
      edgeStates.set(key, 'idle');
    }

    // Traveling Energy Orb (pulseOrb)
    const pulseOrb = new THREE.Group();
    pulseOrb.userData.skipXRay = true;
    const orbCoreMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xa855f7 }));
    const orbHaloMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.35,
      }),
    );
    const orbCore = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.11, 20, 20)),
      orbCoreMat,
    );
    const orbHalo = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.21, 20, 20)),
      orbHaloMat,
    );
    pulseOrb.add(orbCore, orbHalo);
    pulseOrb.visible = false;
    scene.add(pulseOrb);

    // DFS Runtime State
    const nodeStates: NodeState[] = new Array(TOTAL_NODES).fill('unvisited');
    let rootNodeId = 0;
    let dfsStack: StackFrame[] = [{ nodeId: 0, neighborIdx: 0, parentId: null }];
    let visitedSet = new Set<number>([0]);
    let dfsDepth = new Array<number>(TOTAL_NODES).fill(0);
    let currentActiveId: number | null = 0;
    let travelFromId: number | null = null;
    let travelToId: number | null = null;
    let phase: DfsPhase = 'inspect';
    let phaseProgress = 0;
    let isPlaying = false;
    let isFinished = false;
    let pauseAfterCurrentStep = false;
    let statusMessage = 'Ready at N0 (Level 0). Press Play, Step, or click any node.';

    const syncHud = () => {
      const topFrame = dfsStack.length > 0 ? dfsStack[dfsStack.length - 1] : null;
      const activeId =
        phase === 'travel_backtrack' && travelToId !== null
          ? travelToId
          : currentActiveId;
      const depth =
        activeId !== null
          ? dfsDepth[activeId]
          : topFrame
            ? dfsDepth[topFrame.nodeId]
            : Math.max(...dfsDepth);

      setHud({
        playing: isPlaying,
        finished: isFinished,
        rootNodeId,
        activeNodeId: isFinished ? null : activeId,
        depthLevel: depth,
        visitedCount: visitedSet.size,
        stack: dfsStack.map((frame) => frame.nodeId).reverse(),
        statusMessage,
      });
    };

    const resetDfs = (newRootId = 0) => {
      rootNodeId = newRootId;
      nodeStates.fill('unvisited');
      for (const k of edgeStates.keys()) {
        edgeStates.set(k, 'idle');
      }
      dfsStack = [{ nodeId: newRootId, neighborIdx: 0, parentId: null }];
      visitedSet = new Set<number>([newRootId]);
      dfsDepth = new Array<number>(TOTAL_NODES).fill(0);
      currentActiveId = newRootId;
      nodeStates[newRootId] = 'active';
      travelFromId = null;
      travelToId = null;
      phase = 'inspect';
      phaseProgress = 0;
      isPlaying = false;
      isFinished = false;
      pauseAfterCurrentStep = false;
      pulseOrb.visible = false;
      statusMessage = `Root set to N${newRootId} (Level ${graphNodes[newRootId].level}). Ready for DFS.`;
      syncHud();
    };

    resetDfs(0);

    const resolveActiveTravel = () => {
      if (travelFromId === null || travelToId === null) return;

      if (phase === 'travel_forward') {
        const u = travelFromId;
        const v = travelToId;
        pulseOrb.visible = false;
        nodeStates[u] = 'stacked';
        visitedSet.add(v);
        dfsDepth[v] = dfsStack.length;
        dfsStack.push({ nodeId: v, neighborIdx: 0, parentId: u });
        nodeStates[v] = 'active';
        currentActiveId = v;
        travelFromId = null;
        travelToId = null;
        phase = 'inspect';
        phaseProgress = 0;
        statusMessage = `Pushed N${v} (Depth ${dfsDepth[v]}) onto Call Stack.`;
        syncHud();
      } else if (phase === 'travel_skip') {
        const u = travelFromId;
        const v = travelToId;
        pulseOrb.visible = false;
        edgeStates.set(edgeKey(u, v), 'idle');
        travelFromId = null;
        travelToId = null;
        phase = 'inspect';
        phaseProgress = 0;
        statusMessage = `N${u} → N${v}: Already visited (skipped).`;
        syncHud();
      } else if (phase === 'travel_backtrack') {
        const poppedId = travelFromId;
        const parentId = travelToId;
        pulseOrb.visible = false;
        edgeStates.set(edgeKey(poppedId, parentId), 'traversed');
        nodeStates[parentId] = 'active';
        currentActiveId = parentId;
        travelFromId = null;
        travelToId = null;
        phase = 'inspect';
        phaseProgress = 0;
        statusMessage = `Backtracked to N${parentId} (Depth ${dfsDepth[parentId]}).`;
        syncHud();
      }
    };

    const advanceDfsLogic = (dt: number) => {
      if (isFinished) return;

      if (phase === 'inspect') {
        if (dfsStack.length === 0) {
          isFinished = true;
          isPlaying = false;
          pauseAfterCurrentStep = false;
          currentActiveId = null;
          pulseOrb.visible = false;
          phase = 'complete';
          statusMessage = `DFS complete — visited all ${visitedSet.size} / ${TOTAL_NODES} nodes.`;
          syncHud();
          return;
        }

        const top = dfsStack[dfsStack.length - 1];
        const u = top.nodeId;
        currentActiveId = u;
        nodeStates[u] = 'active';

        const neighbors = graphNodes[u].neighbors;
        while (top.neighborIdx < neighbors.length && neighbors[top.neighborIdx] === top.parentId) {
          top.neighborIdx++;
        }

        if (top.neighborIdx < neighbors.length) {
          const v = neighbors[top.neighborIdx];
          top.neighborIdx++;
          const key = edgeKey(u, v);

          if (!visitedSet.has(v)) {
            edgeStates.set(key, 'stacked');
            orbCoreMat.color.setHex(0xa855f7);
            orbHaloMat.color.setHex(0xa855f7);
            pulseOrb.position.copy(graphNodes[u].pos);
            pulseOrb.scale.setScalar(1);
            pulseOrb.visible = true;
            travelFromId = u;
            travelToId = v;
            phase = 'travel_forward';
            phaseProgress = 0;
            statusMessage = `N${u} → N${v}: Plunging deeper...`;
            syncHud();
          } else {
            edgeStates.set(key, 'skipped');
            orbCoreMat.color.setHex(0xf59e0b);
            orbHaloMat.color.setHex(0xf59e0b);
            pulseOrb.position.copy(graphNodes[u].pos);
            pulseOrb.scale.setScalar(1);
            pulseOrb.visible = true;
            travelFromId = u;
            travelToId = v;
            phase = 'travel_skip';
            phaseProgress = 0;
            statusMessage = `N${u} → N${v}: Already visited (skipped)`;
            syncHud();
          }
        } else {
          // Branch exhausted — pop u and backtrack to parent if present
          dfsStack.pop();
          nodeStates[u] = 'visited';

          if (top.parentId !== null) {
            const p = top.parentId;
            orbCoreMat.color.setHex(0x10b981);
            orbHaloMat.color.setHex(0x10b981);
            pulseOrb.position.copy(graphNodes[u].pos);
            pulseOrb.scale.setScalar(1);
            pulseOrb.visible = true;
            travelFromId = u;
            travelToId = p;
            currentActiveId = p;
            phase = 'travel_backtrack';
            phaseProgress = 0;
            statusMessage = `Backtracking N${u} → N${p} (branch done)`;
            syncHud();
          } else {
            isFinished = true;
            isPlaying = false;
            pauseAfterCurrentStep = false;
            currentActiveId = null;
            pulseOrb.visible = false;
            phase = 'complete';
            statusMessage = `DFS complete — visited all ${visitedSet.size} / ${TOTAL_NODES} nodes.`;
            syncHud();
            return;
          }
        }
      }

      if (
        (phase === 'travel_forward' ||
          phase === 'travel_skip' ||
          phase === 'travel_backtrack') &&
        travelFromId !== null &&
        travelToId !== null
      ) {
        phaseProgress += dt * waveSpeedRef.current * 2.15;
        const clamped = Math.min(1, phaseProgress);
        pulseOrb.position.lerpVectors(
          graphNodes[travelFromId].pos,
          graphNodes[travelToId].pos,
          clamped,
        );
        pulseOrb.scale.setScalar(1 + Math.sin(clamped * Math.PI) * 0.35);

        if (phaseProgress >= 1) {
          resolveActiveTravel();
          if (pauseAfterCurrentStep) {
            pauseAfterCurrentStep = false;
            isPlaying = false;
            syncHud();
          }
        }
      }
    };

    const reticle = createFloorReticle(5.8);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(graphGroup, 0.35, 5.8);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(graphGroup, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(graphGroup, reticle);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTimestamp = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;

        const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
        lastTimestamp = now;

        let stillAnimating = false;

        if (isPlaying || pauseAfterCurrentStep) {
          advanceDfsLogic(dt);
          stillAnimating = true;
        }

        // Smooth node color/scale lerping (0.16)
        const nodeAlpha = isSoftwareGl ? 0.35 : 0.16;
        for (let i = 0; i < TOTAL_NODES; i++) {
          const st = NODE_STYLE[nodeStates[i]];
          const cMat = nodeCoreMats[i];
          const rMat = nodeRingMats[i];
          const grp = nodeGroups[i];

          cMat.color.lerp(st.base, nodeAlpha);
          cMat.emissive.lerp(st.emissive, nodeAlpha);
          rMat.color.lerp(st.ring, nodeAlpha);

          const curScale = grp.scale.x;
          const nextScale = curScale + (st.scale - curScale) * nodeAlpha;
          grp.scale.setScalar(nextScale);

          if (
            Math.abs(nextScale - st.scale) > 0.002 ||
            Math.abs(cMat.color.r - st.base.r) > 0.005 ||
            Math.abs(cMat.color.g - st.base.g) > 0.005 ||
            Math.abs(cMat.color.b - st.base.b) > 0.005
          ) {
            stillAnimating = true;
          }
        }

        // Smooth edge color lerping (0.18)
        const edgeAlpha = isSoftwareGl ? 0.38 : 0.18;
        for (const [key, eMat] of edgeMats.entries()) {
          const est = EDGE_STYLE[edgeStates.get(key) ?? 'idle'];
          eMat.color.lerp(est.color, edgeAlpha);
          eMat.emissive.lerp(est.emissive, edgeAlpha);
          if (
            Math.abs(eMat.color.r - est.color.r) > 0.005 ||
            Math.abs(eMat.color.g - est.color.g) > 0.005 ||
            Math.abs(eMat.color.b - est.color.b) > 0.005
          ) {
            stillAnimating = true;
          }
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, graphGroup, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, graphGroup, liveArActiveRef.current && !isSoftwareGl, 0)) {
          stillAnimating = true;
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          stillAnimating = true;
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (disposed) return;
          if (stillAnimating || renderDirty) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    controllerRef.current = {
      togglePlay: () => {
        if (isFinished) {
          resetDfs(rootNodeId);
        }
        pauseAfterCurrentStep = false;
        isPlaying = !isPlaying;
        lastTimestamp = performance.now();
        syncHud();
        requestRender();
      },
      stepOnce: () => {
        if (isFinished) return;
        isPlaying = false;
        if (
          phase === 'travel_forward' ||
          phase === 'travel_skip' ||
          phase === 'travel_backtrack'
        ) {
          resolveActiveTravel();
        }
        pauseAfterCurrentStep = true;
        lastTimestamp = performance.now();
        requestRender();
      },
      reset: (rootId = 0) => {
        resetDfs(rootId);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(graphGroup, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(graphGroup, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), graphGroup, false, 0);
        }
        requestRender();
      },
      smoothResetView: () => {
        smoothReset.start(camera, controls, defaultCamPos, defaultCamTarget, isSoftwareGl);
        requestRender();
      },
    };

    const onControlsStart = () => {
      smoothReset.cancel();
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);
    const unregisterHandGesture = registerGestureListener((delta) => {
      smoothReset.cancel();
      applyThreeOrbitGesture(camera, controls, delta);
      requestRender();
    });

    // Click any node to set it as the new DFS root
    const raycaster = new THREE.Raycaster();
    let downX = 0;
    let downY = 0;
    let downBtn = -1;
    let lastHoverCheck = 0;

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      downBtn = e.button;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (downBtn !== 0 && e.pointerType === 'mouse') return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);

      if (hits.length > 0) {
        const hitId = hits[0].object.userData.nodeId as number | undefined;
        if (hitId !== undefined) {
          resetDfs(hitId);
          requestRender();
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 45) return;
      lastHoverCheck = now;

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const handleResize = () => {
      const w = containerEl.clientWidth;
      const h = containerEl.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(containerEl);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      unregisterHandGesture();
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      controls.dispose();
      reticle.dispose();

      for (const g of new Set(geometries)) {
        g.dispose();
      }
      for (const m of new Set(materials)) {
        m.dispose();
      }

      renderer.dispose();

      if (renderer.domElement.parentNode === containerEl) {
        containerEl.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    controllerRef.current?.togglePlay();
  }, []);

  const handleStep = useCallback(() => {
    controllerRef.current?.stepOnce();
  }, []);

  const handleReset = useCallback(() => {
    controllerRef.current?.reset(0);
  }, []);

  useEffect(() => {
    controllerRef.current?.syncFloorReticle(floorReticle);
  }, [floorReticle]);

  useEffect(() => {
    controllerRef.current?.syncXRay(xRay);
  }, [xRay]);

  useEffect(() => {
    controllerRef.current?.syncDropIn(dropInAnimation);
  }, [dropInAnimation]);

  useEffect(() => {
    controllerRef.current?.syncLiveAr(liveArActive);
  }, [liveArActive]);

  useHandResetListener(() => {
    controllerRef.current?.smoothResetView();
  });

  const backdropActive = cameraBackdrop !== 'off';
  const bgClass = backdropActive
    ? 'bg-transparent'
    : 'bg-[radial-gradient(circle_at_50%_45%,#0e1622_0%,#070b11_75%)]';

  return (
    <div className={`relative z-10 flex w-full h-full min-h-[560px] flex-1 overflow-hidden ${bgClass}`}>
      <div
        ref={containerRef}
        data-testid="dfs-viewport"
        className={`relative w-full h-full min-h-[560px] flex-1 overflow-hidden select-none ${bgClass}`}
      />

      {/* DFS Controls & Telemetry HUD */}
      <aside
        aria-label="DFS traversal controls and telemetry"
        style={{ top: `${Math.max(76, topOffsetPx + 8)}px` }}
        className="pointer-events-auto absolute right-4 z-10 flex w-[285px] flex-col gap-3 rounded-2xl border border-white/12 bg-[#0b111c]/92 p-3.5 shadow-2xl sm:right-5 sm:w-[305px]"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-semibold tracking-wider text-purple-400 uppercase">
              8-Level · 46 Nodes
            </div>
            <h2 className="text-sm font-semibold text-slate-100">
              Depth-First Search
            </h2>
          </div>
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 tabular-nums">
            {hud.visitedCount} / {TOTAL_NODES}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-xs">
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
            <div className="text-[10px] text-slate-400">Depth Level</div>
            <div className="mt-0.5 font-mono font-semibold text-purple-300 tabular-nums">
              Level {hud.depthLevel}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
            <div className="text-[10px] text-slate-400">Active Node</div>
            <div className="mt-0.5 font-mono font-semibold text-amber-300">
              {hud.activeNodeId !== null ? `N${hud.activeNodeId}` : 'Done'}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
            <div className="text-[10px] text-slate-400">Visited</div>
            <div className="mt-0.5 font-mono font-semibold text-emerald-300 tabular-nums">
              {hud.visitedCount} / {TOTAL_NODES}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            className={`min-h-[34px] cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
              hud.playing
                ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                : 'border-purple-400/60 bg-purple-500/20 text-purple-200 hover:bg-purple-500/30'
            }`}
          >
            {hud.playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            disabled={hud.finished}
            onClick={handleStep}
            className="min-h-[34px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-slate-100 transition-colors hover:border-purple-400 hover:text-purple-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Step
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[34px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-slate-300"
          >
            Reset
          </button>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="dfs-speed-slider" className="font-medium text-slate-300">
              Wave Speed
            </label>
            <span className="font-mono tabular-nums text-purple-300">
              {waveSpeed.toFixed(1)}×
            </span>
          </div>
          <input
            id="dfs-speed-slider"
            type="range"
            min={0.4}
            max={3.0}
            step={0.1}
            value={waveSpeed}
            onChange={(e) => setWaveSpeed(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer accent-purple-400"
          />
        </div>

        <p className="rounded-lg border border-white/8 bg-white/[0.02] px-2.5 py-1.5 text-[11px] leading-snug text-slate-300">
          {hud.statusMessage}
        </p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-300">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#facc15]" />
            Active
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#a855f7]" />
            Stacked
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#10b981]" />
            Visited
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#64748b]" />
            Unvisited
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#f59e0b]" />
            Skipped
          </span>
        </div>

        <p className="text-[10.5px] text-slate-400">
          Click any node to start DFS from that vertex · Drag to orbit
        </p>
      </aside>

      {/* Bottom Live LIFO Call Stack (Top -> Bottom) Chip Strip */}
      <div
        aria-label="LIFO Call Stack"
        style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
        className="pointer-events-auto absolute left-1/2 z-10 flex w-[min(780px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-2 rounded-2xl border border-white/12 bg-[#0b111c]/92 px-3.5 py-2.5 shadow-2xl"
      >
        <div className="shrink-0 pr-1 text-[10.5px] font-semibold tracking-wider text-slate-300 uppercase">
          LIFO Call Stack <span className="text-slate-500">(Top → Bottom)</span>
        </div>
        <div className="flex flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
          {hud.stack.length === 0 ? (
            <span className="font-mono text-xs text-slate-500">[ empty ]</span>
          ) : (
            hud.stack.map((nId, idx) => (
              <span
                key={`${nId}-${idx}`}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${
                  idx === 0
                    ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                    : 'border-purple-400/35 bg-purple-500/15 text-purple-200'
                }`}
              >
                {idx === 0 && (
                  <span className="text-[9px] font-bold tracking-wider text-amber-300 uppercase">
                    Top
                  </span>
                )}
                N{nId}
              </span>
            ))
          )}
        </div>
      </div>

      {contextLost && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#070b11]/95 text-slate-200 text-sm">
          3D graphics context interrupted. Restoring DFS viewport...
        </div>
      )}
    </div>
  );
}
