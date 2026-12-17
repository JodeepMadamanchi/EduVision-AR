import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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

interface RaspberryPi4ViewportProps {
  exploded: boolean;
  showAllLabels: boolean;
  resetViewToken: number;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
}

interface PiPartRecord {
  id: string;
  name: string;
  info: string;
  group: THREE.Group;
  basePos: THREE.Vector3;
  explodePos: THREE.Vector3;
  labelOffset: THREE.Vector3;
  labelEl: HTMLDivElement;
}

const DEFAULT_CAM_POS = new THREE.Vector3(0.4, 3.3, 4.9);
const DEFAULT_TARGET = new THREE.Vector3(0.15, 0.15, 0);

// Pre-allocated scratch vectors for zero per-frame GC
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

function createPcbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 674;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#46a36a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#62bf85';
  ctx.lineWidth = 3;
  for (let i = 0; i < 42; i++) {
    ctx.beginPath();
    const startX = 140 + (i % 14) * 52;
    const startY = 90 + Math.floor(i / 14) * 185;
    ctx.moveTo(startX, startY);
    ctx.lineTo(startX + 45, startY + 35);
    ctx.lineTo(startX + 135, startY + 35);
    ctx.stroke();
  }

  ctx.lineWidth = 2.5;
  for (let i = 0; i < 16; i++) {
    ctx.beginPath();
    ctx.moveTo(390, 290 + i * 7);
    ctx.lineTo(525, 290 + i * 7);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(610, 260 + i * 9);
    ctx.lineTo(830, 230 + i * 12);
    ctx.stroke();
  }

  ctx.fillStyle = '#d9b45b';
  const viaCoords: Array<[number, number]> = [
    [190, 140], [240, 180], [290, 130], [320, 220], [490, 145],
    [560, 140], [640, 165], [700, 210], [740, 270], [720, 350],
    [690, 430], [760, 480], [310, 470], [450, 510], [520, 530],
    [210, 490], [160, 420], [620, 495], [660, 540], [780, 390],
  ];
  for (const [vx, vy] of viaCoords) {
    ctx.beginPath();
    ctx.arc(vx, vy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const holes: Array<[number, number]> = [
    [58, 58],
    [645, 58],
    [58, 616],
    [645, 616],
  ];
  for (const [hx, hy] of holes) {
    ctx.fillStyle = '#e2c16b';
    ctx.beginPath();
    ctx.arc(hx, hy, 27, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0b0d10';
    ctx.beginPath();
    ctx.arc(hx, hy, 15, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('Raspberry Pi 4 Model B', 120, 622);
  ctx.font = 'bold 14px monospace';
  ctx.fillText('GPIO', 240, 108);
  ctx.fillText('DISPLAY', 95, 225);
  ctx.fillText('CAMERA', 565, 385);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createChipTexture(
  bgColor: string,
  title: string,
  subtitle: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 120);

  ctx.font = '16px monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.fillText(subtitle, 128, 150);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createRoundedBoardGeometry(
  width: number,
  depth: number,
  thickness: number,
  radius: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -depth / 2;

  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + depth - radius);
  shape.quadraticCurveTo(x + width, y + depth, x + width - radius, y + depth);
  shape.lineTo(x + radius, y + depth);
  shape.quadraticCurveTo(x, y + depth, x, y + depth - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness / 2, 0);
  return geo;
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

export function RaspberryPi4Viewport({
  exploded,
  showAllLabels,
  resetViewToken,
  selectedPartId,
  onSelectPart,
}: RaspberryPi4ViewportProps) {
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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(initialWidth, initialHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    const bgHex = 0x0b0d10;
    const piBgColor = new THREE.Color(bgHex);
    scene.background = backdropActiveRef.current ? null : piBgColor;
    renderer.setClearColor(
      backdropActiveRef.current ? 0x000000 : bgHex,
      backdropActiveRef.current ? 0 : 1,
    );

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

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

    // Lighting matching the reference setup
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(4, 7, 5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.85);
    fillLight.position.set(-5, 4, -4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xeab308, 0.45);
    rimLight.position.set(2, 2, -6);
    scene.add(rimLight);

    // Track resources for complete disposal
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

    const pcbTex = trackTex(createPcbTexture(maxAnisotropy));
    const socTex = trackTex(
      createChipTexture('#cbd5e1', 'BCM2711', 'ARM Cortex-A72', maxAnisotropy),
    );
    const ramTex = trackTex(
      createChipTexture('#333942', 'LPDDR4', 'SDRAM', maxAnisotropy),
    );

    const pcbEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b8c59, roughness: 0.55, metalness: 0.1 }),
    );
    const pcbTopMat = trackMat(
      new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.45, metalness: 0.15 }),
    );
    const silverSteelMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.82, roughness: 0.24 }),
    );
    const socLidMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: socTex,
        metalness: 0.78,
        roughness: 0.25,
      }),
    );
    const ramChipMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: ramTex,
        metalness: 0.35,
        roughness: 0.45,
      }),
    );
    const darkPlasticMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.6, metalness: 0.1 }),
    );
    const whitePlasticMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.05 }),
    );
    const goldPinMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd9a738, metalness: 0.88, roughness: 0.22 }),
    );
    const portSlotMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0x0f172a }),
    );
    const socSubMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2c6e49, roughness: 0.5 }),
    );
    const usb3BlueMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0x2563eb }),
    );
    const collarMats = [0xef4444, 0xef4444, 0x60a5fa, 0x334155, 0x86efac].map((c) =>
      trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 })),
    );

    const piRoot = new THREE.Group();
    scene.add(piRoot);

    const parts: PiPartRecord[] = [];
    const interactiveMeshes: THREE.Mesh[] = [];

    const registerComponent = (cfg: {
      id: string;
      name: string;
      info: string;
      basePos: THREE.Vector3;
      explodeOffset: THREE.Vector3;
      labelOffset?: THREE.Vector3;
      buildFn: (group: THREE.Group) => void;
    }): PiPartRecord => {
      const group = new THREE.Group();
      group.position.copy(cfg.basePos);
      cfg.buildFn(group);
      piRoot.add(group);

      const labelEl = buildLabelElement(cfg.name);
      labelsLayer.appendChild(labelEl);

      const record: PiPartRecord = {
        id: cfg.id,
        name: cfg.name,
        info: cfg.info,
        group,
        basePos: cfg.basePos.clone(),
        explodePos: cfg.basePos.clone().add(cfg.explodeOffset),
        labelOffset: cfg.labelOffset ?? new THREE.Vector3(0, 0.15, 0),
        labelEl,
      };

      const clonedMaterials = new Map<THREE.Material, THREE.Material>();
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((m) => {
              let copy = clonedMaterials.get(m);
              if (!copy) {
                copy = m.clone();
                clonedMaterials.set(m, copy);
                materials.push(copy);
              }
              return copy;
            });
          } else if (mesh.material) {
            let copy = clonedMaterials.get(mesh.material);
            if (!copy) {
              copy = mesh.material.clone();
              clonedMaterials.set(mesh.material, copy);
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

    // 1. 4-Layer Green PCB Substrate
    registerComponent({
      id: 'rpi4_pcb',
      name: 'Raspberry Pi 4 PCB',
      info: '4-layer printed circuit board (85mm × 56mm) with copper signal routing, ground planes, and 4 mounting holes.',
      basePos: new THREE.Vector3(0, 0, 0),
      explodeOffset: new THREE.Vector3(0, -0.45, 0),
      labelOffset: new THREE.Vector3(-0.9, 0.05, 0.75),
      buildFn: (g) => {
        const boardGeo = trackGeo(createRoundedBoardGeometry(4.25, 2.8, 0.08, 0.14));
        const boardMesh = new THREE.Mesh(boardGeo, pcbEdgeMat);
        const topGeo = trackGeo(new THREE.PlaneGeometry(4.2, 2.75));
        const topSurface = new THREE.Mesh(topGeo, pcbTopMat);
        topSurface.rotation.x = -Math.PI / 2;
        topSurface.position.y = 0.041;
        g.add(boardMesh, topSurface);
      },
    });

    // 2. 40-Pin GPIO Header
    registerComponent({
      id: 'rpi4_gpio',
      name: '40-Pin GPIO Header',
      info: 'Standard 2.54mm pitch 40-pin general-purpose I/O header supporting 3.3V/5V power, I2C, SPI, UART, and PWM.',
      basePos: new THREE.Vector3(-0.72, 0.04, -1.16),
      explodeOffset: new THREE.Vector3(0, 0.95, -0.35),
      labelOffset: new THREE.Vector3(0, 0.34, 0),
      buildFn: (g) => {
        const baseBar = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(2.04, 0.1, 0.24)),
          darkPlasticMat,
        );
        baseBar.position.y = 0.05;
        g.add(baseBar);

        const pinGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.24, 0.026));
        const collarGeo = trackGeo(new THREE.BoxGeometry(0.065, 0.04, 0.065));

        for (let col = 0; col < 20; col++) {
          const px = -0.95 + col * 0.1;
          for (let row = 0; row < 2; row++) {
            const pz = row === 0 ? -0.05 : 0.05;
            const pin = new THREE.Mesh(pinGeo, goldPinMat);
            pin.position.set(px, 0.2, pz);
            g.add(pin);

            const colorIdx =
              col < 2 ? 0 : col === 2 || col === 3 ? 2 : col % 3 === 0 ? 3 : 4;
            const collar = new THREE.Mesh(collarGeo, collarMats[colorIdx]);
            collar.position.set(px, 0.11, pz);
            g.add(collar);
          }
        }
      },
    });

    // 3. Broadcom BCM2711 SoC
    registerComponent({
      id: 'rpi4_soc',
      name: 'Broadcom BCM2711 SoC',
      info: 'Quad-core ARM Cortex-A72 (ARMv8) 64-bit processor @ 1.8GHz with VideoCore VI GPU supporting 4Kp60 H.265 decode.',
      basePos: new THREE.Vector3(-0.62, 0.04, 0.04),
      explodeOffset: new THREE.Vector3(0, 1.15, 0),
      labelOffset: new THREE.Vector3(0, 0.12, 0),
      buildFn: (g) => {
        const sub = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.76, 0.03, 0.76)),
          socSubMat,
        );
        sub.position.y = 0.015;

        const lid = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.66, 0.075, 0.66)),
          socLidMat,
        );
        lid.position.y = 0.065;
        g.add(sub, lid);
      },
    });

    // 4. LPDDR4 SDRAM Chip
    registerComponent({
      id: 'rpi4_sdram',
      name: 'LPDDR4-3200 SDRAM',
      info: 'High-speed low-power DDR4 system memory chip (available in 1GB, 2GB, 4GB, or 8GB capacities).',
      basePos: new THREE.Vector3(0.16, 0.04, -0.06),
      explodeOffset: new THREE.Vector3(0, 0.95, 0),
      labelOffset: new THREE.Vector3(0, 0.1, 0),
      buildFn: (g) => {
        const ram = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.54, 0.075, 0.66)),
          ramChipMat,
        );
        ram.position.y = 0.038;
        g.add(ram);
      },
    });

    // 5. MIPI DSI Display Connector
    registerComponent({
      id: 'rpi4_dsi',
      name: 'MIPI DSI Display Port',
      info: '2-lane MIPI Display Serial Interface ribbon connector for official Raspberry Pi touchscreens and LCD panels.',
      basePos: new THREE.Vector3(-1.86, 0.04, -0.02),
      explodeOffset: new THREE.Vector3(-0.35, 0.75, 0),
      labelOffset: new THREE.Vector3(0, 0.18, 0),
      buildFn: (g) => {
        const housing = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.22, 0.17, 0.88)),
          whitePlasticMat,
        );
        housing.position.y = 0.085;
        const slot = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.05, 0.04, 0.76)),
          darkPlasticMat,
        );
        slot.position.y = 0.172;
        g.add(housing, slot);
      },
    });

    // 6. MIPI CSI Camera Connector
    registerComponent({
      id: 'rpi4_csi',
      name: 'MIPI CSI Camera Port',
      info: '2-lane MIPI Camera Serial Interface ribbon connector for Raspberry Pi Camera Modules.',
      basePos: new THREE.Vector3(0.42, 0.04, 0.56),
      explodeOffset: new THREE.Vector3(0, 0.75, 0),
      labelOffset: new THREE.Vector3(0, 0.18, 0),
      buildFn: (g) => {
        const housing = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.22, 0.17, 0.84)),
          whitePlasticMat,
        );
        housing.position.y = 0.085;
        const slot = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.05, 0.04, 0.72)),
          darkPlasticMat,
        );
        slot.position.y = 0.172;
        g.add(housing, slot);
      },
    });

    // 7. USB-C Power Port
    registerComponent({
      id: 'rpi4_usbc',
      name: 'USB-C Power Input',
      info: '5V DC / 3A minimum USB Type-C power delivery receptacle supporting USB OTG data.',
      basePos: new THREE.Vector3(-1.68, 0.04, 1.24),
      explodeOffset: new THREE.Vector3(-0.2, 0.55, 0.45),
      labelOffset: new THREE.Vector3(0, 0.18, 0),
      buildFn: (g) => {
        const shell = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.46, 0.17, 0.36)),
          silverSteelMat,
        );
        shell.position.y = 0.085;
        const slot = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.32, 0.07, 0.03)),
          portSlotMat,
        );
        slot.position.set(0, 0.085, 0.175);
        g.add(shell, slot);
      },
    });

    // 8. Micro-HDMI 0 Port
    registerComponent({
      id: 'rpi4_hdmi0',
      name: 'Micro-HDMI 0 (4Kp60)',
      info: 'Primary micro-HDMI output supporting up to 4K resolution at 60Hz.',
      basePos: new THREE.Vector3(-0.96, 0.04, 1.25),
      explodeOffset: new THREE.Vector3(-0.08, 0.55, 0.45),
      labelOffset: new THREE.Vector3(0, 0.16, 0),
      buildFn: (g) => {
        const shell = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.36, 0.14, 0.34)),
          silverSteelMat,
        );
        shell.position.y = 0.07;
        const slot = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.24, 0.05, 0.03)),
          portSlotMat,
        );
        slot.position.set(0, 0.07, 0.165);
        g.add(shell, slot);
      },
    });

    // 9. Micro-HDMI 1 Port
    registerComponent({
      id: 'rpi4_hdmi1',
      name: 'Micro-HDMI 1 (Dual Display)',
      info: 'Secondary micro-HDMI output enabling dual-monitor 4K desktop configurations.',
      basePos: new THREE.Vector3(-0.28, 0.04, 1.25),
      explodeOffset: new THREE.Vector3(0.05, 0.55, 0.45),
      labelOffset: new THREE.Vector3(0, 0.16, 0),
      buildFn: (g) => {
        const shell = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.36, 0.14, 0.34)),
          silverSteelMat,
        );
        shell.position.y = 0.07;
        const slot = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.24, 0.05, 0.03)),
          portSlotMat,
        );
        slot.position.set(0, 0.07, 0.165);
        g.add(shell, slot);
      },
    });

    // 10. 3.5mm 4-Pole AV Jack
    registerComponent({
      id: 'rpi4_audio',
      name: '3.5mm Stereo Audio & Video Jack',
      info: '4-pole TRRS analog stereo audio and composite video output port.',
      basePos: new THREE.Vector3(0.46, 0.04, 1.18),
      explodeOffset: new THREE.Vector3(0.15, 0.55, 0.45),
      labelOffset: new THREE.Vector3(0, 0.24, 0),
      buildFn: (g) => {
        const body = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.38, 0.24, 0.44)),
          darkPlasticMat,
        );
        body.position.y = 0.12;
        const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 24));
        barrelGeo.rotateX(Math.PI / 2);
        const barrel = new THREE.Mesh(barrelGeo, whitePlasticMat);
        barrel.position.set(0, 0.12, 0.24);
        g.add(body, barrel);
      },
    });

    // 11. Gigabit Ethernet Port
    registerComponent({
      id: 'rpi4_ethernet',
      name: 'Gigabit Ethernet (RJ45)',
      info: 'True Gigabit Ethernet controller with Power-over-Ethernet (PoE) 4-pin header support.',
      basePos: new THREE.Vector3(1.74, 0.04, -0.86),
      explodeOffset: new THREE.Vector3(0.65, 0.65, -0.25),
      labelOffset: new THREE.Vector3(0, 0.65, 0),
      buildFn: (g) => {
        const block = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.96, 0.64, 0.74)),
          silverSteelMat,
        );
        block.position.y = 0.32;
        const opening = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.03, 0.42, 0.52)),
          portSlotMat,
        );
        opening.position.set(0.475, 0.32, 0);
        g.add(block, opening);
      },
    });

    // 12. Dual USB 3.0 Ports
    registerComponent({
      id: 'rpi4_usb3',
      name: 'Dual USB 3.0 Ports',
      info: 'Two high-speed 5 Gbps SuperSpeed USB 3.0 Type-A ports for external SSDs and high-bandwidth peripherals.',
      basePos: new THREE.Vector3(1.76, 0.04, 0.02),
      explodeOffset: new THREE.Vector3(0.65, 0.55, 0),
      labelOffset: new THREE.Vector3(0, 0.68, 0),
      buildFn: (g) => {
        const block = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.88, 0.68, 0.68)),
          silverSteelMat,
        );
        block.position.y = 0.34;
        const slotGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.16, 0.52));
        const tongueGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.05, 0.44));
        for (const yOff of [0.2, 0.48]) {
          const slot = new THREE.Mesh(slotGeo, portSlotMat);
          slot.position.set(0.435, yOff, 0);
          const tongue = new THREE.Mesh(tongueGeo, usb3BlueMat);
          tongue.position.set(0.438, yOff + 0.03, 0);
          g.add(slot, tongue);
        }
        g.add(block);
      },
    });

    // 13. Dual USB 2.0 Ports
    registerComponent({
      id: 'rpi4_usb2',
      name: 'Dual USB 2.0 Ports',
      info: 'Two 480 Mbps USB 2.0 Type-A ports ideal for keyboards, mice, and USB HID controllers.',
      basePos: new THREE.Vector3(1.76, 0.04, 0.88),
      explodeOffset: new THREE.Vector3(0.65, 0.45, 0.25),
      labelOffset: new THREE.Vector3(0, 0.68, 0),
      buildFn: (g) => {
        const block = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.88, 0.68, 0.68)),
          silverSteelMat,
        );
        block.position.y = 0.34;
        const slotGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.16, 0.52));
        for (const yOff of [0.2, 0.48]) {
          const slot = new THREE.Mesh(slotGeo, portSlotMat);
          slot.position.set(0.435, yOff, 0);
          g.add(slot);
        }
        g.add(block);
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
                (mat as THREE.MeshStandardMaterial).emissive.setHex(
                  isSelected ? 0x3b2c00 : 0x000000,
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

    // Initialize exploded state if already set
    if (explodedRef.current) {
      for (const p of parts) {
        p.group.position.copy(p.explodePos);
      }
    }
    applySelectionAndLabels(selectedPartIdRef.current, showAllLabelsRef.current);

    const reticle = createFloorReticle(2.4);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(piRoot, 0.06, 2.4);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(piRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(piRoot, reticle);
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
        if (dropIn.step(now, piRoot, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, piRoot, liveArActiveRef.current && !isSoftwareGl, 0)) {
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
        scene.background = active ? null : piBgColor;
        renderer.setClearColor(active ? 0x000000 : bgHex, active ? 0 : 1);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(piRoot, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(piRoot, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), piRoot, false, 0);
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

    // Raycasting for component click (ignoring orbit drags > 6px)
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
        const record = hits[0].object.userData.partRecord as PiPartRecord | undefined;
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

    // Initial draw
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

      envTarget.dispose();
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
        data-testid="rpi4-viewport"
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
