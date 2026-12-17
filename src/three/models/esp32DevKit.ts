import * as THREE from 'three';
import {
  createEpoxyIcMaterial,
  createGoldPinMaterial,
  createMattePlasticMaterial,
  createPcbMaterial,
  createSteelShieldMaterial,
} from '../materials';
import {
  createChipLabelTexture,
  createEspRfShieldTexture,
  createPcbTexture,
} from '../textures';
import {
  addMountingHoles,
  createRoundedRectShape,
  ModelResourceTracker,
  normalizeXYPlanarUVs,
} from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildEsp32DevKitModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'esp32_model';

  const pcbW = 2.05;
  const pcbL = 3.85;
  const pcbT = 0.09;

  // Materials
  const pcbTex = tracker.tex(
    createPcbTexture(
      {
        baseColor: '#15181e',
        traceColor: 'rgba(130, 148, 175, 0.18)',
        silkscreenText: 'ESP32 DEVKIT V1',
        silkscreenSubtext: 'DOIT · 30-PIN',
        width: 512,
        height: 1024,
        seed: 32,
      },
      maxAnisotropy,
    ),
  );
  const pcbMat = tracker.mat(createPcbMaterial(pcbTex, 0.72));
  const goldMat = tracker.mat(createGoldPinMaterial());
  const steelMat = tracker.mat(createSteelShieldMaterial());
  const blackPlasticMat = tracker.mat(createMattePlasticMaterial(0x16191f));
  const buttonCapMat = tracker.mat(createMattePlasticMaterial(0xd6dce5));
  const ledRedMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.2,
      metalness: 0.1,
    }),
  );

  const rfTex = tracker.tex(createEspRfShieldTexture(maxAnisotropy));
  const rfShieldMat = tracker.mat(createSteelShieldMaterial(rfTex));
  const cpTex = tracker.tex(
    createChipLabelTexture('CP2102', 'SILABS USB', maxAnisotropy, '#16191f', '#cbd5e1'),
  );
  const cpMat = tracker.mat(createEpoxyIcMaterial(cpTex));
  const amsTex = tracker.tex(
    createChipLabelTexture('AMS1117', '3.3V REG', maxAnisotropy, '#16191f', '#cbd5e1'),
  );
  const amsMat = tracker.mat(createEpoxyIcMaterial(amsTex));
  const icSideMat = tracker.mat(createEpoxyIcMaterial());

  // 1. Dark Matte PCB Carrier (horizontal XZ plane)
  const pcbGroup = new THREE.Group();
  const pcbShape = createRoundedRectShape(pcbW, pcbL, 0.1);
  addMountingHoles(
    pcbShape,
    [
      [-pcbW / 2 + 0.18, -pcbL / 2 + 0.18],
      [pcbW / 2 - 0.18, -pcbL / 2 + 0.18],
      [-pcbW / 2 + 0.18, pcbL / 2 - 0.18],
      [pcbW / 2 - 0.18, pcbL / 2 - 0.18],
    ],
    0.055,
  );
  const pcbGeo = tracker.geo(
    new THREE.ExtrudeGeometry(pcbShape, {
      depth: pcbT,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    }),
  );
  normalizeXYPlanarUVs(pcbGeo, pcbW, pcbL);
  pcbGeo.rotateX(-Math.PI / 2);

  const pcbMesh = new THREE.Mesh(pcbGeo, pcbMat);
  pcbGroup.add(pcbMesh);

  // Small status LED on PCB
  const ledGeo = tracker.geo(new THREE.BoxGeometry(0.11, 0.04, 0.07));
  const pwrLed = new THREE.Mesh(ledGeo, ledRedMat);
  pwrLed.position.set(-0.55, pcbT + 0.02, 1.38);
  pcbGroup.add(pwrLed);

  root.add(pcbGroup);

  // 2. Silver ESP-WROOM-32 RF Shield Module (daughter board + meander antenna + stamped RF can)
  const rfGroup = new THREE.Group();
  const daughterGeo = tracker.geo(new THREE.BoxGeometry(1.36, 0.05, 1.92));
  const daughterPcb = new THREE.Mesh(daughterGeo, blackPlasticMat);
  daughterPcb.position.set(0, pcbT + 0.03, -0.78);
  rfGroup.add(daughterPcb);

  // Gold PCB meander trace antenna on top of daughter board
  const antSegmentGeo = tracker.geo(new THREE.BoxGeometry(0.05, 0.012, 0.36));
  for (let i = 0; i < 6; i++) {
    const bar = new THREE.Mesh(antSegmentGeo, goldMat);
    bar.position.set(-0.45 + i * 0.18, pcbT + 0.06, -1.52);
    rfGroup.add(bar);
  }
  const antBridgeGeo = tracker.geo(new THREE.BoxGeometry(0.22, 0.012, 0.05));
  for (let i = 0; i < 5; i++) {
    const bridge = new THREE.Mesh(antBridgeGeo, goldMat);
    bridge.position.set(-0.36 + i * 0.18, pcbT + 0.06, i % 2 === 0 ? -1.68 : -1.36);
    rfGroup.add(bridge);
  }

  // Silver stamped RF shield can
  const shieldGeo = tracker.geo(new THREE.BoxGeometry(1.26, 0.24, 1.34));
  const shieldMaterials = [
    steelMat,
    steelMat,
    rfShieldMat, // +Y top face
    steelMat,
    steelMat,
    steelMat,
  ];
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMaterials);
  shieldMesh.position.set(0, pcbT + 0.17, -0.52);
  rfGroup.add(shieldMesh);
  root.add(rfGroup);

  // 3. Micro-USB Port (front edge)
  const usbGroup = new THREE.Group();
  const usbShellGeo = tracker.geo(new THREE.BoxGeometry(0.56, 0.2, 0.42));
  const usbShell = new THREE.Mesh(usbShellGeo, steelMat);
  usbShell.position.set(0, pcbT + 0.11, pcbL / 2 - 0.14);
  usbGroup.add(usbShell);

  const usbCavityGeo = tracker.geo(new THREE.BoxGeometry(0.44, 0.12, 0.08));
  const usbCavity = new THREE.Mesh(usbCavityGeo, blackPlasticMat);
  usbCavity.position.set(0, pcbT + 0.11, pcbL / 2 + 0.04);
  usbGroup.add(usbCavity);

  const usbTongueGeo = tracker.geo(new THREE.BoxGeometry(0.32, 0.03, 0.12));
  const usbTongue = new THREE.Mesh(usbTongueGeo, goldMat);
  usbTongue.position.set(0, pcbT + 0.11, pcbL / 2 + 0.02);
  usbGroup.add(usbTongue);
  root.add(usbGroup);

  // 4. CP2102 USB-to-UART Bridge Chip
  const cpGroup = new THREE.Group();
  const cpGeo = tracker.geo(new THREE.BoxGeometry(0.42, 0.08, 0.42));
  const cpMesh = new THREE.Mesh(cpGeo, [
    icSideMat,
    icSideMat,
    cpMat,
    icSideMat,
    icSideMat,
    icSideMat,
  ]);
  cpMesh.position.set(0, pcbT + 0.045, 0.92);
  cpGroup.add(cpMesh);

  const cpLeadGeo = tracker.geo(new THREE.BoxGeometry(0.48, 0.02, 0.32));
  const cpLeads = new THREE.Mesh(cpLeadGeo, steelMat);
  cpLeads.position.set(0, pcbT + 0.015, 0.92);
  cpGroup.add(cpLeads);
  root.add(cpGroup);

  // 5. AMS1117 3.3V Voltage Regulator
  const amsGroup = new THREE.Group();
  const amsBodyGeo = tracker.geo(new THREE.BoxGeometry(0.42, 0.11, 0.26));
  const amsBody = new THREE.Mesh(amsBodyGeo, [
    icSideMat,
    icSideMat,
    amsMat,
    icSideMat,
    icSideMat,
    icSideMat,
  ]);
  amsBody.position.set(-0.42, pcbT + 0.06, 0.44);
  amsGroup.add(amsBody);

  const amsTabGeo = tracker.geo(new THREE.BoxGeometry(0.26, 0.03, 0.16));
  const amsTab = new THREE.Mesh(amsTabGeo, steelMat);
  amsTab.position.set(-0.42, pcbT + 0.02, 0.28);
  amsGroup.add(amsTab);

  const amsPinGeo = tracker.geo(new THREE.BoxGeometry(0.05, 0.025, 0.12));
  for (let i = -1; i <= 1; i++) {
    const leg = new THREE.Mesh(amsPinGeo, steelMat);
    leg.position.set(-0.42 + i * 0.14, pcbT + 0.015, 0.6);
    amsGroup.add(leg);
  }
  root.add(amsGroup);

  // 6. EN & BOOT Tactile Pushbuttons
  const btnGroup = new THREE.Group();
  const btnBaseGeo = tracker.geo(new THREE.BoxGeometry(0.24, 0.08, 0.24));
  const btnCapGeo = tracker.geo(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 16));
  for (const bx of [-0.52, 0.52]) {
    const base = new THREE.Mesh(btnBaseGeo, steelMat);
    base.position.set(bx, pcbT + 0.045, 1.54);
    btnGroup.add(base);

    const cap = new THREE.Mesh(btnCapGeo, buttonCapMat);
    cap.position.set(bx, pcbT + 0.1, 1.54);
    btnGroup.add(cap);
  }
  root.add(btnGroup);

  // 7. Left & Right 15-Pin Gold GPIO Header Rows (slide outward left/right when exploded)
  const buildHeaderRow = (xPos: number) => {
    const rowGroup = new THREE.Group();
    const insulatorGeo = tracker.geo(new THREE.BoxGeometry(0.18, 0.14, 3.22));
    const insulator = new THREE.Mesh(insulatorGeo, blackPlasticMat);
    insulator.position.set(xPos, -0.07, 0.08);
    rowGroup.add(insulator);

    const pinGeo = tracker.geo(new THREE.BoxGeometry(0.045, 0.62, 0.045));
    const solderRingGeo = tracker.geo(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 12));
    for (let i = 0; i < 15; i++) {
      const pz = -1.46 + i * 0.22;
      const pin = new THREE.Mesh(pinGeo, goldMat);
      pin.position.set(xPos, -0.14, pz);
      rowGroup.add(pin);

      const pad = new THREE.Mesh(solderRingGeo, goldMat);
      pad.position.set(xPos, pcbT + 0.008, pz);
      rowGroup.add(pad);
    }
    return rowGroup;
  };

  const gpioLeftGroup = buildHeaderRow(-0.84);
  const gpioRightGroup = buildHeaderRow(0.84);
  root.add(gpioLeftGroup);
  root.add(gpioRightGroup);

  root.position.y = 0.55;

  const parts = [
    tracker.registerPart('esp32_pcb', pcbGroup, [0, 0, 0]),
    tracker.registerPart('esp32_rf_module', rfGroup, [0, 1.25, 0]),
    tracker.registerPart('esp32_micro_usb', usbGroup, [0, 0.25, 0.85]),
    tracker.registerPart('esp32_cp2102', cpGroup, [0, 0.78, 0]),
    tracker.registerPart('esp32_ams1117', amsGroup, [0, 0.62, 0]),
    tracker.registerPart('esp32_buttons', btnGroup, [0, 0.68, 0.42]),
    tracker.registerPart('esp32_gpio_left', gpioLeftGroup, [-1.1, 0, 0]),
    tracker.registerPart('esp32_gpio_right', gpioRightGroup, [1.1, 0, 0]),
  ];

  return {
    id: 'esp32',
    root,
    parts,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
