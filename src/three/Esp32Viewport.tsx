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

interface Esp32ViewportProps {
  exploded: boolean;
  showAllLabels: boolean;
  resetViewToken: number;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
}

interface EspPartRecord {
  id: string;
  name: string;
  info: string;
  group: THREE.Group;
  basePos: THREE.Vector3;
  explodePos: THREE.Vector3;
  labelOffset: THREE.Vector3;
  labelEl: HTMLDivElement;
}

const DEFAULT_CAM_POS = new THREE.Vector3(-0.22, 2.55, 4.15);
const DEFAULT_TARGET = new THREE.Vector3(0.0, -0.05, 0.0);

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

function createRoundedBoardShape(
  width: number,
  height: number,
  radius: number,
): THREE.Shape {
  const s = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;

  s.moveTo(x + radius, y);
  s.lineTo(x + width - radius, y);
  s.quadraticCurveTo(x + width, y, x + width, y + radius);
  s.lineTo(x + width, y + height - radius);
  s.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  s.lineTo(x + radius, y + height);
  s.quadraticCurveTo(x, y + height, x, y + height - radius);
  s.lineTo(x, y + radius);
  s.quadraticCurveTo(x, y, x + radius, y);
  return s;
}

function createEsp32PcbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 544;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2b2f36';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#3f4756';
  ctx.lineWidth = 3;

  for (let i = 0; i < 15; i++) {
    const px = 115 + i * 56;
    ctx.beginPath();
    ctx.moveTo(px, 55);
    ctx.lineTo(px + 28, 130);
    ctx.lineTo(px + 28, 220);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(px, 488);
    ctx.lineTo(px - 24, 410);
    ctx.lineTo(px - 24, 330);
    ctx.stroke();
  }

  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(640 + i * 22, 160);
    ctx.lineTo(720 + i * 22, 260);
    ctx.lineTo(720 + i * 22, 380);
    ctx.stroke();
  }

  ctx.fillStyle = '#d9a738';
  const vias: Array<[number, number]> = [
    [565, 225], [585, 275], [610, 355], [655, 210], [695, 345],
    [745, 215], [785, 330], [820, 240], [865, 390], [905, 165],
    [210, 415], [340, 415], [470, 415],
  ];
  for (const [vx, vy] of vias) {
    ctx.beginPath();
    ctx.arc(vx, vy, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const mapX = (bx: number) => ((bx + 2.35) / 4.7) * canvas.width;
  const mapY = (bz: number) => ((bz + 1.25) / 2.5) * canvas.height;

  const holes: Array<[number, number]> = [
    [-2.12, -1.02],
    [2.12, -1.02],
    [-2.12, 1.02],
    [2.12, 1.02],
  ];
  for (const [hx, hz] of holes) {
    const cx = mapX(hx);
    const cy = mapY(hz);

    ctx.fillStyle = '#454c59';
    ctx.beginPath();
    ctx.arc(cx, cy, 17, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0b0d10';
    ctx.beginPath();
    ctx.arc(cx, cy, 10.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(972, 468);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('ESP32 DEV', 0, 0);

  ctx.font = 'bold 13px monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.80)';
  ctx.fillText('DOIT • 30-PIN', 4, 22);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createWroomShieldTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#cfd6df');
  grad.addColorStop(0.5, '#bfc8d4');
  grad.addColorStop(1, '#aeb8c6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(71, 85, 105, 0.45)';
  ctx.lineWidth = 5;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.save();
  ctx.translate(256, 256);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 36px monospace';
  ctx.fillText('ESP-WROOM-32', 0, -24);

  ctx.font = 'bold 18px monospace';
  ctx.fillStyle = '#475569';
  ctx.fillText('240MHz • Wi-Fi + BLE', 0, 12);
  ctx.fillText('FCC ID: 2AC7Z', 0, 40);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createRotatedIcTexture(
  bgColor: string,
  line1: string,
  line2: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 256, 256);

  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(line1, 0, -6);

  if (line2) {
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fillText(line2, 0, 24);
  }
  ctx.restore();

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

export function Esp32Viewport({
  exploded,
  showAllLabels,
  resetViewToken,
  selectedPartId,
  onSelectPart,
}: Esp32ViewportProps) {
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
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    const bgHex = 0x0b0d10;
    const espBgColor = new THREE.Color(bgHex);
    scene.background = backdropActiveRef.current ? null : espBgColor;
    renderer.setClearColor(
      backdropActiveRef.current ? 0x000000 : bgHex,
      backdropActiveRef.current ? 0 : 1,
    );

    const camera = new THREE.PerspectiveCamera(
      36,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.copy(DEFAULT_TARGET);
    controls.minDistance = 2.0;
    controls.maxDistance = 14.0;
    controls.update();

    scene.add(new THREE.AmbientLight(0xffffff, 0.95));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.95);
    keyLight.position.set(4, 7, 5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.9);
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

    const pcbTex = trackTex(createEsp32PcbTexture(maxAnisotropy));
    const wroomShieldTex = trackTex(createWroomShieldTexture(maxAnisotropy));
    const ams1117Tex = trackTex(
      createRotatedIcTexture('#2a2e36', 'AMS1117', '3.3V REG', maxAnisotropy),
    );
    const cp2102Tex = trackTex(
      createRotatedIcTexture('#2a2e36', 'CP2102', 'USB-UART', maxAnisotropy),
    );

    const pcbEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.55, metalness: 0.1 }),
    );
    const pcbTopMat = trackMat(
      new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.45, metalness: 0.15 }),
    );
    const moduleSubPcbMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e2025, roughness: 0.5, metalness: 0.15 }),
    );
    const shieldSideMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xbac3cf, metalness: 0.82, roughness: 0.28 }),
    );
    const shieldTopMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: wroomShieldTex,
        metalness: 0.78,
        roughness: 0.28,
      }),
    );
    const silverSteelMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.84, roughness: 0.24 }),
    );
    const switchBodyMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb8c0ca, metalness: 0.45, roughness: 0.35 }),
    );
    const whitePlungerMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.05 }),
    );
    const darkHeaderMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.65, metalness: 0.1 }),
    );
    const pinHoleMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0x0d0f13 }),
    );
    const goldPinMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdfb13b, metalness: 0.88, roughness: 0.22 }),
    );
    const ams1117Mat = trackMat(
      new THREE.MeshStandardMaterial({ map: ams1117Tex, roughness: 0.45, metalness: 0.2 }),
    );
    const cp2102Mat = trackMat(
      new THREE.MeshStandardMaterial({ map: cp2102Tex, roughness: 0.45, metalness: 0.2 }),
    );

    const headerCollarGeo = trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.025, 20));
    const headerPinGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.56, 0.048));

    const buildMaleHeaderStrip = (pinCount: number) => {
      const group = new THREE.Group();
      const pitch = 0.26;
      const totalLen = (pinCount - 1) * pitch + 0.18;

      const spacer = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(totalLen, 0.12, 0.16)),
        darkHeaderMat,
      );
      spacer.position.y = -0.1;
      group.add(spacer);

      for (let i = 0; i < pinCount; i++) {
        const px = (i - (pinCount - 1) / 2) * pitch;

        const collar = new THREE.Mesh(headerCollarGeo, goldPinMat);
        collar.position.set(px, 0.012, 0);

        const pin = new THREE.Mesh(headerPinGeo, goldPinMat);
        pin.position.set(px, -0.18, 0);

        group.add(collar, pin);
      }
      return group;
    };

    const espRoot = new THREE.Group();
    scene.add(espRoot);

    const parts: EspPartRecord[] = [];
    const interactiveMeshes: THREE.Mesh[] = [];

    const registerComponent = (cfg: {
      id: string;
      name: string;
      info: string;
      basePos: THREE.Vector3;
      explodeOffset: THREE.Vector3;
      labelOffset?: THREE.Vector3;
      buildFn: (group: THREE.Group) => void;
    }): EspPartRecord => {
      const group = new THREE.Group();
      group.position.copy(cfg.basePos);
      cfg.buildFn(group);
      espRoot.add(group);

      const labelEl = buildLabelElement(cfg.name);
      labelsLayer.appendChild(labelEl);

      const record: EspPartRecord = {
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
                  copy.userData.baseEmissive = (
                    copy as THREE.MeshStandardMaterial
                  ).emissive.getHex();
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
                copy.userData.baseEmissive = (
                  copy as THREE.MeshStandardMaterial
                ).emissive.getHex();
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

    // 1. ESP32 DevKit V1 PCB
    registerComponent({
      id: 'esp32_pcb',
      name: 'ESP32 DevKit V1 PCB (30-Pin)',
      info: 'Double-sided FR-4 development board (51.5mm × 28.0mm) with 30-pin breadboard layout and 4 mounting holes.',
      basePos: new THREE.Vector3(0, 0, 0),
      explodeOffset: new THREE.Vector3(0, -0.45, 0),
      labelOffset: new THREE.Vector3(0.6, 0.05, 0.72),
      buildFn: (g) => {
        const shape = createRoundedBoardShape(4.7, 2.5, 0.14);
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
          uv.setXY(i, (x + 2.35) / 4.7, (y + 1.25) / 2.5);
        }
        uv.needsUpdate = true;
        topGeo.rotateX(-Math.PI / 2);
        topGeo.translate(0, 0.041, 0);

        const topFace = new THREE.Mesh(topGeo, pcbTopMat);
        g.add(boardBase, topFace);
      },
    });

    // 2. ESP-WROOM-32 Wi-Fi + BLE Module
    registerComponent({
      id: 'esp32_wroom32',
      name: 'ESP-WROOM-32 Wi-Fi + BLE Module',
      info: 'Xtensa dual-core 32-bit LX6 microprocessor (240 MHz, 4MB SPI Flash, 520KB SRAM) with Wi-Fi 802.11 b/g/n and Bluetooth 4.2.',
      basePos: new THREE.Vector3(-0.62, 0.04, 0),
      explodeOffset: new THREE.Vector3(-0.2, 0.95, 0),
      labelOffset: new THREE.Vector3(0, 0.34, 0),
      buildFn: (g) => {
        const subBoard = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(2.14, 0.045, 1.84)),
          moduleSubPcbMat,
        );
        subBoard.position.set(-0.31, 0.022, 0);
        g.add(subBoard);

        const shieldMats = [
          shieldSideMat,
          shieldSideMat,
          shieldTopMat,
          shieldSideMat,
          shieldSideMat,
          shieldSideMat,
        ];
        const shield = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.5, 0.24, 1.8)),
          shieldMats,
        );
        shield.position.set(0, 0.16, 0);
        g.add(shield);
      },
    });

    // 3. 2.4 GHz Meandered PCB Antenna
    registerComponent({
      id: 'esp32_antenna',
      name: '2.4 GHz Meandered PCB Antenna',
      info: 'Quarter-wave inverted-F meandered gold copper trace antenna tuned to the 2.4 GHz ISM band for wireless RF transmission.',
      basePos: new THREE.Vector3(-1.68, 0.085, 0),
      explodeOffset: new THREE.Vector3(-0.45, 1.15, 0),
      labelOffset: new THREE.Vector3(0, 0.14, 0),
      buildFn: (g) => {
        const traceH = 0.02;
        const traceW = 0.082;

        const segments: Array<[number, number, number, number]> = [
          [0.14, -0.68, 0.34, traceW],
          [-0.02, -0.5, traceW, 0.44],
          [0.12, -0.32, 0.34, traceW],
          [0.26, -0.16, traceW, 0.4],
          [0.12, 0.0, 0.34, traceW],
          [-0.02, 0.18, traceW, 0.44],
          [0.12, 0.36, 0.34, traceW],
          [0.26, 0.52, traceW, 0.4],
          [0.1, 0.68, 0.38, traceW],
        ];

        for (const [sx, sz, lx, lz] of segments) {
          const seg = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(lx, traceH, lz)),
            goldPinMat,
          );
          seg.position.set(sx, traceH / 2, sz);
          g.add(seg);
        }
      },
    });

    // 4. AMS1117 3.3V Voltage Regulator
    registerComponent({
      id: 'esp32_ams1117',
      name: 'AMS1117 3.3V Voltage Regulator',
      info: 'Low-dropout (LDO) linear regulator stepping 5V USB/VIN input down to a clean 3.3V supply (up to 800mA) for the ESP32.',
      basePos: new THREE.Vector3(0.45, 0.04, 0.34),
      explodeOffset: new THREE.Vector3(0, 0.78, 0.1),
      labelOffset: new THREE.Vector3(0, 0.18, 0),
      buildFn: (g) => {
        const body = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.36, 0.11, 0.52)),
          ams1117Mat,
        );
        body.position.y = 0.055;
        g.add(body);

        const tab = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.11, 0.03, 0.28)),
          silverSteelMat,
        );
        tab.position.set(-0.22, 0.02, 0);
        g.add(tab);

        const leadGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.03, 0.065));
        for (const pz of [-0.17, 0, 0.17]) {
          const pin = new THREE.Mesh(leadGeo, silverSteelMat);
          pin.position.set(0.22, 0.02, pz);
          g.add(pin);
        }
      },
    });

    // 5. CP2102 USB-to-UART Bridge
    registerComponent({
      id: 'esp32_cp2102',
      name: 'CP2102 USB-to-UART Bridge',
      info: 'Single-chip Silicon Labs USB-to-UART serial bridge with auto-reset transistor logic for seamless firmware flashing.',
      basePos: new THREE.Vector3(0.98, 0.04, -0.05),
      explodeOffset: new THREE.Vector3(0.05, 0.85, -0.05),
      labelOffset: new THREE.Vector3(0, 0.16, 0),
      buildFn: (g) => {
        const chip = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.54, 0.09, 0.54)),
          cp2102Mat,
        );
        chip.position.y = 0.045;
        g.add(chip);

        const trimZ = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.42, 0.025, 0.58)),
          silverSteelMat,
        );
        trimZ.position.y = 0.015;
        const trimX = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.58, 0.025, 0.42)),
          silverSteelMat,
        );
        trimX.position.y = 0.015;
        g.add(trimZ, trimX);
      },
    });

    // 6. Micro-USB Port
    registerComponent({
      id: 'esp32_micro_usb',
      name: 'Micro-USB Port (Power & Serial)',
      info: '5-pin Micro-USB Type-B receptacle providing 5V board power and bidirectional UART serial communication.',
      basePos: new THREE.Vector3(2.08, 0.04, 0.0),
      explodeOffset: new THREE.Vector3(0.65, 0.65, 0),
      labelOffset: new THREE.Vector3(0, 0.34, 0),
      buildFn: (g) => {
        const shell = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.66, 0.28, 0.64)),
          silverSteelMat,
        );
        shell.position.y = 0.14;

        const opening = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.03, 0.14, 0.44)),
          pinHoleMat,
        );
        opening.position.set(0.325, 0.14, 0);

        const tongue = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.04, 0.04, 0.28)),
          silverSteelMat,
        );
        tongue.position.set(0.32, 0.14, 0);

        g.add(shell, opening, tongue);
      },
    });

    // 7. EN (Reset) Button & Power LED
    const switchBodyGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.11, 0.34));
    const switchPlungerGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.08, 24));

    registerComponent({
      id: 'esp32_en_led',
      name: 'EN (Reset) Button & Power LED',
      info: 'Hardware reset push button pulling CHIP_PU (EN) low to reboot the ESP32, paired with the red 3.3V power LED.',
      basePos: new THREE.Vector3(1.66, 0.04, 0.62),
      explodeOffset: new THREE.Vector3(0.25, 0.72, 0.25),
      labelOffset: new THREE.Vector3(0, 0.22, 0),
      buildFn: (g) => {
        const body = new THREE.Mesh(switchBodyGeo, switchBodyMat);
        body.position.y = 0.055;

        const plunger = new THREE.Mesh(switchPlungerGeo, whitePlungerMat);
        plunger.position.y = 0.14;

        const redLedMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xff5533,
            emissive: 0xdc2626,
            emissiveIntensity: 0.65,
            roughness: 0.3,
          }),
        );
        const pwrLed = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.11, 0.055, 0.13)),
          redLedMat,
        );
        pwrLed.position.set(-0.23, 0.028, 0.03);

        g.add(body, plunger, pwrLed);
      },
    });

    // 8. BOOT (GPIO0) Tactile Switch
    registerComponent({
      id: 'esp32_boot_btn',
      name: 'BOOT (GPIO0) Tactile Switch',
      info: 'Pulls GPIO0 low during reset to place the ESP32 ROM bootloader into UART serial download mode.',
      basePos: new THREE.Vector3(1.66, 0.04, -0.62),
      explodeOffset: new THREE.Vector3(0.25, 0.72, -0.25),
      labelOffset: new THREE.Vector3(0, 0.22, 0),
      buildFn: (g) => {
        const body = new THREE.Mesh(switchBodyGeo, switchBodyMat);
        body.position.y = 0.055;

        const plunger = new THREE.Mesh(switchPlungerGeo, whitePlungerMat);
        plunger.position.y = 0.14;

        g.add(body, plunger);
      },
    });

    // 9. GPIO Header Row A (15-Pin Front)
    registerComponent({
      id: 'esp32_gpio_a',
      name: 'GPIO Header Row A (15-Pin)',
      info: '15-pin male header exposing 3V3, GND, D15, D2, D4, RX2, TX2, D5, D18, D19, D21, RX0, TX0, D22, and D23.',
      basePos: new THREE.Vector3(0, 0.04, 1.04),
      explodeOffset: new THREE.Vector3(0, -0.68, 0.35),
      labelOffset: new THREE.Vector3(-0.75, 0.12, 0),
      buildFn: (g) => {
        g.add(buildMaleHeaderStrip(15));
      },
    });

    // 10. GPIO Header Row B (15-Pin Rear)
    registerComponent({
      id: 'esp32_gpio_b',
      name: 'GPIO Header Row B (15-Pin)',
      info: '15-pin male header exposing EN, VP, VN, D34, D35, D32, D33, D25, D26, D27, D14, D12, GND, D13, and VIN.',
      basePos: new THREE.Vector3(0, 0.04, -1.04),
      explodeOffset: new THREE.Vector3(0, -0.68, -0.35),
      labelOffset: new THREE.Vector3(0.45, 0.12, 0),
      buildFn: (g) => {
        g.add(buildMaleHeaderStrip(15));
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
    reticle.positionBelowObject(espRoot, 0.06, 2.4);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(espRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(espRoot, reticle);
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
        if (dropIn.step(now, espRoot, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, espRoot, liveArActiveRef.current && !isSoftwareGl, 0)) {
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
        scene.background = active ? null : espBgColor;
        renderer.setClearColor(active ? 0x000000 : bgHex, active ? 0 : 1);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(espRoot, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(espRoot, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), espRoot, false, 0);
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
        const record = hits[0].object.userData.partRecord as EspPartRecord | undefined;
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
      updateLabels();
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
      className={`relative z-10 w-full h-full min-h-[520px] flex-1 ${
        backdropActive ? 'bg-transparent' : 'bg-[#0b0d10]'
      }`}
    >
      <div
        ref={containerRef}
        data-testid="esp32-viewport"
        className="relative w-full h-full min-h-[520px] flex-1 select-none"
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
