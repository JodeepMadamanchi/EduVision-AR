import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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

interface ArduinoUnoViewportProps {
  exploded: boolean;
  showAllLabels: boolean;
  resetViewToken: number;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
}

interface UnoPartRecord {
  id: string;
  name: string;
  info: string;
  group: THREE.Group;
  basePos: THREE.Vector3;
  explodePos: THREE.Vector3;
  labelOffset: THREE.Vector3;
  labelEl: HTMLDivElement;
}

const DEFAULT_CAM_POS = new THREE.Vector3(0.15, 3.25, 4.85);
const DEFAULT_TARGET = new THREE.Vector3(0.05, 0.1, 0);

const _tempVec = new THREE.Vector3();
const _ndc = new THREE.Vector2();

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

function createUnoBoardShape(): THREE.Shape {
  const s = new THREE.Shape();
  const minX = -2.15;
  const maxX = 2.15;
  const minY = -1.4;
  const maxY = 1.4;

  s.moveTo(minX, minY);
  s.lineTo(minX, maxY);
  s.lineTo(1.92, maxY);
  s.lineTo(2.04, 1.22);
  s.lineTo(2.04, 0.92);
  s.lineTo(maxX, 0.78);
  s.lineTo(maxX, -0.92);
  s.lineTo(2.24, -1.04);
  s.lineTo(2.24, -1.24);
  s.lineTo(2.1, -1.4);
  s.closePath();
  return s;
}

function createUnoPcbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 652;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2b8b9e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#48a6b8';
  ctx.lineWidth = 3;

  for (let i = 0; i < 28; i++) {
    ctx.beginPath();
    const sx = 240 + i * 24;
    const sy = 90;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx - 55, sy + 75);
    ctx.lineTo(sx - 55, sy + 185);
    ctx.stroke();
  }

  ctx.lineWidth = 2.5;
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    ctx.moveTo(430 + i * 26, 465);
    ctx.lineTo(430 + i * 26, 560);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(430 + i * 26, 360);
    ctx.lineTo(455 + i * 26, 260);
    ctx.lineTo(455 + i * 26, 130);
    ctx.stroke();
  }

  ctx.fillStyle = '#e2b857';
  const vias: Array<[number, number]> = [
    [355, 195], [385, 225], [420, 185], [475, 215], [515, 190],
    [565, 240], [605, 215], [645, 245], [690, 220], [740, 265],
    [340, 310], [295, 345], [260, 420], [320, 470], [835, 495],
    [875, 535], [790, 565], [720, 540], [630, 555], [540, 545],
  ];
  for (const [vx, vy] of vias) {
    ctx.beginPath();
    ctx.arc(vx, vy, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const mapX = (bx: number) => ((bx + 2.15) / 4.39) * canvas.width;
  const mapY = (by: number) => ((1.4 - by) / 2.8) * canvas.height;

  const holes: Array<[number, number]> = [
    [-1.42, 1.18],
    [1.82, 1.02],
    [-1.42, -1.18],
    [1.92, -1.14],
  ];
  for (const [hx, hy] of holes) {
    const cx = mapX(hx);
    const cy = mapY(hy);

    ctx.fillStyle = '#3ba1b5';
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0b0d10';
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('ARDUINO UNO R3', 72, 576);

  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.fillText('OPEN-SOURCE HARDWARE • ATMEGA328P', 72, 602);
  ctx.fillText('DIGITAL (PWM~)', 475, 108);
  ctx.fillText('POWER', 425, 535);
  ctx.fillText('ANALOG IN', 665, 535);
  ctx.fillText('ICSP', 875, 310);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createChipLabelTexture(
  bgColor: string,
  mainText: string,
  subText: string,
  hasPin1Dot: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (hasPin1Dot) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.arc(38, 178, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = 'bold 36px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(mainText, 256, 122);

  if (subText) {
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.fillText(subText, 256, 162);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function buildLabelElement(name: string): HTMLDivElement {
  const labelEl = document.createElement('div');
  labelEl.className =
    'part-label absolute -translate-x-1/2 -translate-y-full flex flex-col items-center pointer-events-none transition-opacity duration-150';
  labelEl.style.display = 'none';

  const tag = document.createElement('div');
  tag.className =
    'part-label-tag rounded-[7px] border border-[#eab308] bg-[#0d1117]/94 px-2.5 py-[5px] text-xs font-semibold whitespace-nowrap text-[#eef2f6] shadow-[0_6px_18px_rgba(0,0,0,0.55)]';
  const dotSpan = document.createElement('span');
  dotSpan.className = 'mr-1 text-[#eab308]';
  dotSpan.textContent = '●';
  tag.appendChild(dotSpan);
  tag.appendChild(document.createTextNode(name));

  const stem = document.createElement('div');
  stem.className = 'part-label-stem h-[22px] w-[1.5px] bg-[#eab308]';

  const dot = document.createElement('div');
  dot.className =
    'part-label-dot h-[7px] w-[7px] rounded-full bg-[#eab308] shadow-[0_0_8px_#eab308]';

  labelEl.append(tag, stem, dot);
  return labelEl;
}

export function ArduinoUnoViewport({
  exploded,
  showAllLabels,
  resetViewToken,
  selectedPartId,
  onSelectPart,
}: ArduinoUnoViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  const explodedRef = useRef(exploded);
  explodedRef.current = exploded;

  const showAllLabelsRef = useRef(showAllLabels);
  showAllLabelsRef.current = showAllLabels;

  const selectedPartIdRef = useRef<string | null>(selectedPartId);
  selectedPartIdRef.current = selectedPartId;

  const onSelectPartRef = useRef(onSelectPart);
  onSelectPartRef.current = onSelectPart;

  const backdropActiveRef = useRef(cameraBackdrop !== 'off');
  backdropActiveRef.current = cameraBackdrop !== 'off';
  const floorReticleRef = useRef(floorReticle);
  floorReticleRef.current = floorReticle;
  const xRayRef = useRef(xRay);
  xRayRef.current = xRay;
  const dropInRef = useRef(dropInAnimation);
  dropInRef.current = dropInAnimation;
  const liveArActiveRef = useRef(liveArActive);
  liveArActiveRef.current = liveArActive;

  const mountedResetTokenRef = useRef(resetViewToken);

  const controllerRef = useRef<{
    syncExplode: (nextExploded: boolean) => void;
    syncSelectionAndLabels: (nextPartId: string | null, allLabels: boolean) => void;
    resetView: () => void;
    smoothResetView: () => void;
    syncBackdrop: (active: boolean) => void;
    syncFloorReticle: (visible: boolean) => void;
    syncXRay: (enabled: boolean) => void;
    syncDropIn: (enabled: boolean) => void;
    syncLiveAr: (active: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const labelsLayer = labelsLayerRef.current;
    if (!container || !labelsLayer) return;

    const isSoftwareGl = detectSoftwareGl();
    const initialWidth = Math.max(1, container.clientWidth);
    const initialHeight = Math.max(1, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(initialWidth, initialHeight);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    const bgHex = 0x0b0d10;
    const unoBgColor = new THREE.Color(bgHex);
    scene.background = backdropActiveRef.current ? null : unoBgColor;
    renderer.setClearColor(
      backdropActiveRef.current ? 0x000000 : bgHex,
      backdropActiveRef.current ? 0 : 1,
    );

    const camera = new THREE.PerspectiveCamera(
      40,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.copy(DEFAULT_TARGET);
    controls.minDistance = 2.2;
    controls.maxDistance = 14;
    controls.update();

    scene.add(new THREE.AmbientLight(0xffffff, 0.92));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(4, 7, 5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.85);
    fillLight.position.set(-5, 4, -4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xeab308, 0.45);
    rimLight.position.set(2, 2, -6);
    scene.add(rimLight);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      textures.push(t);
      return t;
    };

    const pcbTex = trackTex(createUnoPcbTexture(maxAnisotropy));
    const atmega328Tex = trackTex(
      createChipLabelTexture('#2d323b', 'ATMEGA328P-PU', 'ATMEL AVR 8-BIT', true, maxAnisotropy),
    );
    const atmega16u2Tex = trackTex(
      createChipLabelTexture('#2d323b', '16U2', 'USB', false, maxAnisotropy),
    );

    const pcbEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x237586, roughness: 0.5, metalness: 0.1 }),
    );
    const pcbTopMat = trackMat(
      new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.42, metalness: 0.15 }),
    );
    const silverSteelMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.82, roughness: 0.24 }),
    );
    const capSilverMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xadb7c4, metalness: 0.78, roughness: 0.26 }),
    );
    const darkHeaderMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x282c34, roughness: 0.62, metalness: 0.1 }),
    );
    const pinHoleMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0x111318 }),
    );
    const goldPinMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd9a738, metalness: 0.88, roughness: 0.22 }),
    );
    const atmega328TopMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: atmega328Tex,
        roughness: 0.48,
        metalness: 0.2,
      }),
    );
    const atmega16u2TopMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: atmega16u2Tex,
        roughness: 0.48,
        metalness: 0.25,
      }),
    );

    const headerHoleGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.02, 0.055));

    const buildFemaleHeader = (pinCount: number, mat: THREE.Material) => {
      const group = new THREE.Group();
      const pitch = 0.125;
      const length = pinCount * pitch + 0.08;
      const height = 0.34;
      const depth = 0.2;

      const body = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(length, height, depth)),
        mat,
      );
      body.position.y = height / 2;
      group.add(body);

      const startX = -((pinCount - 1) * pitch) / 2;
      for (let i = 0; i < pinCount; i++) {
        const hole = new THREE.Mesh(headerHoleGeo, pinHoleMat);
        hole.position.set(startX + i * pitch, height + 0.005, 0);
        group.add(hole);
      }
      return group;
    };

    const unoRoot = new THREE.Group();
    scene.add(unoRoot);

    const parts: UnoPartRecord[] = [];
    const interactiveMeshes: THREE.Mesh[] = [];

    const registerComponent = (cfg: {
      id: string;
      name: string;
      info: string;
      basePos: THREE.Vector3;
      explodeOffset: THREE.Vector3;
      labelOffset?: THREE.Vector3;
      buildFn: (group: THREE.Group) => void;
    }): UnoPartRecord => {
      const group = new THREE.Group();
      group.position.copy(cfg.basePos);
      cfg.buildFn(group);
      unoRoot.add(group);

      const labelEl = buildLabelElement(cfg.name);
      labelsLayer.appendChild(labelEl);

      const record: UnoPartRecord = {
        id: cfg.id,
        name: cfg.name,
        info: cfg.info,
        group,
        basePos: cfg.basePos.clone(),
        explodePos: cfg.basePos.clone().add(cfg.explodeOffset),
        labelOffset: cfg.labelOffset ?? new THREE.Vector3(0, 0.25, 0),
        labelEl,
      };

      const clonedMats = new Map<THREE.Material, THREE.Material>();
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((m) => {
              let copy = clonedMats.get(m);
              if (!copy) {
                copy = m.clone();
                if ('emissive' in copy) {
                  copy.userData.baseEmissive = (copy as THREE.MeshStandardMaterial).emissive.getHex();
                }
                clonedMats.set(m, copy);
                materials.push(copy);
              }
              return copy;
            });
          } else if (mesh.material) {
            let copy = clonedMats.get(mesh.material);
            if (!copy) {
              copy = mesh.material.clone();
              if ('emissive' in copy) {
                copy.userData.baseEmissive = (copy as THREE.MeshStandardMaterial).emissive.getHex();
              }
              clonedMats.set(mesh.material, copy);
              materials.push(copy);
            }
            mesh.material = copy;
          }
          mesh.userData.partRecord = record;
          interactiveMeshes.push(mesh);
        }
      });

      parts.push(record);
      return record;
    };

    // 1. Arduino Uno R3 PCB
    registerComponent({
      id: 'arduino_pcb',
      name: 'Arduino Uno R3 PCB',
      info: '2-layer FR-4 printed circuit board (68.6mm × 53.4mm) with copper trace routing, vias, and 4 mounting holes.',
      basePos: new THREE.Vector3(0, 0, 0),
      explodeOffset: new THREE.Vector3(0, -0.45, 0),
      labelOffset: new THREE.Vector3(-1.3, 0.05, 1.05),
      buildFn: (g) => {
        const shape = createUnoBoardShape();
        const extrudeGeo = trackGeo(
          new THREE.ExtrudeGeometry(shape, {
            depth: 0.08,
            bevelEnabled: false,
          }),
        );
        extrudeGeo.rotateX(-Math.PI / 2);
        extrudeGeo.translate(0, -0.04, 0);

        const boardBase = new THREE.Mesh(extrudeGeo, pcbEdgeMat);

        const topGeo = trackGeo(new THREE.ShapeGeometry(shape));
        const pos = topGeo.attributes.position;
        const uv = topGeo.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          uv.setXY(i, (x + 2.15) / 4.39, (y + 1.4) / 2.8);
        }
        topGeo.rotateX(-Math.PI / 2);
        topGeo.translate(0, 0.041, 0);

        const topFace = new THREE.Mesh(topGeo, pcbTopMat);
        g.add(boardBase, topFace);
      },
    });

    // 2. USB Type-B Port
    registerComponent({
      id: 'arduino_usb_b',
      name: 'USB Type-B Port',
      info: 'Full-speed USB 2.0 Type-B receptacle for uploading sketches and 5V serial communication with a host PC.',
      basePos: new THREE.Vector3(-1.82, 0.04, -0.78),
      explodeOffset: new THREE.Vector3(-0.65, 0.65, -0.25),
      labelOffset: new THREE.Vector3(0, 0.68, 0),
      buildFn: (g) => {
        const shell = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.98, 0.64, 0.74)),
          silverSteelMat,
        );
        shell.position.y = 0.32;

        const portFace = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.03, 0.36, 0.42)),
          pinHoleMat,
        );
        portFace.position.set(-0.485, 0.32, 0);

        const core = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.04, 0.16, 0.22)),
          silverSteelMat,
        );
        core.position.set(-0.48, 0.32, 0);

        g.add(shell, portFace, core);
      },
    });

    // 3. DC Barrel Power Jack (7–12V)
    registerComponent({
      id: 'arduino_dc_jack',
      name: 'DC Barrel Power Jack (7–12V)',
      info: 'Center-positive 2.1mm DC barrel receptacle accepting 7V–12V external power supply input.',
      basePos: new THREE.Vector3(-1.88, 0.04, 0.84),
      explodeOffset: new THREE.Vector3(-0.65, 0.55, 0.25),
      labelOffset: new THREE.Vector3(0, 0.62, 0),
      buildFn: (g) => {
        const body = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.94, 0.58, 0.64)),
          darkHeaderMat,
        );
        body.position.y = 0.29;

        const bore = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 24)),
          pinHoleMat,
        );
        bore.rotation.z = Math.PI / 2;
        bore.position.set(-0.46, 0.29, 0);

        const centerPin = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 16)),
          silverSteelMat,
        );
        centerPin.rotation.z = Math.PI / 2;
        centerPin.position.set(-0.44, 0.29, 0);

        g.add(body, bore, centerPin);
      },
    });

    // 4. ATmega16U2 USB Interface IC
    registerComponent({
      id: 'arduino_atmega16u2',
      name: 'ATmega16U2 USB Interface IC',
      info: '8-bit AVR microcontroller programmed as a USB-to-TTL serial converter bridging USB data to the ATmega328P.',
      basePos: new THREE.Vector3(-0.94, 0.04, -0.34),
      explodeOffset: new THREE.Vector3(0, 0.85, 0),
      labelOffset: new THREE.Vector3(0, 0.14, 0),
      buildFn: (g) => {
        const chip = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.36, 0.08, 0.36)),
          atmega16u2TopMat,
        );
        chip.position.y = 0.04;
        g.add(chip);
      },
    });

    // 5. 16 MHz Quartz Crystal Oscillator
    registerComponent({
      id: 'arduino_crystal',
      name: '16 MHz Quartz Crystal Oscillator',
      info: 'Precision 16.000 MHz quartz resonator providing the external system clock signal for the ATmega328P.',
      basePos: new THREE.Vector3(-0.62, 0.04, 0.14),
      explodeOffset: new THREE.Vector3(0, 0.9, 0),
      labelOffset: new THREE.Vector3(0, 0.18, 0),
      buildFn: (g) => {
        const pad = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.54, 0.04, 0.22)),
          darkHeaderMat,
        );
        pad.position.y = 0.02;

        const can = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.36, 24)),
          silverSteelMat,
        );
        can.rotation.z = Math.PI / 2;
        can.scale.set(1, 1, 1.15);
        can.position.y = 0.095;

        const capGeo = trackGeo(new THREE.SphereGeometry(0.085, 16, 16));
        const capL = new THREE.Mesh(capGeo, silverSteelMat);
        capL.position.set(-0.18, 0.095, 0);

        const capR = new THREE.Mesh(capGeo, silverSteelMat);
        capR.position.set(0.18, 0.095, 0);

        g.add(pad, can, capL, capR);
      },
    });

    // 6. ATmega328P-PU Microcontroller
    registerComponent({
      id: 'arduino_atmega328p',
      name: 'ATmega328P-PU Microcontroller',
      info: '8-bit AVR RISC microcontroller (32KB Flash, 2KB SRAM, 1KB EEPROM, 16MHz) mounted in a 28-pin DIP socket.',
      basePos: new THREE.Vector3(0.48, 0.04, 0.46),
      explodeOffset: new THREE.Vector3(0, 1.15, 0),
      labelOffset: new THREE.Vector3(0, 0.26, 0),
      buildFn: (g) => {
        const socket = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.92, 0.11, 0.48)),
          darkHeaderMat,
        );
        socket.position.y = 0.055;
        g.add(socket);

        const icBody = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.82, 0.13, 0.38)),
          atmega328TopMat,
        );
        icBody.position.y = 0.165;
        g.add(icBody);

        const pinGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.14, 0.04));
        for (let i = 0; i < 14; i++) {
          const px = -0.81 + i * 0.125;

          const frontPin = new THREE.Mesh(pinGeo, silverSteelMat);
          frontPin.position.set(px, 0.1, 0.21);

          const backPin = new THREE.Mesh(pinGeo, silverSteelMat);
          backPin.position.set(px, 0.1, -0.21);

          g.add(frontPin, backPin);
        }
      },
    });

    // 7. Digital I/O Headers (D0–D13)
    registerComponent({
      id: 'arduino_digital_headers',
      name: 'Digital I/O Headers (D0–D13)',
      info: '14 digital input/output pins (6 PWM~ outputs on D3, D5, D6, D9, D10, D11), UART TX/RX, GND, and AREF.',
      basePos: new THREE.Vector3(0.42, 0.04, -1.24),
      explodeOffset: new THREE.Vector3(0, 0.85, -0.35),
      labelOffset: new THREE.Vector3(0, 0.36, 0),
      buildFn: (g) => {
        const headerLeft = buildFemaleHeader(10, darkHeaderMat);
        headerLeft.position.x = -0.66;

        const headerRight = buildFemaleHeader(8, darkHeaderMat);
        headerRight.position.x = 0.62;

        g.add(headerLeft, headerRight);
      },
    });

    // 8. Power Header (3.3V / 5V / GND / VIN)
    registerComponent({
      id: 'arduino_power_header',
      name: 'Power Header (3.3V / 5V / GND / VIN)',
      info: '8-pin power rail header providing regulated 3.3V, 5V, GND, VIN, IOREF, and RESET lines.',
      basePos: new THREE.Vector3(-0.22, 0.04, 1.22),
      explodeOffset: new THREE.Vector3(-0.1, 0.7, 0.35),
      labelOffset: new THREE.Vector3(0, 0.36, 0),
      buildFn: (g) => {
        const header = buildFemaleHeader(8, darkHeaderMat);
        g.add(header);
      },
    });

    // 9. Analog Input Header (A0–A5)
    registerComponent({
      id: 'arduino_analog_header',
      name: 'Analog Input Header (A0–A5)',
      info: '6-channel 10-bit Analog-to-Digital Converter (ADC) inputs (0–5V) with shared I2C SDA/SCL on A4/A5.',
      basePos: new THREE.Vector3(1.06, 0.04, 1.22),
      explodeOffset: new THREE.Vector3(0.15, 0.7, 0.35),
      labelOffset: new THREE.Vector3(0, 0.36, 0),
      buildFn: (g) => {
        const header = buildFemaleHeader(6, darkHeaderMat);
        g.add(header);
      },
    });

    // 10. ICSP Programming Header (6-Pin)
    registerComponent({
      id: 'arduino_icsp',
      name: 'ICSP Programming Header (6-Pin)',
      info: 'In-Circuit Serial Programming (SPI: MISO, MOSI, SCK, RESET, 5V, GND) for flashing bootloaders directly.',
      basePos: new THREE.Vector3(1.82, 0.04, -0.04),
      explodeOffset: new THREE.Vector3(0.45, 0.75, 0),
      labelOffset: new THREE.Vector3(0, 0.32, 0),
      buildFn: (g) => {
        const pinGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.26, 0.032));
        for (let col = 0; col < 2; col++) {
          for (let row = 0; row < 3; row++) {
            const pin = new THREE.Mesh(pinGeo, goldPinMat);
            pin.position.set((col - 0.5) * 0.12, 0.13, (row - 1) * 0.12);
            g.add(pin);
          }
        }
      },
    });

    // 11. Power Capacitors & Status LEDs
    registerComponent({
      id: 'arduino_power_caps_leds',
      name: 'Power Capacitors & Status LEDs',
      info: 'Dual 47µF aluminum electrolytic decoupling capacitors for voltage stabilization plus TX/RX and ON status LEDs.',
      basePos: new THREE.Vector3(-0.58, 0.04, 0.78),
      explodeOffset: new THREE.Vector3(0, 0.65, 0.15),
      labelOffset: new THREE.Vector3(0, 0.36, 0),
      buildFn: (g) => {
        const capGeo = trackGeo(new THREE.CylinderGeometry(0.165, 0.165, 0.34, 32));
        for (const cx of [-0.2, 0.2]) {
          const cap = new THREE.Mesh(capGeo, capSilverMat);
          cap.position.set(cx, 0.17, 0);
          g.add(cap);
        }

        const amberLedMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xfde047,
            emissive: 0xca8a04,
            emissiveIntensity: 0.45,
            roughness: 0.3,
          }),
        );
        const ledGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.045, 0.07));
        for (const lz of [-1.12, -0.98]) {
          const led = new THREE.Mesh(ledGeo, amberLedMat);
          led.position.set(0.08, 0.022, lz);
          g.add(led);
        }

        const greenLedMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x86efac,
            emissive: 0x16a34a,
            emissiveIntensity: 0.45,
            roughness: 0.3,
          }),
        );
        const onLed = new THREE.Mesh(ledGeo, greenLedMat);
        onLed.position.set(1.92, 0.022, -1.52);
        g.add(onLed);
      },
    });

    const applySelectionAndLabels = (partId: string | null, allLabels: boolean) => {
      for (const p of parts) {
        const isSelected = p.id === partId;
        p.group.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              if (mat && 'emissive' in mat) {
                const baseHex =
                  typeof mat.userData.baseEmissive === 'number'
                    ? mat.userData.baseEmissive
                    : 0x000000;
                (mat as THREE.MeshStandardMaterial).emissive.setHex(
                  isSelected ? 0x3b2c00 : baseHex,
                );
              }
            }
          }
        });
        p.labelEl.style.display = isSelected || allLabels ? 'flex' : 'none';
      }
    };

    const updateLabels = () => {
      const vw = container.clientWidth;
      const vh = container.clientHeight;
      if (vw <= 0 || vh <= 0) return;

      for (const p of parts) {
        if (p.labelEl.style.display === 'none') continue;

        _tempVec.copy(p.group.position).add(p.labelOffset);
        _tempVec.project(camera);

        if (_tempVec.z > 1) {
          p.labelEl.style.opacity = '0';
          continue;
        }

        const x = (_tempVec.x * 0.5 + 0.5) * vw;
        const y = (-_tempVec.y * 0.5 + 0.5) * vh;

        p.labelEl.style.opacity = '1';
        p.labelEl.style.left = `${x}px`;
        p.labelEl.style.top = `${y}px`;
      }
    };

    if (explodedRef.current) {
      for (const p of parts) {
        p.group.position.copy(p.explodePos);
      }
    }
    applySelectionAndLabels(selectedPartIdRef.current, showAllLabelsRef.current);

    const reticle = createFloorReticle(2.4);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(unoRoot, 0.06, 2.4);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(unoRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(unoRoot, reticle);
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
        const alpha = isSoftwareGl ? 0.28 : 1 - Math.pow(0.9, dt * 60);

        let stillAnimating = false;

        for (const p of parts) {
          const target = explodedRef.current ? p.explodePos : p.basePos;
          if (p.group.position.distanceToSquared(target) > 0.000001) {
            p.group.position.lerp(target, alpha);
            if (p.group.position.distanceToSquared(target) <= 0.000001) {
              p.group.position.copy(target);
            } else {
              stillAnimating = true;
            }
          }
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, unoRoot, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, unoRoot, liveArActiveRef.current && !isSoftwareGl, 0)) {
          stillAnimating = true;
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          stillAnimating = true;
        }

        updateLabels();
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
      syncExplode: (nextExploded: boolean) => {
        explodedRef.current = nextExploded;
        lastTimestamp = performance.now();
        requestRender();
      },
      syncSelectionAndLabels: (nextPartId: string | null, allLabels: boolean) => {
        applySelectionAndLabels(nextPartId, allLabels);
        updateLabels();
        requestRender();
      },
      resetView: () => {
        smoothReset.cancel();
        camera.position.copy(DEFAULT_CAM_POS);
        controls.target.copy(DEFAULT_TARGET);
        controls.update();
        updateLabels();
        requestRender();
      },
      smoothResetView: () => {
        smoothReset.start(camera, controls, DEFAULT_CAM_POS, DEFAULT_TARGET, isSoftwareGl);
        requestRender();
      },
      syncBackdrop: (active: boolean) => {
        scene.background = active ? null : unoBgColor;
        renderer.setClearColor(active ? 0x000000 : bgHex, active ? 0 : 1);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(unoRoot, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(unoRoot, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), unoRoot, false, 0);
        }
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
      const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moveDist > 6) return;

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);

      if (hits.length > 0) {
        const record = hits[0].object.userData.partRecord as UnoPartRecord | undefined;
        if (record) {
          applySelectionAndLabels(record.id, showAllLabelsRef.current);
          onSelectPartRef.current(record.id);
          requestRender();
          return;
        }
      }

      if (selectedPartIdRef.current !== null) {
        applySelectionAndLabels(null, showAllLabelsRef.current);
        onSelectPartRef.current(null);
        requestRender();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 45) return;
      lastHoverCheck = now;

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);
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
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      unregisterHandGesture();
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      controls.dispose();
      reticle.dispose();
      labelsLayer.replaceChildren();

      for (const g of new Set(geometries)) {
        g.dispose();
      }
      for (const m of new Set(materials)) {
        m.dispose();
      }
      for (const t of new Set(textures)) {
        t.dispose();
      }

      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.syncExplode(exploded);
  }, [exploded]);

  useEffect(() => {
    controllerRef.current?.syncSelectionAndLabels(selectedPartId, showAllLabels);
  }, [selectedPartId, showAllLabels]);

  useEffect(() => {
    if (mountedResetTokenRef.current === resetViewToken) return;
    mountedResetTokenRef.current = resetViewToken;
    controllerRef.current?.resetView();
  }, [resetViewToken]);

  useEffect(() => {
    controllerRef.current?.syncBackdrop(cameraBackdrop !== 'off');
  }, [cameraBackdrop]);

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

  return (
    <div
      className={`relative z-10 w-full h-full ${
        backdropActive ? 'bg-transparent' : 'bg-[#0b0d10]'
      }`}
    >
      <div
        ref={containerRef}
        data-testid="arduino-viewport"
        className="relative w-full h-full select-none"
      >
        <div
          id="labels-layer"
          ref={labelsLayerRef}
          className="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
        />
      </div>
      {contextLost && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0b0d10]/95 text-slate-200 text-sm">
          3D graphics context interrupted. Restoring studio viewport...
        </div>
      )}
    </div>
  );
}
