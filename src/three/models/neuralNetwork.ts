import * as THREE from 'three';
import { computeExplodedPosition } from '../../hardware/kinematics';
import { createSteelShieldMaterial } from '../materials';
import { ModelResourceTracker } from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildNeuralNetworkModel(): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'neural_net_model';

  const nodeGeo = tracker.geo(new THREE.SphereGeometry(0.2, 22, 18));
  const collarGeo = tracker.geo(new THREE.TorusGeometry(0.24, 0.03, 10, 24));
  const synapseGeo = tracker.geo(new THREE.CylinderGeometry(0.022, 0.022, 1, 10));

  const ringMat = tracker.mat(createSteelShieldMaterial());
  const makeNodeMat = (hex: number) =>
    tracker.mat(
      new THREE.MeshPhysicalMaterial({
        color: hex,
        roughness: 0.26,
        metalness: 0.16,
        clearcoat: 0.55,
      }),
    );

  const inputMat = makeNodeMat(0x0ea5e9);
  const hidden1Mat = makeNodeMat(0x8b5cf6);
  const hidden2Mat = makeNodeMat(0x6366f1);
  const outputMat = makeNodeMat(0x10b981);

  const posWeightMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.35,
      metalness: 0.4,
      transparent: true,
      opacity: 0.78,
    }),
  );
  const negWeightMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.35,
      metalness: 0.4,
      transparent: true,
      opacity: 0.72,
    }),
  );

  const layerConfigs = [
    {
      partId: 'nn_input',
      count: 4,
      x: -1.8,
      explodeX: -1.4,
      explodeY: 0,
      mat: inputMat,
    },
    {
      partId: 'nn_hidden1',
      count: 5,
      x: -0.6,
      explodeX: -0.45,
      explodeY: 0.18,
      mat: hidden1Mat,
    },
    {
      partId: 'nn_hidden2',
      count: 4,
      x: 0.6,
      explodeX: 0.45,
      explodeY: -0.18,
      mat: hidden2Mat,
    },
    {
      partId: 'nn_output',
      count: 3,
      x: 1.8,
      explodeX: 1.4,
      explodeY: 0,
      mat: outputMat,
    },
  ] as const;

  const layerNodeCoords: Array<
    Array<{ base: [number, number, number]; explode: [number, number, number] }>
  > = [];
  const parts = [];

  for (const cfg of layerConfigs) {
    const grp = new THREE.Group();
    const coords: Array<{
      base: [number, number, number];
      explode: [number, number, number];
    }> = [];

    const spacing = 0.68;
    const totalH = (cfg.count - 1) * spacing;
    for (let i = 0; i < cfg.count; i++) {
      const y = totalH / 2 - i * spacing;
      const z = ((i % 2) - 0.5) * 0.42;

      const node = new THREE.Mesh(nodeGeo, cfg.mat);
      node.position.set(cfg.x, y, z);
      grp.add(node);

      const collar = new THREE.Mesh(collarGeo, ringMat);
      collar.position.set(cfg.x, y, z);
      collar.rotation.y = Math.PI / 2;
      grp.add(collar);

      coords.push({
        base: [cfg.x, y, z],
        explode: [cfg.explodeX, cfg.explodeY, 0],
      });
    }

    root.add(grp);
    layerNodeCoords.push(coords);
    parts.push(tracker.registerPart(cfg.partId, grp, [cfg.explodeX, cfg.explodeY, 0]));
  }

  // Synapse connection bundles between consecutive layers
  interface SynapseEdgeRef {
    mesh: THREE.Mesh;
    fromLayer: number;
    fromIdx: number;
    toLayer: number;
    toIdx: number;
    bundleOffset: [number, number, number];
  }
  const synapseRefs: SynapseEdgeRef[] = [];

  const bundleDefs: Array<{
    partId: string;
    fromLayer: number;
    toLayer: number;
    explodeOffset: [number, number, number];
  }> = [
    { partId: 'nn_synapses_1', fromLayer: 0, toLayer: 1, explodeOffset: [-0.92, 0.35, 0.65] },
    { partId: 'nn_synapses_2', fromLayer: 1, toLayer: 2, explodeOffset: [0, -0.35, -0.65] },
    { partId: 'nn_synapses_3', fromLayer: 2, toLayer: 3, explodeOffset: [0.92, 0.35, 0.65] },
  ];

  const _up = new THREE.Vector3(0, 1, 0);
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _mid = new THREE.Vector3();
  const _quat = new THREE.Quaternion();

  for (const bDef of bundleDefs) {
    const bundleGrp = new THREE.Group();
    const srcCoords = layerNodeCoords[bDef.fromLayer];
    const dstCoords = layerNodeCoords[bDef.toLayer];

    for (let i = 0; i < srcCoords.length; i++) {
      for (let j = 0; j < dstCoords.length; j++) {
        const positive = (i + j) % 3 !== 0;
        const mesh = new THREE.Mesh(synapseGeo, positive ? posWeightMat : negWeightMat);
        bundleGrp.add(mesh);
        synapseRefs.push({
          mesh,
          fromLayer: bDef.fromLayer,
          fromIdx: i,
          toLayer: bDef.toLayer,
          toIdx: j,
          bundleOffset: bDef.explodeOffset,
        });
      }
    }

    root.add(bundleGrp);
    parts.push(tracker.registerPart(bDef.partId, bundleGrp, bDef.explodeOffset));
  }

  const updateSynapses = (progress: number) => {
    for (const ref of synapseRefs) {
      const src = layerNodeCoords[ref.fromLayer][ref.fromIdx];
      const dst = layerNodeCoords[ref.toLayer][ref.toIdx];

      // Note: bundleGrp itself is already translated by bundleOffset * progress,
      // so compute local endpoints relative to bundleGrp!
      const pA = computeExplodedPosition(src.base, src.explode, progress);
      const pB = computeExplodedPosition(dst.base, dst.explode, progress);
      const offX = ref.bundleOffset[0] * progress;
      const offY = ref.bundleOffset[1] * progress;
      const offZ = ref.bundleOffset[2] * progress;

      _a.set(pA[0] - offX, pA[1] - offY, pA[2] - offZ);
      _b.set(pB[0] - offX, pB[1] - offY, pB[2] - offZ);

      _mid.addVectors(_a, _b).multiplyScalar(0.5);
      _dir.subVectors(_b, _a);
      const dist = _dir.length();

      ref.mesh.position.copy(_mid);
      if (dist > 0.001) {
        _dir.normalize();
        _quat.setFromUnitVectors(_up, _dir);
        ref.mesh.quaternion.copy(_quat);
        ref.mesh.scale.set(1, Math.max(0.05, dist - 0.42), 1);
      }
    }
  };

  updateSynapses(0);
  root.position.y = 1.45;

  return {
    id: 'neural_net',
    root,
    parts,
    onProgressUpdate: updateSynapses,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
