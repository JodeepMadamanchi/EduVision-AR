import * as THREE from 'three';
import {
  createBrushedDarkMetalMaterial,
  createEpoxyIcMaterial,
  createGoldPinMaterial,
  createMattePlasticMaterial,
  createPcbMaterial,
  createSteelShieldMaterial,
} from '../materials';
import {
  createBrushedMetalTextures,
  createChipLabelTexture,
  createPcbTexture,
} from '../textures';
import { ModelResourceTracker, normalizeXYPlanarUVs } from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildDdr4RamModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'ddr4_model';

  const pcbWidth = 6.6;
  const pcbHeight = 1.62;
  const pcbDepth = 0.09;
  const notchCenterX = 0.38; // Characteristic DDR4 off-center alignment notch
  const notchHalfW = 0.09;
  const notchH = 0.22;

  // Shared materials
  const pcbTex = tracker.tex(
    createPcbTexture(
      {
        baseColor: '#13241c',
        traceColor: 'rgba(68, 175, 118, 0.28)',
        width: 1024,
        height: 256,
        seed: 104,
      },
      maxAnisotropy,
    ),
  );
  const pcbMat = tracker.mat(createPcbMaterial(pcbTex, 0.62));
  const goldMat = tracker.mat(createGoldPinMaterial());
  const dramLabelTex = tracker.tex(
    createChipLabelTexture('D9WSM', 'DDR4 2Gx8', maxAnisotropy, '#15181d', '#b8c0cc'),
  );
  const dramMat = tracker.mat(createEpoxyIcMaterial(dramLabelTex));
  const dramSideMat = tracker.mat(createEpoxyIcMaterial());
  const capCeramicMat = tracker.mat(createMattePlasticMaterial(0xb48a5a));
  const solderMat = tracker.mat(createSteelShieldMaterial());

  const hsMetal = createBrushedMetalTextures('#262c35', maxAnisotropy, 'HYPER-RAM DDR4');
  tracker.tex(hsMetal.map);
  tracker.tex(hsMetal.bumpMap);
  const heatsinkMat = tracker.mat(
    createBrushedDarkMetalMaterial(hsMetal.map, hsMetal.bumpMap),
  );
  const heatsinkTrimMat = tracker.mat(createSteelShieldMaterial());

  // 1. DDR4 PCB Substrate (anchored at center)
  const pcbGroup = new THREE.Group();
  const pcbShape = new THREE.Shape();
  const hw = pcbWidth / 2;
  const hh = pcbHeight / 2;
  pcbShape.moveTo(-hw + 0.08, -hh);
  pcbShape.lineTo(notchCenterX - notchHalfW, -hh);
  pcbShape.lineTo(notchCenterX - notchHalfW * 0.75, -hh + notchH);
  pcbShape.lineTo(notchCenterX + notchHalfW * 0.75, -hh + notchH);
  pcbShape.lineTo(notchCenterX + notchHalfW, -hh);
  pcbShape.lineTo(hw - 0.08, -hh);
  pcbShape.lineTo(hw, -hh + 0.08);
  pcbShape.lineTo(hw, hh - 0.08);
  pcbShape.lineTo(hw - 0.08, hh);
  pcbShape.lineTo(-hw + 0.08, hh);
  pcbShape.lineTo(-hw, hh - 0.08);
  pcbShape.lineTo(-hw, -hh + 0.08);
  pcbShape.closePath();

  // Retention side notches
  const pcbGeo = tracker.geo(
    new THREE.ExtrudeGeometry(pcbShape, {
      depth: pcbDepth,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    }),
  );
  pcbGeo.translate(0, 0, -pcbDepth / 2);
  normalizeXYPlanarUVs(pcbGeo, pcbWidth, pcbHeight);

  const pcbMesh = new THREE.Mesh(pcbGeo, pcbMat);
  pcbGroup.add(pcbMesh);
  root.add(pcbGroup);

  // 2. Gold 288-Pin Edge Connector Fingers (front + back instanced for crisp detail)
  const edgeGroup = new THREE.Group();
  const fingerGeo = tracker.geo(new THREE.BoxGeometry(0.028, 0.21, 0.014));
  const pinSlots: number[] = [];
  const totalWidth = pcbWidth - 0.36;
  const step = totalWidth / 144;
  for (let i = 0; i < 144; i++) {
    const px = -totalWidth / 2 + i * step + step * 0.5;
    if (Math.abs(px - notchCenterX) < notchHalfW + 0.04) continue;
    pinSlots.push(px);
  }

  const instancedPins = new THREE.InstancedMesh(
    fingerGeo,
    goldMat,
    pinSlots.length * 2,
  );
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (const px of pinSlots) {
    // Slightly curved outer-edge DIMM contact height profile
    const edgeDrop = Math.abs(px) > 2.6 ? 0.018 : 0;
    dummy.position.set(px, -hh + 0.11 + edgeDrop, pcbDepth / 2 + 0.008);
    dummy.updateMatrix();
    instancedPins.setMatrixAt(idx++, dummy.matrix);

    dummy.position.set(px, -hh + 0.11 + edgeDrop, -pcbDepth / 2 - 0.008);
    dummy.updateMatrix();
    instancedPins.setMatrixAt(idx++, dummy.matrix);
  }
  instancedPins.instanceMatrix.needsUpdate = true;
  instancedPins.computeBoundingSphere();
  edgeGroup.add(instancedPins);
  root.add(edgeGroup);

  // 3. 8 Black DRAM Memory ICs arrayed across the PCB
  const dramGroup = new THREE.Group();
  const icGeo = tracker.geo(new THREE.BoxGeometry(0.56, 0.72, 0.08));
  const icMaterials = [
    dramSideMat,
    dramSideMat,
    dramSideMat,
    dramSideMat,
    dramMat, // +Z face
    dramSideMat,
  ];
  const icXPositions = [-2.65, -1.96, -1.27, -0.58, 0.58, 1.27, 1.96, 2.65];
  const solderBallGeo = tracker.geo(new THREE.BoxGeometry(0.59, 0.75, 0.02));

  for (const x of icXPositions) {
    const ic = new THREE.Mesh(icGeo, icMaterials);
    ic.position.set(x, 0.12, pcbDepth / 2 + 0.045);
    dramGroup.add(ic);

    const baseSubstrate = new THREE.Mesh(solderBallGeo, solderMat);
    baseSubstrate.position.set(x, 0.12, pcbDepth / 2 + 0.008);
    dramGroup.add(baseSubstrate);
  }
  root.add(dramGroup);

  // 4. SPD EEPROM Chip & Surface MLCC Capacitors
  const spdGroup = new THREE.Group();
  const spdTex = tracker.tex(
    createChipLabelTexture('SPD', 'EE1004', maxAnisotropy, '#15181d', '#cbd5e1'),
  );
  const spdTopMat = tracker.mat(createEpoxyIcMaterial(spdTex));
  const spdGeo = tracker.geo(new THREE.BoxGeometry(0.32, 0.36, 0.055));
  const spdChip = new THREE.Mesh(spdGeo, [
    dramSideMat,
    dramSideMat,
    dramSideMat,
    dramSideMat,
    spdTopMat,
    dramSideMat,
  ]);
  spdChip.position.set(0, 0.04, pcbDepth / 2 + 0.036);
  spdGroup.add(spdChip);

  // SMD Capacitors & Termination Resistors arrayed below ICs
  const capBodyGeo = tracker.geo(new THREE.BoxGeometry(0.06, 0.035, 0.03));
  const capEndGeo = tracker.geo(new THREE.BoxGeometry(0.015, 0.038, 0.032));
  for (let i = 0; i < 16; i++) {
    const cx = -2.8 + i * 0.37;
    if (Math.abs(cx) < 0.26) continue;
    const cap = new THREE.Mesh(capBodyGeo, capCeramicMat);
    cap.position.set(cx, -0.4, pcbDepth / 2 + 0.02);
    spdGroup.add(cap);

    const endL = new THREE.Mesh(capEndGeo, solderMat);
    endL.position.set(cx - 0.028, -0.4, pcbDepth / 2 + 0.02);
    spdGroup.add(endL);

    const endR = new THREE.Mesh(capEndGeo, solderMat);
    endR.position.set(cx + 0.028, -0.4, pcbDepth / 2 + 0.02);
    spdGroup.add(endR);
  }
  root.add(spdGroup);

  // 5. Front & Back Brushed Aluminum Heat Spreader Plates
  const buildHeatSpreader = (zSign: 1 | -1) => {
    const hsGroup = new THREE.Group();
    const plateShape = new THREE.Shape();
    const pw = 6.72;
    const ph = 1.66;
    plateShape.moveTo(-pw / 2, -0.48);
    plateShape.lineTo(pw / 2, -0.48);
    plateShape.lineTo(pw / 2, ph / 2 + 0.14);
    plateShape.lineTo(1.85, ph / 2 + 0.14);
    plateShape.lineTo(1.55, ph / 2 + 0.28);
    plateShape.lineTo(-1.55, ph / 2 + 0.28);
    plateShape.lineTo(-1.85, ph / 2 + 0.14);
    plateShape.lineTo(-pw / 2, ph / 2 + 0.14);
    plateShape.closePath();

    const plateGeo = tracker.geo(
      new THREE.ExtrudeGeometry(plateShape, {
        depth: 0.09,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2,
      }),
    );
    normalizeXYPlanarUVs(plateGeo, pw, ph + 0.4);

    const plate = new THREE.Mesh(plateGeo, heatsinkMat);
    plate.position.set(0, 0.06, zSign > 0 ? pcbDepth / 2 + 0.11 : -pcbDepth / 2 - 0.2);
    hsGroup.add(plate);

    // Machined chamfer accent rib along the top fin
    const ribGeo = tracker.geo(new THREE.BoxGeometry(3.0, 0.07, 0.035));
    const rib = new THREE.Mesh(ribGeo, heatsinkTrimMat);
    rib.position.set(0, ph / 2 + 0.31, zSign > 0 ? pcbDepth / 2 + 0.165 : -pcbDepth / 2 - 0.165);
    hsGroup.add(rib);

    return hsGroup;
  };

  const frontHsGroup = buildHeatSpreader(1);
  const backHsGroup = buildHeatSpreader(-1);
  root.add(frontHsGroup);
  root.add(backHsGroup);

  // Center the module vertically above studio floor
  root.position.y = 0.95;

  const parts = [
    tracker.registerPart('ddr4_pcb', pcbGroup, [0, 0, 0]),
    tracker.registerPart('ddr4_edge_connector', edgeGroup, [0, -0.42, 0]),
    tracker.registerPart('ddr4_dram_ics', dramGroup, [0, 0, 0.72]),
    tracker.registerPart('ddr4_spd_caps', spdGroup, [0, -0.2, 0.42]),
    tracker.registerPart('ddr4_heatsink_front', frontHsGroup, [0, 0, 1.55]),
    tracker.registerPart('ddr4_heatsink_back', backHsGroup, [0, 0, -1.55]),
  ];

  return {
    id: 'ddr4',
    root,
    parts,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
