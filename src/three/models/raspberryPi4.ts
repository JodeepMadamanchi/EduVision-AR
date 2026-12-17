import * as THREE from 'three';
import {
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
import {
  addMountingHoles,
  createRoundedRectShape,
  ModelResourceTracker,
  normalizeXYPlanarUVs,
} from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildRaspberryPi4Model(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'rpi4_model';

  const pcbW = 4.6;
  const pcbL = 3.05;
  const pcbT = 0.09;

  // Materials
  const pcbTex = tracker.tex(
    createPcbTexture(
      {
        baseColor: '#165a31',
        traceColor: 'rgba(110, 215, 142, 0.25)',
        silkscreenText: 'Raspberry Pi 4 Model B',
        silkscreenSubtext: '© Raspberry Pi 2018 · BCM2711',
        width: 1024,
        height: 512,
        seed: 404,
      },
      maxAnisotropy,
    ),
  );
  const pcbMat = tracker.mat(createPcbMaterial(pcbTex, 0.65));
  const goldMat = tracker.mat(createGoldPinMaterial());
  const steelMat = tracker.mat(createSteelShieldMaterial());
  const blackPlasticMat = tracker.mat(createMattePlasticMaterial(0x16191f));
  const creamPlasticMat = tracker.mat(createMattePlasticMaterial(0xdcdad2));
  const usb3BlueMat = tracker.mat(createMattePlasticMaterial(0x1d4ed8));
  const gpioRedMat = tracker.mat(createMattePlasticMaterial(0xdc2626));
  const gpioAmberMat = tracker.mat(createMattePlasticMaterial(0xd97706));
  const gpioBlueMat = tracker.mat(createMattePlasticMaterial(0x2563eb));
  const gpioGreenMat = tracker.mat(createMattePlasticMaterial(0x16a34a));

  const socMetal = createBrushedMetalTextures('#8d96a3', maxAnisotropy, 'BCM2711');
  tracker.tex(socMetal.map);
  tracker.tex(socMetal.bumpMap);
  const socTopMat = tracker.mat(createSteelShieldMaterial(socMetal.map, socMetal.bumpMap));

  const sdramTex = tracker.tex(
    createChipLabelTexture('LPDDR4', '4GB 3200', maxAnisotropy, '#171a20', '#cbd5e1'),
  );
  const sdramMat = tracker.mat(createEpoxyIcMaterial(sdramTex));
  const icSideMat = tracker.mat(createEpoxyIcMaterial());

  // 1. Green PCB Board with mounting holes + auxiliary onboard headers (CSI/DSI, audio, microSD)
  const pcbGroup = new THREE.Group();
  const pcbShape = createRoundedRectShape(pcbW, pcbL, 0.14);
  const holeInsetX = 0.22;
  const holeInsetY = 0.22;
  const holes: Array<[number, number]> = [
    [-pcbW / 2 + holeInsetX, -pcbL / 2 + holeInsetY],
    [pcbW / 2 - holeInsetX - 1.15, -pcbL / 2 + holeInsetY],
    [-pcbW / 2 + holeInsetX, pcbL / 2 - holeInsetY],
    [pcbW / 2 - holeInsetX - 1.15, pcbL / 2 - holeInsetY],
  ];
  addMountingHoles(pcbShape, holes, 0.085);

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

  // Gold plated mounting hole collars
  const collarGeo = tracker.geo(new THREE.RingGeometry(0.085, 0.145, 24));
  collarGeo.rotateX(-Math.PI / 2);
  for (const [hx, hz] of holes) {
    const collar = new THREE.Mesh(collarGeo, goldMat);
    collar.position.set(hx, pcbT + 0.012, -hz);
    pcbGroup.add(collar);
  }

  // CSI / DSI Ribbon Connectors on PCB
  const ribbonGeo = tracker.geo(new THREE.BoxGeometry(0.18, 0.2, 0.92));
  const csi = new THREE.Mesh(ribbonGeo, creamPlasticMat);
  csi.position.set(0.35, pcbT + 0.1, 0.68);
  pcbGroup.add(csi);

  const dsi = new THREE.Mesh(ribbonGeo, creamPlasticMat);
  dsi.position.set(-1.95, pcbT + 0.1, 0);
  pcbGroup.add(dsi);

  // 3.5mm Audio/Composite Jack
  const audioBaseGeo = tracker.geo(new THREE.BoxGeometry(0.38, 0.24, 0.42));
  const audioBase = new THREE.Mesh(audioBaseGeo, blackPlasticMat);
  audioBase.position.set(0.68, pcbT + 0.12, 1.24);
  pcbGroup.add(audioBase);

  const audioRingGeo = tracker.geo(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 16));
  audioRingGeo.rotateX(Math.PI / 2);
  const audioRing = new THREE.Mesh(audioRingGeo, steelMat);
  audioRing.position.set(0.68, pcbT + 0.13, 1.46);
  pcbGroup.add(audioRing);

  // Underside MicroSD slot
  const sdSlotGeo = tracker.geo(new THREE.BoxGeometry(0.62, 0.08, 0.56));
  const sdSlot = new THREE.Mesh(sdSlotGeo, steelMat);
  sdSlot.position.set(-pcbW / 2 + 0.34, -0.045, 0);
  pcbGroup.add(sdSlot);

  root.add(pcbGroup);

  // 2. Broadcom BCM2711 Quad-Core SoC (silver processor package)
  const socGroup = new THREE.Group();
  const socSubGeo = tracker.geo(new THREE.BoxGeometry(0.76, 0.04, 0.76));
  const socSub = new THREE.Mesh(socSubGeo, pcbMat);
  socSub.position.set(-0.62, pcbT + 0.025, 0.08);
  socGroup.add(socSub);

  const socLidGeo = tracker.geo(new THREE.BoxGeometry(0.66, 0.1, 0.66));
  const socLid = new THREE.Mesh(socLidGeo, [
    steelMat,
    steelMat,
    socTopMat,
    steelMat,
    steelMat,
    steelMat,
  ]);
  socLid.position.set(-0.62, pcbT + 0.09, 0.08);
  socGroup.add(socLid);
  root.add(socGroup);

  // 3. LPDDR4 SDRAM Chip
  const sdramGroup = new THREE.Group();
  const sdramGeo = tracker.geo(new THREE.BoxGeometry(0.54, 0.08, 0.78));
  const sdramMesh = new THREE.Mesh(sdramGeo, [
    icSideMat,
    icSideMat,
    sdramMat,
    icSideMat,
    icSideMat,
    icSideMat,
  ]);
  sdramMesh.position.set(0.18, pcbT + 0.045, -0.1);
  sdramGroup.add(sdramMesh);
  root.add(sdramGroup);

  // 4. 40-Pin Color-Coded GPIO Header (top edge)
  const gpioGroup = new THREE.Group();
  const baseStripGeo = tracker.geo(new THREE.BoxGeometry(2.74, 0.12, 0.28));
  const baseStrip = new THREE.Mesh(baseStripGeo, blackPlasticMat);
  baseStrip.position.set(-0.68, pcbT + 0.06, -1.25);
  gpioGroup.add(baseStrip);

  const pinGeo = tracker.geo(new THREE.BoxGeometry(0.04, 0.42, 0.04));
  const collarBlockGeo = tracker.geo(new THREE.BoxGeometry(0.11, 0.04, 0.11));
  const bankColor = (col: number, row: number): THREE.Material => {
    if (col < 2 && row === 1) return gpioRedMat; // 5V
    if (col === 0 && row === 0) return gpioAmberMat; // 3.3V
    if (col % 4 === 2) return blackPlasticMat; // GND
    if (col >= 1 && col <= 3 && row === 0) return gpioBlueMat; // I2C
    return gpioGreenMat; // GPIO
  };

  for (let col = 0; col < 20; col++) {
    for (let row = 0; row < 2; row++) {
      const px = -1.96 + col * 0.135;
      const pz = -1.31 + row * 0.12;
      const pin = new THREE.Mesh(pinGeo, goldMat);
      pin.position.set(px, pcbT + 0.21, pz);
      gpioGroup.add(pin);

      const collar = new THREE.Mesh(collarBlockGeo, bankColor(col, row));
      collar.position.set(px, pcbT + 0.13, pz);
      gpioGroup.add(collar);
    }
  }
  root.add(gpioGroup);

  // 5. Dual USB 3.0 Port Block (middle right edge)
  const usb3Group = new THREE.Group();
  const usbHousingGeo = tracker.geo(new THREE.BoxGeometry(0.86, 0.72, 0.74));
  const usb3Housing = new THREE.Mesh(usbHousingGeo, steelMat);
  usb3Housing.position.set(pcbW / 2 - 0.34, pcbT + 0.37, 0.02);
  usb3Group.add(usb3Housing);

  const portCutGeo = tracker.geo(new THREE.BoxGeometry(0.06, 0.22, 0.6));
  const tongueGeo = tracker.geo(new THREE.BoxGeometry(0.12, 0.05, 0.52));
  for (const py of [pcbT + 0.22, pcbT + 0.52]) {
    const cavity = new THREE.Mesh(portCutGeo, blackPlasticMat);
    cavity.position.set(pcbW / 2 + 0.08, py, 0.02);
    usb3Group.add(cavity);

    const tongue = new THREE.Mesh(tongueGeo, usb3BlueMat);
    tongue.position.set(pcbW / 2 + 0.05, py + 0.04, 0.02);
    usb3Group.add(tongue);
  }
  root.add(usb3Group);

  // 6. Dual USB 2.0 Port Block (bottom right edge)
  const usb2Group = new THREE.Group();
  const usb2Housing = new THREE.Mesh(usbHousingGeo, steelMat);
  usb2Housing.position.set(pcbW / 2 - 0.34, pcbT + 0.37, 0.96);
  usb2Group.add(usb2Housing);

  for (const py of [pcbT + 0.22, pcbT + 0.52]) {
    const cavity = new THREE.Mesh(portCutGeo, blackPlasticMat);
    cavity.position.set(pcbW / 2 + 0.08, py, 0.96);
    usb2Group.add(cavity);

    const tongue = new THREE.Mesh(tongueGeo, blackPlasticMat);
    tongue.position.set(pcbW / 2 + 0.05, py + 0.04, 0.96);
    usb2Group.add(tongue);
  }
  root.add(usb2Group);

  // 7. Gigabit Ethernet RJ45 Jack (top right edge)
  const ethGroup = new THREE.Group();
  const ethGeo = tracker.geo(new THREE.BoxGeometry(1.06, 0.72, 0.86));
  const ethBody = new THREE.Mesh(ethGeo, steelMat);
  ethBody.position.set(pcbW / 2 - 0.44, pcbT + 0.37, -0.96);
  ethGroup.add(ethBody);

  const rjCavityGeo = tracker.geo(new THREE.BoxGeometry(0.08, 0.48, 0.64));
  const rjCavity = new THREE.Mesh(rjCavityGeo, blackPlasticMat);
  rjCavity.position.set(pcbW / 2 + 0.07, pcbT + 0.36, -0.96);
  ethGroup.add(rjCavity);

  const ledGeo = tracker.geo(new THREE.BoxGeometry(0.06, 0.09, 0.1));
  const ledGreen = new THREE.Mesh(ledGeo, gpioGreenMat);
  ledGreen.position.set(pcbW / 2 + 0.08, pcbT + 0.65, -1.26);
  ethGroup.add(ledGreen);

  const ledAmber = new THREE.Mesh(ledGeo, gpioAmberMat);
  ledAmber.position.set(pcbW / 2 + 0.08, pcbT + 0.65, -0.66);
  ethGroup.add(ledAmber);
  root.add(ethGroup);

  // 8. USB-C Power Port (front edge)
  const usbcGroup = new THREE.Group();
  const usbcShellGeo = tracker.geo(new THREE.BoxGeometry(0.46, 0.18, 0.4));
  const usbcShell = new THREE.Mesh(usbcShellGeo, steelMat);
  usbcShell.position.set(-1.68, pcbT + 0.095, pcbL / 2 - 0.14);
  usbcGroup.add(usbcShell);

  const usbcHoleGeo = tracker.geo(new THREE.BoxGeometry(0.36, 0.1, 0.06));
  const usbcHole = new THREE.Mesh(usbcHoleGeo, blackPlasticMat);
  usbcHole.position.set(-1.68, pcbT + 0.095, pcbL / 2 + 0.04);
  usbcGroup.add(usbcHole);
  root.add(usbcGroup);

  // 9. Dual Micro-HDMI Ports (front edge)
  const hdmiGroup = new THREE.Group();
  const hdmiShellGeo = tracker.geo(new THREE.BoxGeometry(0.36, 0.15, 0.36));
  const hdmiHoleGeo = tracker.geo(new THREE.BoxGeometry(0.28, 0.08, 0.06));
  for (const hx of [-0.94, -0.24]) {
    const shell = new THREE.Mesh(hdmiShellGeo, steelMat);
    shell.position.set(hx, pcbT + 0.08, pcbL / 2 - 0.12);
    hdmiGroup.add(shell);

    const hole = new THREE.Mesh(hdmiHoleGeo, blackPlasticMat);
    hole.position.set(hx, pcbT + 0.08, pcbL / 2 + 0.04);
    hdmiGroup.add(hole);
  }
  root.add(hdmiGroup);

  root.position.y = 0.45;

  const parts = [
    tracker.registerPart('rpi4_pcb', pcbGroup, [0, 0, 0]),
    tracker.registerPart('rpi4_soc', socGroup, [0, 1.15, 0]),
    tracker.registerPart('rpi4_sdram', sdramGroup, [0, 0.82, 0]),
    tracker.registerPart('rpi4_gpio', gpioGroup, [0, 1.25, -0.25]),
    tracker.registerPart('rpi4_usb3', usb3Group, [1.2, 0, 0]),
    tracker.registerPart('rpi4_usb2', usb2Group, [1.2, 0, 0.25]),
    tracker.registerPart('rpi4_ethernet', ethGroup, [1.3, 0, -0.25]),
    tracker.registerPart('rpi4_usbc', usbcGroup, [0, 0.22, 0.95]),
    tracker.registerPart('rpi4_micro_hdmi', hdmiGroup, [0, 0.22, 0.95]),
  ];

  return {
    id: 'rpi4',
    root,
    parts,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
