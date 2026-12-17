import * as THREE from 'three';
import { createSteelShieldMaterial } from '../materials';
import { createChipLabelTexture } from '../textures';
import { ModelResourceTracker } from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildTransformerModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'transformer_model';

  const steelMat = tracker.mat(createSteelShieldMaterial());
  const makeStageMat = (hex: number, tex?: THREE.Texture) =>
    tracker.mat(
      new THREE.MeshPhysicalMaterial({
        color: tex ? 0xffffff : hex,
        map: tex ?? null,
        roughness: 0.35,
        metalness: 0.25,
        clearcoat: 0.3,
      }),
    );

  // 1. Token Embeddings + Positional Encoding (Base slab at Y = 0.25)
  const embGroup = new THREE.Group();
  const embTex = tracker.tex(
    createChipLabelTexture('EMBEDDINGS + PE', 'd_model = 512', maxAnisotropy, '#0f2942', '#bae6fd'),
  );
  const embTopMat = makeStageMat(0x0284c7, embTex);
  const embSideMat = makeStageMat(0x0369a1);
  const embGeo = tracker.geo(new THREE.BoxGeometry(2.8, 0.28, 1.55));
  const embSlab = new THREE.Mesh(embGeo, [
    embSideMat,
    embSideMat,
    embTopMat,
    embSideMat,
    embSideMat,
    embSideMat,
  ]);
  embSlab.position.set(0, 0.25, 0);
  embGroup.add(embSlab);

  // Sinusoidal Positional Encoding wave tube across front edge
  const wavePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    wavePts.push(new THREE.Vector3(-1.2 + t * 2.4, 0.44 + Math.sin(t * Math.PI * 4) * 0.08, 0.65));
  }
  const waveGeo = tracker.geo(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wavePts), 32, 0.025, 8, false),
  );
  embGroup.add(new THREE.Mesh(waveGeo, steelMat));
  root.add(embGroup);

  // 2. Query (Q) / Key (K) / Value (V) Projection Blocks
  const qkvGroup = new THREE.Group();
  const qkvSpecs = [
    { label: 'QUERY (Q)', sub: 'W_Q', x: -0.95, bg: '#3b1d5e', fg: '#e9d5ff', side: 0x6d28d9 },
    { label: 'KEY (K)', sub: 'W_K', x: 0, bg: '#1e3a5f', fg: '#bae6fd', side: 0x0284c7 },
    { label: 'VALUE (V)', sub: 'W_V', x: 0.95, bg: '#134e4a', fg: '#a7f3d0', side: 0x0d9488 },
  ];
  const projGeo = tracker.geo(new THREE.BoxGeometry(0.8, 0.3, 1.3));
  for (const s of qkvSpecs) {
    const tex = tracker.tex(
      createChipLabelTexture(s.label, s.sub, maxAnisotropy, s.bg, s.fg, 256, 256),
    );
    const topMat = makeStageMat(s.side, tex);
    const sideMat = makeStageMat(s.side);
    const block = new THREE.Mesh(projGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    block.position.set(s.x, 0.78, 0);
    qkvGroup.add(block);
  }
  root.add(qkvGroup);

  // 3. Multi-Head Attention Matrix & 4 Attention Heads
  const attnGroup = new THREE.Group();
  const headBaseGeo = tracker.geo(new THREE.BoxGeometry(0.54, 0.34, 1.25));
  const headMat = makeStageMat(0x2563eb);
  const gridCellGeo = tracker.geo(new THREE.BoxGeometry(0.11, 0.04, 0.11));

  for (let h = 0; h < 4; h++) {
    const hx = -1.05 + h * 0.7;
    const headMesh = new THREE.Mesh(headBaseGeo, headMat);
    headMesh.position.set(hx, 1.32, 0);
    attnGroup.add(headMesh);

    // 3x3 Attention score heat cells on top of each head
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const strong = (r + c + h) % 3 === 0;
        const cellMat = makeStageMat(strong ? 0x38bdf8 : 0x1e293b);
        const cell = new THREE.Mesh(gridCellGeo, cellMat);
        cell.position.set(hx - 0.14 + c * 0.14, 1.51, -0.25 + r * 0.25);
        attnGroup.add(cell);
      }
    }
  }
  root.add(attnGroup);

  // 4. Add & Norm (Residual Skip Path + LayerNorm)
  const normGroup = new THREE.Group();
  const normTex = tracker.tex(
    createChipLabelTexture('ADD & NORM', 'RESIDUAL + LN', maxAnisotropy, '#451a03', '#fde68a'),
  );
  const normTopMat = makeStageMat(0xd97706, normTex);
  const normSideMat = makeStageMat(0xb45309);
  const normGeo = tracker.geo(new THREE.BoxGeometry(2.65, 0.22, 1.35));
  const normMesh = new THREE.Mesh(normGeo, [
    normSideMat,
    normSideMat,
    normTopMat,
    normSideMat,
    normSideMat,
    normSideMat,
  ]);
  normMesh.position.set(0, 1.84, 0);
  normGroup.add(normMesh);

  // Residual bypass arc along side
  const skipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.45, 0.45, 0),
    new THREE.Vector3(-1.82, 1.15, 0),
    new THREE.Vector3(-1.45, 1.84, 0),
  ]);
  const skipGeo = tracker.geo(new THREE.TubeGeometry(skipCurve, 28, 0.04, 10, false));
  normGroup.add(new THREE.Mesh(skipGeo, makeStageMat(0xf59e0b)));
  root.add(normGroup);

  // 5. Feed-Forward Network (FFN) Two-Stage MLP Block
  const ffnGroup = new THREE.Group();
  const ffnTex = tracker.tex(
    createChipLabelTexture('FEED-FORWARD', 'MLP 512 → 2048 → 512', maxAnisotropy, '#064e3b', '#a7f3d0'),
  );
  const ffnTopMat = makeStageMat(0x059669, ffnTex);
  const ffnSideMat = makeStageMat(0x047857);
  const ffnGeo = tracker.geo(new THREE.BoxGeometry(2.75, 0.34, 1.4));
  const ffnMesh = new THREE.Mesh(ffnGeo, [
    ffnSideMat,
    ffnSideMat,
    ffnTopMat,
    ffnSideMat,
    ffnSideMat,
    ffnSideMat,
  ]);
  ffnMesh.position.set(0, 2.34, 0);
  ffnGroup.add(ffnMesh);
  root.add(ffnGroup);

  root.position.y = 0.22;

  const parts = [
    tracker.registerPart('tf_embeddings', embGroup, [0, -0.15, 0.65]),
    tracker.registerPart('tf_qkv', qkvGroup, [0, 0.15, -0.45]),
    tracker.registerPart('tf_attention', attnGroup, [0, 0.48, 0.5]),
    tracker.registerPart('tf_add_norm', normGroup, [0, 0.82, -0.35]),
    tracker.registerPart('tf_ffn', ffnGroup, [0, 1.15, 0.25]),
  ];

  return {
    id: 'transformer',
    root,
    parts,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
