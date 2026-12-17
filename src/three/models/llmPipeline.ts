import * as THREE from 'three';
import { createGoldPinMaterial, createSteelShieldMaterial } from '../materials';
import { createChipLabelTexture } from '../textures';
import { ModelResourceTracker } from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildLlmPipelineModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'llm_pipeline_model';

  const steelMat = tracker.mat(createSteelShieldMaterial());
  const goldMat = tracker.mat(createGoldPinMaterial());
  const makeMat = (hex: number, tex?: THREE.Texture) =>
    tracker.mat(
      new THREE.MeshPhysicalMaterial({
        color: tex ? 0xffffff : hex,
        map: tex ?? null,
        roughness: 0.34,
        metalness: 0.24,
        clearcoat: 0.32,
      }),
    );

  // 1. Tokenizer & Vocabulary Embedding Table (left stage)
  const tokGroup = new THREE.Group();
  const tokTex = tracker.tex(
    createChipLabelTexture('TOKENIZER', 'BPE + EMBED', maxAnisotropy, '#0c2d48', '#bae6fd', 256, 256),
  );
  const tokTop = makeMat(0x0284c7, tokTex);
  const tokSide = makeMat(0x0369a1);
  const tokGeo = tracker.geo(new THREE.BoxGeometry(0.82, 1.45, 1.75));
  const tokBlock = new THREE.Mesh(tokGeo, [tokSide, tokSide, tokTop, tokSide, tokSide, tokSide]);
  tokBlock.position.set(-1.75, 0.85, 0);
  tokGroup.add(tokBlock);

  // Incoming subword token tiles
  const tileGeo = tracker.geo(new THREE.BoxGeometry(0.22, 0.22, 0.28));
  for (let i = 0; i < 4; i++) {
    const tile = new THREE.Mesh(tileGeo, goldMat);
    tile.position.set(-2.36, 0.4 + i * 0.32, -0.45 + i * 0.3);
    tokGroup.add(tile);
  }
  root.add(tokGroup);

  // 2. Stacked Transformer Decoder Blocks (4 layered slabs in center)
  const stackGroup = new THREE.Group();
  const decTex = tracker.tex(
    createChipLabelTexture('DECODER ×N', 'CAUSAL ATTN', maxAnisotropy, '#2e1065', '#ddd6fe', 256, 256),
  );
  const decTop = makeMat(0x7c3aed, decTex);
  const decSide = makeMat(0x5b21b6);
  const decGeo = tracker.geo(new THREE.BoxGeometry(0.28, 1.6, 1.85));

  for (let i = 0; i < 4; i++) {
    const layer = new THREE.Mesh(decGeo, [decSide, decSide, decTop, decSide, decSide, decSide]);
    layer.position.set(-0.68 + i * 0.42, 0.92, 0);
    stackGroup.add(layer);
  }

  // Residual highway spine across decoder stack
  const spineGeo = tracker.geo(new THREE.CylinderGeometry(0.05, 0.05, 1.85, 12));
  spineGeo.rotateZ(Math.PI / 2);
  const spine = new THREE.Mesh(spineGeo, steelMat);
  spine.position.set(-0.05, 1.76, 0);
  stackGroup.add(spine);
  root.add(stackGroup);

  // 3. Final LayerNorm & LM Head Linear Projection
  const lmHeadGroup = new THREE.Group();
  const lmTex = tracker.tex(
    createChipLabelTexture('LM HEAD', 'LOGITS W_U', maxAnisotropy, '#451a03', '#fde68a', 256, 256),
  );
  const lmTop = makeMat(0xd97706, lmTex);
  const lmSide = makeMat(0xb45309);
  const lmGeo = tracker.geo(new THREE.BoxGeometry(0.62, 1.65, 1.95));
  const lmMesh = new THREE.Mesh(lmGeo, [lmSide, lmSide, lmTop, lmSide, lmSide, lmSide]);
  lmMesh.position.set(1.18, 0.95, 0);
  lmHeadGroup.add(lmMesh);
  root.add(lmHeadGroup);

  // 4. Softmax Token Probability & Next-Token Sampling Stage
  const softmaxGroup = new THREE.Group();
  const basePlateGeo = tracker.geo(new THREE.BoxGeometry(0.75, 0.16, 1.85));
  const basePlate = new THREE.Mesh(basePlateGeo, steelMat);
  basePlate.position.set(2.15, 0.18, 0);
  softmaxGroup.add(basePlate);

  const barHeights = [0.35, 1.38, 0.62, 0.24, 0.88];
  for (let i = 0; i < barHeights.length; i++) {
    const h = barHeights[i];
    const isTopToken = i === 1;
    const barGeo = tracker.geo(new THREE.BoxGeometry(0.38, h, 0.24));
    const barMat = makeMat(isTopToken ? 0x10b981 : 0x38bdf8);
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.set(2.15, 0.26 + h / 2, -0.68 + i * 0.34);
    softmaxGroup.add(bar);
  }

  // Output sampled token beacon cube hovering above winning bar
  const tokenOutGeo = tracker.geo(new THREE.BoxGeometry(0.32, 0.32, 0.32));
  const tokenOut = new THREE.Mesh(tokenOutGeo, makeMat(0x34d399));
  tokenOut.position.set(2.15, 1.95, -0.34);
  tokenOut.rotation.y = Math.PI / 4;
  softmaxGroup.add(tokenOut);
  root.add(softmaxGroup);

  root.position.y = 0.25;

  const parts = [
    tracker.registerPart('llm_tokenizer', tokGroup, [-1.1, 0, 0]),
    tracker.registerPart('llm_decoder_stack', stackGroup, [-0.15, 0.2, 0.3]),
    tracker.registerPart('llm_lm_head', lmHeadGroup, [0.7, 0, -0.15]),
    tracker.registerPart('llm_softmax', softmaxGroup, [1.4, 0.15, 0]),
  ];

  return {
    id: 'llm',
    root,
    parts,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
