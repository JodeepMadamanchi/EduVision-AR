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
  createPcbTexture,
} from '../textures';
import {
  addMountingHoles,
  ModelResourceTracker,
  normalizeXYPlanarUVs,
} from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildArduinoUnoModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'arduino_model';

  const pcbW = 4.2;
  const pcbL = 3.15;
  const pcbT = 0.09;

  // Materials
  const pcbTex = tracker.tex(
    createPcbTexture(
      {
        baseColor: '#00515c',
        traceColor: 'rgba(116, 218, 228, 0.24)',
        silkscreenText: 'ARDUINO UNO R3',
        silkscreenSubtext: 'OPEN-SOURCE HARDWARE · ATMEGA328P',
        width: 1024,
        height: 512,
        seed: 328,
      },
      maxAnisotropy,
    ),
  );
  const pcbMat = tracker.mat(createPcbMaterial(pcbTex, 0.64));
  const goldMat = tracker.mat(createGoldPinMaterial());
  const steelMat = tracker.mat(createSteelShieldMaterial());
  const blackPlasticMat = tracker.mat(createMattePlasticMaterial(0x14171c));
  const resetCapMat = tracker.mat(createMattePlasticMaterial(0xef4444));
  const ledGreenMat = tracker.mat(createMattePlasticMaterial(0x22c55e));
  const ledAmberMat = tracker.mat(createMattePlasticMaterial(0xf59e0b));

  const mcuTex = tracker.tex(
    createChipLabelTexture(
      'ATMEGA328P-PU',
      'ATMEL AVR 8-BIT',
      maxAnisotropy,
      '#15181d',
      '#cbd5e1',
      512,
      128,
    ),
  );
  const mcuTopMat = tracker.mat(createEpoxyIcMaterial(mcuTex));
  const usbBridgeTex = tracker.tex(
    createChipLabelTexture('16U2', 'USB', maxAnisotropy, '#15181d', '#cbd5e1'),
  );
  const usbBridgeMat = tracker.mat(createEpoxyIcMaterial(usbBridgeTex));
  const icSideMat = tracker.mat(createEpoxyIcMaterial());

  // 1. Blue PCB Board (with iconic Arduino notched right edge + black 28-pin IC socket)
  const pcbGroup = new THREE.Group();
  const pcbShape = new THREE.Shape();
  const hw = pcbW / 2;
  const hl = pcbL / 2;
  pcbShape.moveTo(-hw, -hl);
  pcbShape.lineTo(hw - 0.16, -hl);
  pcbShape.lineTo(hw - 0.16, -hl + 0.32);
  pcbShape.lineTo(hw, -hl + 0.48);
  pcbShape.lineTo(hw, hl - 0.56);
  pcbShape.lineTo(hw - 0.16, hl - 0.4);
  pcbShape.lineTo(hw - 0.16, hl);
  pcbShape.lineTo(-hw, hl);
  pcbShape.closePath();

  const holes: Array<[number, number]> = [
    [-hw + 0.92, -hl + 0.18],
    [hw - 0.32, -hl + 0.42],
    [-hw + 0.85, hl - 0.18],
    [hw - 0.32, hl - 0.48],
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

  // Black 28-Pin DIP IC Socket (remains seated on PCB when ATmega328P lifts up!)
  const socketGeo = tracker.geo(new THREE.BoxGeometry(2.1, 0.12, 0.54));
  const socket = new THREE.Mesh(socketGeo, blackPlasticMat);
  socket.position.set(0.45, pcbT + 0.06, 0.48);
  pcbGroup.add(socket);

  const socketSlotGeo = tracker.geo(new THREE.BoxGeometry(1.94, 0.04, 0.34));
  const socketSlotMat = tracker.mat(createMattePlasticMaterial(0x0b0d10));
  const socketSlot = new THREE.Mesh(socketSlotGeo, socketSlotMat);
  socketSlot.position.set(0.45, pcbT + 0.11, 0.48);
  pcbGroup.add(socketSlot);

  // ATmega16U2 USB-to-serial SMD IC on PCB
  const u2Geo = tracker.geo(new THREE.BoxGeometry(0.34, 0.07, 0.34));
  const u2Mesh = new THREE.Mesh(u2Geo, [
    icSideMat,
    icSideMat,
    usbBridgeMat,
    icSideMat,
    icSideMat,
    icSideMat,
  ]);
  u2Mesh.position.set(-0.98, pcbT + 0.04, -0.44);
  pcbGroup.add(u2Mesh);

  // Dual electrolytic power capacitors near barrel jack
  const capGeo = tracker.geo(new THREE.CylinderGeometry(0.16, 0.16, 0.28, 20));
  for (const cx of [-0.72, -0.32]) {
    const cap = new THREE.Mesh(capGeo, steelMat);
    cap.position.set(cx, pcbT + 0.14, 0.92);
    pcbGroup.add(cap);
  }

  // ICSP 2x3 Male Header on right side
  const icspPinGeo = tracker.geo(new THREE.BoxGeometry(0.04, 0.28, 0.04));
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      const pin = new THREE.Mesh(icspPinGeo, goldMat);
      pin.position.set(1.75 + r * 0.14, pcbT + 0.14, -0.15 + c * 0.14);
      pcbGroup.add(pin);
    }
  }

  // SMD Status LEDs (ON, TX, RX, L)
  const smdLedGeo = tracker.geo(new THREE.BoxGeometry(0.1, 0.04, 0.06));
  const onLed = new THREE.Mesh(smdLedGeo, ledGreenMat);
  onLed.position.set(1.38, pcbT + 0.02, -0.82);
  pcbGroup.add(onLed);

  for (const lz of [-0.45, -0.25, -0.05]) {
    const led = new THREE.Mesh(smdLedGeo, ledAmberMat);
    led.position.set(-0.48, pcbT + 0.02, lz);
    pcbGroup.add(led);
  }

  root.add(pcbGroup);

  // 2. Removable ATmega328P DIP Microcontroller Chip (lifts straight up out of its black IC socket)
  const mcuGroup = new THREE.Group();
  const mcuBodyGeo = tracker.geo(new THREE.BoxGeometry(1.96, 0.14, 0.42));
  const mcuBody = new THREE.Mesh(mcuBodyGeo, [
    icSideMat,
    icSideMat,
    mcuTopMat,
    icSideMat,
    icSideMat,
    icSideMat,
  ]);
  mcuBody.position.set(0.45, pcbT + 0.18, 0.48);
  mcuGroup.add(mcuBody);

  // 28 Silver DIP Pins (14 per side)
  const dipLegGeo = tracker.geo(new THREE.BoxGeometry(0.045, 0.16, 0.03));
  for (let i = 0; i < 14; i++) {
    const lx = -0.45 + i * 0.138;
    const legTop = new THREE.Mesh(dipLegGeo, steelMat);
    legTop.position.set(lx, pcbT + 0.13, 0.25);
    mcuGroup.add(legTop);

    const legBot = new THREE.Mesh(dipLegGeo, steelMat);
    legBot.position.set(lx, pcbT + 0.13, 0.71);
    mcuGroup.add(legBot);
  }
  root.add(mcuGroup);

  // 3. USB Type-B Connector (top-left edge)
  const usbBGroup = new THREE.Group();
  const usbBBodyGeo = tracker.geo(new THREE.BoxGeometry(0.92, 0.62, 0.72));
  const usbBBody = new THREE.Mesh(usbBBodyGeo, steelMat);
  usbBBody.position.set(-1.82, pcbT + 0.31, -0.78);
  usbBGroup.add(usbBBody);

  const usbBCavityGeo = tracker.geo(new THREE.BoxGeometry(0.06, 0.38, 0.44));
  const usbBCavity = new THREE.Mesh(usbBCavityGeo, blackPlasticMat);
  usbBCavity.position.set(-2.26, pcbT + 0.32, -0.78);
  usbBGroup.add(usbBCavity);

  const usbBKeyGeo = tracker.geo(new THREE.BoxGeometry(0.14, 0.16, 0.22));
  const usbBKeyMat = tracker.mat(createMattePlasticMaterial(0xe2e8f0));
  const usbBKey = new THREE.Mesh(usbBKeyGeo, usbBKeyMat);
  usbBKey.position.set(-2.21, pcbT + 0.32, -0.78);
  usbBGroup.add(usbBKey);
  root.add(usbBGroup);

  // 4. DC Barrel Power Jack (bottom-left edge)
  const dcGroup = new THREE.Group();
  const dcBodyGeo = tracker.geo(new THREE.BoxGeometry(0.84, 0.56, 0.56));
  const dcBody = new THREE.Mesh(dcBodyGeo, blackPlasticMat);
  dcBody.position.set(-1.74, pcbT + 0.28, 0.96);
  dcGroup.add(dcBody);

  const dcBoreGeo = tracker.geo(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 20));
  dcBoreGeo.rotateZ(Math.PI / 2);
  const dcBoreMat = tracker.mat(createMattePlasticMaterial(0x090b0f));
  const dcBore = new THREE.Mesh(dcBoreGeo, dcBoreMat);
  dcBore.position.set(-2.14, pcbT + 0.29, 0.96);
  dcGroup.add(dcBore);

  const dcPinGeo = tracker.geo(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 12));
  dcPinGeo.rotateZ(Math.PI / 2);
  const dcPin = new THREE.Mesh(dcPinGeo, steelMat);
  dcPin.position.set(-2.12, pcbT + 0.29, 0.96);
  dcGroup.add(dcPin);
  root.add(dcGroup);

  // 5. 16 MHz Quartz Crystal Oscillator (silver HC-49S oval can)
  const crystalGroup = new THREE.Group();
  const crysBaseGeo = tracker.geo(new THREE.BoxGeometry(0.58, 0.04, 0.24));
  const crysBase = new THREE.Mesh(crysBaseGeo, blackPlasticMat);
  crysBase.position.set(-0.62, pcbT + 0.025, 0.12);
  crystalGroup.add(crysBase);

  const crysCanGeo = tracker.geo(new THREE.CapsuleGeometry(0.1, 0.34, 8, 16));
  crysCanGeo.rotateZ(Math.PI / 2);
  const crysCan = new THREE.Mesh(crysCanGeo, steelMat);
  crysCan.position.set(-0.62, pcbT + 0.12, 0.12);
  crystalGroup.add(crysCan);
  root.add(crystalGroup);

  // 6. Reset Button (corner near USB-B)
  const resetGroup = new THREE.Group();
  const rstFrameGeo = tracker.geo(new THREE.BoxGeometry(0.32, 0.11, 0.26));
  const rstFrame = new THREE.Mesh(rstFrameGeo, steelMat);
  rstFrame.position.set(-1.8, pcbT + 0.06, -1.32);
  resetGroup.add(rstFrame);

  const rstCapGeo = tracker.geo(new THREE.CylinderGeometry(0.08, 0.08, 0.09, 16));
  const rstCap = new THREE.Mesh(rstCapGeo, resetCapMat);
  rstCap.position.set(-1.8, pcbT + 0.13, -1.32);
  resetGroup.add(rstCap);
  root.add(resetGroup);

  // 7. Female Pin Header Strips (Digital top row + Power/Analog bottom row)
  const headersGroup = new THREE.Group();
  const buildFemaleStrip = (x: number, z: number, pinCount: number) => {
    const stripW = pinCount * 0.14 + 0.06;
    const stripGeo = tracker.geo(new THREE.BoxGeometry(stripW, 0.42, 0.18));
    const strip = new THREE.Mesh(stripGeo, blackPlasticMat);
    strip.position.set(x, pcbT + 0.21, z);
    headersGroup.add(strip);

    const socketHoleGeo = tracker.geo(new THREE.BoxGeometry(0.055, 0.02, 0.055));
    const holeMat = tracker.mat(createMattePlasticMaterial(0x050608));
    for (let i = 0; i < pinCount; i++) {
      const px = x - (pinCount - 1) * 0.07 + i * 0.14;
      const hole = new THREE.Mesh(socketHoleGeo, holeMat);
      hole.position.set(px, pcbT + 0.422, z);
      headersGroup.add(hole);
    }
  };

  // Top row: 10-pin (D8..SCL) and 8-pin (D0..D7)
  buildFemaleStrip(-0.18, -1.34, 10);
  buildFemaleStrip(1.18, -1.34, 8);
  // Bottom row: 8-pin (Power) and 6-pin (Analog A0-A5)
  buildFemaleStrip(-0.16, 1.34, 8);
  buildFemaleStrip(1.06, 1.34, 6);

  root.add(headersGroup);

  root.position.y = 0.45;

  const parts = [
    tracker.registerPart('arduino_pcb', pcbGroup, [0, 0, 0]),
    tracker.registerPart('arduino_atmega328p', mcuGroup, [0, 1.45, 0]),
    tracker.registerPart('arduino_usb_b', usbBGroup, [-1.25, 0, 0]),
    tracker.registerPart('arduino_dc_jack', dcGroup, [-1.25, 0, 0.25]),
    tracker.registerPart('arduino_crystal', crystalGroup, [0, 0.95, 0]),
    tracker.registerPart('arduino_reset_btn', resetGroup, [0, 0.9, -0.3]),
    tracker.registerPart('arduino_headers', headersGroup, [0, 0.85, 0]),
  ];

  return {
    id: 'arduino',
    root,
    parts,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
