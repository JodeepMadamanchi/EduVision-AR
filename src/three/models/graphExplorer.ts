import * as THREE from 'three';
import {
  GRAPH_EDGES,
  GRAPH_NODES,
  getNodeVisitState,
  type NodeVisitState,
  type TraversalMode,
  type TraversalState,
} from '../../hardware/graphTraversal';
import { computeExplodedPosition } from '../../hardware/kinematics';
import { createSteelShieldMaterial } from '../materials';
import { createChipLabelTexture } from '../textures';
import { ModelResourceTracker } from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

const STATE_COLORS: Record<NodeVisitState, number> = {
  unvisited: 0x475569,
  frontier: 0xf59e0b,
  active: 0x38bdf8,
  visited: 0x10b981,
};

const EDGE_DEFAULT_COLOR = 0x64748b;
const EDGE_TRAVERSED_COLOR = 0x34d399;
const EDGE_ACTIVE_COLOR = 0x38bdf8;

const _up = new THREE.Vector3(0, 1, 0);
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();

export function buildGraphExplorerModel(
  mode: TraversalMode,
  maxAnisotropy: number,
): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = `${mode}_graph_model`;

  const ringMat = tracker.mat(createSteelShieldMaterial());
  const sphereGeo = tracker.geo(new THREE.SphereGeometry(0.21, 24, 18));
  const ringGeo = tracker.geo(new THREE.TorusGeometry(0.265, 0.032, 12, 28));
  const badgeGeo = tracker.geo(new THREE.CylinderGeometry(0.12, 0.12, 0.028, 18));
  const edgeGeo = tracker.geo(new THREE.CylinderGeometry(0.03, 0.03, 1, 14));

  const nodeCoreMaterials: THREE.MeshStandardMaterial[] = [];
  const nodeGroups: THREE.Group[] = [];
  const parts = [];

  for (const node of GRAPH_NODES) {
    const grp = new THREE.Group();
    grp.position.set(...node.assembledPos);

    const coreMat = tracker.mat(
      new THREE.MeshPhysicalMaterial({
        color: STATE_COLORS.unvisited,
        roughness: 0.28,
        metalness: 0.18,
        clearcoat: 0.5,
        clearcoatRoughness: 0.15,
      }),
    );
    const core = new THREE.Mesh(sphereGeo, coreMat);
    grp.add(core);

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 4;
    grp.add(ring);

    const badgeTex = tracker.tex(
      createChipLabelTexture(
        `${node.id}`,
        `L${node.level}`,
        maxAnisotropy,
        '#0f172a',
        '#f8fafc',
        128,
        128,
      ),
    );
    const badgeMat = tracker.mat(
      new THREE.MeshStandardMaterial({
        map: badgeTex,
        roughness: 0.4,
        metalness: 0.1,
      }),
    );
    const badge = new THREE.Mesh(badgeGeo, badgeMat);
    badge.position.set(0, 0.225, 0);
    grp.add(badge);

    root.add(grp);
    nodeGroups.push(grp);

    const part = tracker.registerPart(node.partId, grp, node.explodeOffset);
    // Reference the cloned core mesh material after tagPartMeshes
    const clonedCoreMat = core.material as THREE.MeshStandardMaterial;
    nodeCoreMaterials.push(clonedCoreMat);
    parts.push(part);
  }

  // Edges connecting nodes across depth levels
  const edgeMeshes: THREE.Mesh[] = [];
  const edgeMaterials: THREE.MeshStandardMaterial[] = [];

  for (const edge of GRAPH_EDGES) {
    const edgeGrp = new THREE.Group();
    const edgeMat = tracker.mat(
      new THREE.MeshStandardMaterial({
        color: EDGE_DEFAULT_COLOR,
        roughness: 0.35,
        metalness: 0.55,
      }),
    );
    const mesh = new THREE.Mesh(edgeGeo, edgeMat);
    edgeGrp.add(mesh);
    root.add(edgeGrp);

    const part = tracker.registerPart(edge.id, edgeGrp, [0, 0, 0]);
    edgeMeshes.push(mesh);
    edgeMaterials.push(mesh.material as THREE.MeshStandardMaterial);
    parts.push(part);
  }

  const updateEdges = (progress: number) => {
    for (let i = 0; i < GRAPH_EDGES.length; i++) {
      const edge = GRAPH_EDGES[i];
      const nA = GRAPH_NODES[edge.from];
      const nB = GRAPH_NODES[edge.to];
      const pA = computeExplodedPosition(nA.assembledPos, nA.explodeOffset, progress);
      const pB = computeExplodedPosition(nB.assembledPos, nB.explodeOffset, progress);

      _pA.set(pA[0], pA[1], pA[2]);
      _pB.set(pB[0], pB[1], pB[2]);
      _mid.addVectors(_pA, _pB).multiplyScalar(0.5);
      _dir.subVectors(_pB, _pA);
      const dist = _dir.length();

      const mesh = edgeMeshes[i];
      mesh.position.copy(_mid);
      if (dist > 0.001) {
        _dir.normalize();
        _quat.setFromUnitVectors(_up, _dir);
        mesh.quaternion.copy(_quat);
        mesh.scale.set(1, Math.max(0.05, dist - 0.45), 1);
      }
    }
  };

  updateEdges(0);

  const updateTraversal = (state: TraversalState) => {
    for (let i = 0; i < GRAPH_NODES.length; i++) {
      const vState = getNodeVisitState(state, i);
      nodeCoreMaterials[i].color.setHex(STATE_COLORS[vState]);
    }

    const visitedSet = new Set(state.visitedOrder);
    for (let i = 0; i < GRAPH_EDGES.length; i++) {
      const edge = GRAPH_EDGES[i];
      const touchesActive =
        state.activeNode !== null &&
        (edge.from === state.activeNode || edge.to === state.activeNode) &&
        (visitedSet.has(edge.from) || visitedSet.has(edge.to));
      const bothVisited = visitedSet.has(edge.from) && visitedSet.has(edge.to);

      if (touchesActive) {
        edgeMaterials[i].color.setHex(EDGE_ACTIVE_COLOR);
      } else if (bothVisited) {
        edgeMaterials[i].color.setHex(EDGE_TRAVERSED_COLOR);
      } else {
        edgeMaterials[i].color.setHex(EDGE_DEFAULT_COLOR);
      }
    }
  };

  root.position.y = 1.8;

  return {
    id: mode,
    root,
    parts,
    onProgressUpdate: updateEdges,
    updateTraversal,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
