import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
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

interface HeartViewportProps {
  heartbeat: boolean;
  showLabels: boolean;
  resetViewToken: number;
}

interface HeartPinDef {
  label: string;
  localPos: THREE.Vector3;
  color: string;
}

interface HeartPinRuntime extends HeartPinDef {
  el: HTMLDivElement;
}

const DEFAULT_CAM_POS = new THREE.Vector3(0.2, 0.35, 7.6);
const DEFAULT_TARGET = new THREE.Vector3(0, 0.15, 0);

const HEART_PINS: readonly HeartPinDef[] = [
  { label: 'Aortic Arch', localPos: new THREE.Vector3(0.24, 2.48, -0.1), color: '#f0a3b0' },
  { label: 'Brachiocephalic Trunk', localPos: new THREE.Vector3(-0.34, 3.04, 0.08), color: '#f0a3b0' },
  { label: 'Left Common Carotid', localPos: new THREE.Vector3(0.18, 3.16, -0.05), color: '#f0a3b0' },
  { label: 'Left Subclavian Artery', localPos: new THREE.Vector3(0.64, 3.02, -0.26), color: '#f0a3b0' },
  { label: 'Superior Vena Cava', localPos: new THREE.Vector3(-1.06, 2.45, -0.08), color: '#bd6e86' },
  { label: 'Pulmonary Trunk', localPos: new THREE.Vector3(-0.08, 1.32, 0.68), color: '#d6879c' },
  { label: 'Left Pulmonary Artery', localPos: new THREE.Vector3(1.12, 1.66, -0.25), color: '#d6879c' },
  { label: 'Right Atrium', localPos: new THREE.Vector3(-1.35, 0.55, 0.42), color: '#e894a6' },
  { label: 'Left Atrium', localPos: new THREE.Vector3(0.88, 0.76, -0.95), color: '#e894a6' },
  { label: 'Right Ventricle', localPos: new THREE.Vector3(-0.62, -0.48, 1.24), color: '#de7c90' },
  { label: 'Left Ventricle', localPos: new THREE.Vector3(0.95, -0.45, 0.96), color: '#de7c90' },
  { label: 'Coronary Vessels (LAD)', localPos: new THREE.Vector3(0.24, -0.32, 1.36), color: '#c94a63' },
  { label: 'Inferior Vena Cava', localPos: new THREE.Vector3(-1.08, -1.25, -0.46), color: '#bd6e86' },
  { label: 'Cardiac Apex', localPos: new THREE.Vector3(0.76, -2.08, 0.42), color: '#de7c90' },
];

const _worldPos = new THREE.Vector3();
const _worldCenter = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _pinDir = new THREE.Vector3();
const _projected = new THREE.Vector3();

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

function createOrganicTissueTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 512, 512);

    // 1,800 sinusoidal muscle fiber striations
    for (let i = 0; i < 1800; i++) {
      const x = ((i * 173.3) % 512);
      const y = ((i * 293.7) % 512);
      const angle = Math.sin(y * 0.02) * 0.35 + 0.45;
      const len = 16 + ((i * 19) % 28);
      const dx = Math.cos(angle) * len;
      const dy = Math.sin(angle) * len;
      ctx.strokeStyle =
        i % 2 === 0 ? 'rgba(255, 255, 255, 0.085)' : 'rgba(0, 0, 0, 0.09)';
      ctx.lineWidth = 1 + (i % 2) * 0.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx, y + dy);
      ctx.stroke();
    }

    // 600 radial-gradient pores / micro-highlights
    for (let i = 0; i < 600; i++) {
      const cx = ((i * 349.1) % 512);
      const cy = ((i * 197.9) % 512);
      const r = 2 + ((i * 13) % 7);
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      if (i % 3 === 0) {
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      } else {
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.16)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function buildPinElement(label: string, accent: string): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className =
    'absolute -translate-x-1/2 -translate-y-full flex flex-col items-center pointer-events-none transition-opacity duration-100';

  const pill = document.createElement('div');
  pill.className =
    'rounded-md border border-white/20 bg-[#120b0d]/90 px-2 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap text-[#fde8ee] shadow-[0_6px_16px_rgba(0,0,0,0.6)]';
  const dot = document.createElement('span');
  dot.className = 'mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle';
  dot.style.backgroundColor = accent;
  pill.appendChild(dot);
  pill.appendChild(document.createTextNode(label));

  const stem = document.createElement('div');
  stem.className = 'h-3.5 w-[1px] bg-white/35';

  const anchor = document.createElement('div');
  anchor.className = 'h-1.5 w-1.5 rounded-full border border-white/70';
  anchor.style.backgroundColor = accent;

  wrapper.append(pill, stem, anchor);
  return wrapper;
}

function createSculptedVentricleGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1.65, 96, 96);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);

    const r = Math.hypot(vx, vy, vz) || 1;
    const ny = vy / r;
    const nx = vx / r;
    const nz = vz / r;

    // Flatten slightly anteroposteriorly
    vz *= 0.86;

    if (ny >= 0) {
      // Broaden rounded superior ventricular base
      const broad = 1.0 + 0.14 * ny;
      vx *= broad;
      vz *= 1.0 + 0.08 * ny;
      vy *= 0.88;
    } else {
      // Conical-ovoid inferior taper toward apex tilted toward +X and +Z
      const t = Math.min(1, -ny);
      const taper = Math.pow(1 - t * 0.76, 0.62);
      vx *= taper;
      vz *= taper * 0.94;
      vy *= 1.18;
      vx += 0.68 * Math.pow(t, 1.35);
      vz += 0.28 * Math.pow(t, 1.25);
    }

    // Anterior interventricular sulcus (oblique groove on +Z face)
    if (nz > 0.12) {
      const sulcusX = 0.08 + Math.max(0, -ny) * 0.34;
      const dist = nx - sulcusX;
      const groove = Math.exp(-(dist * dist) / 0.032) * (1 - Math.abs(ny) * 0.35);
      const scale = 1 - groove * 0.068;
      vx *= scale;
      vz *= scale;
    }

    // Posterior interventricular sulcus (groove on -Z face)
    if (nz < -0.15) {
      const sulcusX = -0.04 + Math.max(0, -ny) * 0.28;
      const dist = nx - sulcusX;
      const groove = Math.exp(-(dist * dist) / 0.038) * (1 - Math.abs(ny) * 0.35);
      const scale = 1 - groove * 0.062;
      vx *= scale;
      vz *= scale;
    }

    // Subtle organic muscle undulations
    const undulation =
      0.022 * Math.sin(vx * 4.1 + vy * 3.2) * Math.cos(vz * 3.7 - vy * 2.5);
    const len = Math.hypot(vx, vy, vz) || 1;
    vx += (vx / len) * undulation;
    vy += (vy / len) * undulation;
    vz += (vz / len) * undulation;

    pos.setXYZ(i, vx, vy, vz);
  }

  geo.computeVertexNormals();
  return geo;
}

export function HeartViewport({
  heartbeat,
  showLabels,
  resetViewToken,
}: HeartViewportProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  const heartbeatRef = useRef(heartbeat);
  heartbeatRef.current = heartbeat;

  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;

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
    syncHeartbeat: (playing: boolean) => void;
    syncLabels: (visible: boolean) => void;
    resetView: () => void;
    smoothResetView: () => void;
    syncFloorReticle: (visible: boolean) => void;
    syncXRay: (enabled: boolean) => void;
    syncDropIn: (enabled: boolean) => void;
    syncLiveAr: (active: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    const canvasHost = canvasHostRef.current;
    const labelsLayer = labelsLayerRef.current;
    if (!viewport || !canvasHost || !labelsLayer) return;

    canvasHost.innerHTML = '';
    labelsLayer.replaceChildren();

    const isSoftwareGl = detectSoftwareGl();
    const initialWidth = Math.max(1, viewport.clientWidth);
    const initialHeight = Math.max(1, viewport.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(initialWidth, initialHeight);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    renderer.setClearColor(0x000000, 0);
    canvasHost.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(
      40,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.minDistance = 3.6;
    controls.maxDistance = 15.0;
    controls.update();

    // 5-Light Moist-Specular Rig
    const hemiLight = new THREE.HemisphereLight('#ffe6ec', '#3b1822', 0.95);
    hemiLight.position.set(0, 6, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff5f7', 1.35);
    keyLight.position.set(-4.5, 5.5, 6.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#ffd1dc', 0.72);
    fillLight.position.set(5.5, 1.5, 4.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffe0e8', 0.9);
    rimLight.position.set(0.5, 4.0, -6.5);
    scene.add(rimLight);

    const glintLight = new THREE.PointLight('#ffffff', 0.55, 18);
    glintLight.position.set(1.8, 2.2, 4.2);
    scene.add(glintLight);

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

    const tissueTex = createOrganicTissueTexture();
    textures.push(tissueTex);

    // Rose/Pink Anatomical MeshPhysicalMaterials
    const myocardiumMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#de7c90',
        emissive: '#2b0b12',
        emissiveIntensity: 0.22,
        roughness: 0.26,
        clearcoat: 0.78,
        clearcoatRoughness: 0.16,
        bumpMap: tissueTex,
        bumpScale: 0.022,
        sheen: 0.65,
        sheenColor: new THREE.Color('#ffc2cf'),
      }),
    );
    const atriaMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#e894a6',
        emissive: '#2d0d14',
        emissiveIntensity: 0.2,
        roughness: 0.28,
        clearcoat: 0.75,
        clearcoatRoughness: 0.18,
        bumpMap: tissueTex,
        bumpScale: 0.018,
        sheen: 0.65,
        sheenColor: new THREE.Color('#ffd4de'),
      }),
    );
    const aortaMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#f0a3b0',
        emissive: '#2a0e13',
        emissiveIntensity: 0.18,
        roughness: 0.24,
        clearcoat: 0.82,
        clearcoatRoughness: 0.14,
        bumpMap: tissueTex,
        bumpScale: 0.012,
      }),
    );
    const pulmonaryMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#d6879c',
        emissive: '#240b13',
        emissiveIntensity: 0.18,
        roughness: 0.27,
        clearcoat: 0.76,
        clearcoatRoughness: 0.17,
        bumpMap: tissueTex,
        bumpScale: 0.014,
      }),
    );
    const venaCavaMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#bd6e86',
        emissive: '#1f0911',
        emissiveIntensity: 0.2,
        roughness: 0.3,
        clearcoat: 0.72,
        clearcoatRoughness: 0.2,
        bumpMap: tissueTex,
        bumpScale: 0.014,
      }),
    );
    const pulmonaryVeinMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#e68fa3',
        emissive: '#290b12',
        emissiveIntensity: 0.18,
        roughness: 0.26,
        clearcoat: 0.75,
        clearcoatRoughness: 0.16,
        bumpMap: tissueTex,
        bumpScale: 0.012,
      }),
    );
    const coronaryArteryMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#c94a63',
        emissive: '#330912',
        emissiveIntensity: 0.25,
        roughness: 0.2,
        clearcoat: 0.88,
        clearcoatRoughness: 0.12,
      }),
    );
    const coronaryVeinMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#9e526b',
        emissive: '#210912',
        emissiveIntensity: 0.22,
        roughness: 0.22,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
      }),
    );
    const epicardialFatMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#f4bec6',
        roughness: 0.35,
        clearcoat: 0.65,
        clearcoatRoughness: 0.22,
      }),
    );

    // Helper: Tapered organic vessel tube with exponential base flare & rounded end-caps
    const addTaperedVessel = (
      parent: THREE.Object3D,
      points: THREE.Vector3[],
      rStart: number,
      rEnd: number,
      mat: THREE.Material,
      tubularSegments = 38,
      radialSegments = 20,
      flareStrength = 0.16,
      capStart = true,
      capEnd = true,
    ) => {
      const curve = new THREE.CatmullRomCurve3(points);
      const geo = trackGeo(new THREE.TubeGeometry(curve, tubularSegments, 1, radialSegments, false));
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const frames = curve.computeFrenetFrames(tubularSegments, false);
      const ringSize = radialSegments + 1;

      for (let tIdx = 0; tIdx <= tubularSegments; tIdx++) {
        const u = tIdx / tubularSegments;
        const center = curve.getPointAt(u);
        const flare = 1 + flareStrength * Math.exp(-u * 6.5);
        const radius = THREE.MathUtils.lerp(rStart, rEnd, u) * flare;
        const N = frames.normals[tIdx];
        const B = frames.binormals[tIdx];

        for (let rIdx = 0; rIdx <= radialSegments; rIdx++) {
          const vIdx = tIdx * ringSize + rIdx;
          const v = (rIdx / radialSegments) * Math.PI * 2;
          const sin = Math.sin(v);
          const cos = -Math.cos(v);
          pos.setXYZ(
            vIdx,
            center.x + radius * (cos * N.x + sin * B.x),
            center.y + radius * (cos * N.y + sin * B.y),
            center.z + radius * (cos * N.z + sin * B.z),
          );
        }
      }
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !isSoftwareGl;
      mesh.receiveShadow = !isSoftwareGl;
      parent.add(mesh);

      if (capStart) {
        const startCap = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(rStart * (1 + flareStrength) * 0.98, 16, 12)),
          mat,
        );
        startCap.position.copy(points[0]);
        parent.add(startCap);
      }
      if (capEnd) {
        const endCap = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(rEnd * 0.98, 16, 12)),
          mat,
        );
        endCap.position.copy(points[points.length - 1]);
        parent.add(endCap);
      }
    };

    const heartGroup = new THREE.Group();
    heartGroup.position.set(0, -0.15, 0);
    heartGroup.rotation.set(0.06, -0.14, 0.08);
    scene.add(heartGroup);

    // 1. Sculpted Ventricles
    const ventricleGeo = trackGeo(createSculptedVentricleGeometry());
    const ventriclesMesh = new THREE.Mesh(ventricleGeo, myocardiumMat);
    ventriclesMesh.position.set(0.05, -0.45, 0.05);
    ventriclesMesh.castShadow = !isSoftwareGl;
    ventriclesMesh.receiveShadow = !isSoftwareGl;
    heartGroup.add(ventriclesMesh);

    // 2. Atria & Auricles
    const atriaGroup = new THREE.Group();
    heartGroup.add(atriaGroup);

    const rightAtrium = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.74, 48, 36)),
      atriaMat,
    );
    rightAtrium.position.set(-1.12, 0.55, -0.05);
    rightAtrium.rotation.z = 0.22;
    rightAtrium.scale.set(0.95, 1.08, 0.88);
    rightAtrium.castShadow = !isSoftwareGl;
    atriaGroup.add(rightAtrium);

    // Folded Right Auricle overlapping aortic root
    addTaperedVessel(
      atriaGroup,
      [
        new THREE.Vector3(-0.98, 0.84, 0.26),
        new THREE.Vector3(-0.68, 1.0, 0.56),
        new THREE.Vector3(-0.34, 0.94, 0.72),
        new THREE.Vector3(-0.14, 0.84, 0.66),
      ],
      0.34,
      0.13,
      atriaMat,
      24,
      16,
      0.1,
    );

    // Posterior-superior Left Atrium
    const leftAtrium = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.68, 48, 36)),
      atriaMat,
    );
    leftAtrium.position.set(0.68, 0.72, -0.58);
    leftAtrium.scale.set(1.06, 0.88, 0.88);
    leftAtrium.castShadow = !isSoftwareGl;
    atriaGroup.add(leftAtrium);

    // Left Auricle peeking forward beneath pulmonary trunk
    addTaperedVessel(
      atriaGroup,
      [
        new THREE.Vector3(0.84, 0.78, -0.2),
        new THREE.Vector3(1.02, 0.74, 0.24),
        new THREE.Vector3(0.86, 0.62, 0.64),
        new THREE.Vector3(0.68, 0.54, 0.76),
      ],
      0.28,
      0.12,
      atriaMat,
      24,
      16,
      0.08,
    );

    // 3. Great Vessels
    const vesselsGroup = new THREE.Group();
    heartGroup.add(vesselsGroup);

    // Ascending Aorta, Aortic Arch & Descending Thoracic Aorta
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(-0.08, 0.72, 0.14),
        new THREE.Vector3(0.08, 1.48, 0.22),
        new THREE.Vector3(0.22, 2.28, 0.02),
        new THREE.Vector3(0.32, 2.38, -0.34),
        new THREE.Vector3(0.38, 1.62, -0.88),
        new THREE.Vector3(0.34, 0.25, -1.04),
        new THREE.Vector3(0.32, -1.1, -1.06),
      ],
      0.48,
      0.38,
      aortaMat,
      64,
      24,
      0.16,
    );

    // 3 Superior Aortic Arch Branches
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(-0.02, 2.22, 0.08),
        new THREE.Vector3(-0.26, 2.78, 0.08),
        new THREE.Vector3(-0.38, 3.24, 0.06),
      ],
      0.18,
      0.13,
      aortaMat,
      22,
      16,
      0.14,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.16, 2.34, -0.02),
        new THREE.Vector3(0.18, 2.94, -0.04),
        new THREE.Vector3(0.2, 3.36, -0.06),
      ],
      0.13,
      0.1,
      aortaMat,
      22,
      16,
      0.12,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.34, 2.28, -0.18),
        new THREE.Vector3(0.54, 2.82, -0.24),
        new THREE.Vector3(0.74, 3.18, -0.28),
      ],
      0.14,
      0.1,
      aortaMat,
      22,
      16,
      0.12,
    );

    // Superior Vena Cava & Left Brachiocephalic Vein Tributary
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(-1.08, 0.8, -0.1),
        new THREE.Vector3(-1.06, 1.85, -0.08),
        new THREE.Vector3(-1.02, 2.88, -0.06),
      ],
      0.36,
      0.33,
      venaCavaMat,
      28,
      20,
      0.12,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(-1.02, 2.52, -0.05),
        new THREE.Vector3(-0.56, 2.74, 0.1),
        new THREE.Vector3(0.14, 2.84, 0.15),
      ],
      0.22,
      0.17,
      venaCavaMat,
      22,
      16,
      0.1,
    );

    // Inferior Vena Cava
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(-1.06, 0.14, -0.34),
        new THREE.Vector3(-1.08, -0.78, -0.44),
        new THREE.Vector3(-1.08, -1.55, -0.48),
      ],
      0.38,
      0.36,
      venaCavaMat,
      24,
      20,
      0.1,
    );

    // Pulmonary Trunk & Bifurcating Left/Right Pulmonary Arteries
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(-0.34, 0.36, 0.62),
        new THREE.Vector3(-0.08, 1.12, 0.68),
        new THREE.Vector3(0.16, 1.62, 0.24),
      ],
      0.42,
      0.36,
      pulmonaryMat,
      28,
      20,
      0.14,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.16, 1.62, 0.24),
        new THREE.Vector3(0.84, 1.68, -0.18),
        new THREE.Vector3(1.52, 1.62, -0.42),
      ],
      0.26,
      0.2,
      pulmonaryMat,
      24,
      16,
      0.1,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.16, 1.62, 0.24),
        new THREE.Vector3(-0.48, 1.62, -0.28),
        new THREE.Vector3(-1.35, 1.56, -0.45),
      ],
      0.25,
      0.19,
      pulmonaryMat,
      24,
      16,
      0.1,
    );

    // Ligamentum Arteriosum
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.16, 1.66, 0.14),
        new THREE.Vector3(0.24, 2.08, -0.06),
      ],
      0.065,
      0.065,
      epicardialFatMat,
      12,
      12,
      0.0,
    );

    // Four Pulmonary Veins entering posterior Left Atrium
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.95, 0.92, -0.55),
        new THREE.Vector3(1.58, 1.14, -0.68),
      ],
      0.17,
      0.14,
      pulmonaryVeinMat,
      16,
      14,
      0.12,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.95, 0.56, -0.65),
        new THREE.Vector3(1.56, 0.46, -0.78),
      ],
      0.17,
      0.14,
      pulmonaryVeinMat,
      16,
      14,
      0.12,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.36, 0.92, -0.68),
        new THREE.Vector3(-0.48, 1.12, -0.76),
      ],
      0.16,
      0.13,
      pulmonaryVeinMat,
      16,
      14,
      0.12,
    );
    addTaperedVessel(
      vesselsGroup,
      [
        new THREE.Vector3(0.36, 0.54, -0.74),
        new THREE.Vector3(-0.48, 0.48, -0.84),
      ],
      0.16,
      0.13,
      pulmonaryVeinMat,
      16,
      14,
      0.12,
    );

    // 4. Epicardial Coronary Vasculature (11 surface-hugging vessels)
    // Positioned at the exact ventricle origin so ventricular contraction scales both identically
    const coronaryGroup = new THREE.Group();
    coronaryGroup.position.copy(ventriclesMesh.position);
    heartGroup.add(coronaryGroup);

    // Local projection raycaster onto sculpted ventricle geometry
    const surfaceRay = new THREE.Raycaster();
    const localVentricleProbe = new THREE.Mesh(ventricleGeo);
    localVentricleProbe.updateMatrixWorld(true);

    const hugVentricleSurface = (
      rawDirections: Array<[number, number, number]>,
      clearance = 0.028,
    ): THREE.Vector3[] => {
      return rawDirections.map(([x, y, z]) => {
        const dir = new THREE.Vector3(x, y, z).normalize();
        const origin = dir.clone().multiplyScalar(5.0);
        surfaceRay.set(origin, dir.clone().negate());
        const hits = surfaceRay.intersectObject(localVentricleProbe, false);
        if (hits.length > 0) {
          return hits[0].point.clone().addScaledVector(dir, clearance);
        }
        return new THREE.Vector3(x, y, z);
      });
    };

    // Subtle epicardial adipose cushion along anterior interventricular sulcus
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface(
        [
          [0.08, 0.85, 0.92],
          [0.14, 0.45, 1.18],
          [0.22, 0.0, 1.24],
          [0.32, -0.55, 1.05],
          [0.44, -1.08, 0.68],
        ],
        0.005,
      ),
      0.1,
      0.045,
      epicardialFatMat,
      28,
      12,
      0.0,
    );

    // 1) Left Anterior Descending (LAD) Artery
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [0.16, 0.88, 0.85],
        [0.18, 0.52, 1.15],
        [0.24, 0.1, 1.22],
        [0.32, -0.38, 1.12],
        [0.44, -0.9, 0.82],
        [0.58, -1.35, 0.45],
      ]),
      0.056,
      0.022,
      coronaryArteryMat,
      36,
      12,
      0.0,
    );

    // 2) Great Cardiac Vein (parallel to LAD & LCx)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [0.64, -1.1, 0.62],
        [0.44, -0.45, 1.06],
        [0.32, 0.15, 1.2],
        [0.28, 0.6, 1.1],
        [0.58, 0.82, 0.78],
        [0.95, 0.76, 0.25],
      ]),
      0.024,
      0.052,
      coronaryVeinMat,
      36,
      12,
      0.0,
    );

    // 3) 1st Diagonal Branch (D1)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [0.22, 0.35, 1.2],
        [0.54, 0.08, 1.1],
        [0.85, -0.28, 0.85],
        [1.04, -0.62, 0.55],
      ]),
      0.036,
      0.014,
      coronaryArteryMat,
      24,
      10,
      0.0,
    );

    // 4) 2nd Diagonal Branch (D2)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [0.3, -0.25, 1.16],
        [0.62, -0.52, 0.96],
        [0.88, -0.82, 0.65],
      ]),
      0.03,
      0.012,
      coronaryArteryMat,
      20,
      10,
      0.0,
    );

    // 5) Left Circumflex Artery (LCx)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [0.18, 0.88, 0.85],
        [0.65, 0.8, 0.78],
        [1.08, 0.68, 0.3],
        [1.15, 0.56, -0.35],
        [0.85, 0.45, -0.88],
      ]),
      0.048,
      0.022,
      coronaryArteryMat,
      32,
      12,
      0.0,
    );

    // 6) Left Marginal Artery (Obtuse Marginal)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [1.08, 0.66, 0.25],
        [1.22, 0.12, 0.2],
        [1.16, -0.48, 0.18],
        [0.95, -1.0, 0.15],
      ]),
      0.035,
      0.014,
      coronaryArteryMat,
      24,
      10,
      0.0,
    );

    // 7) Right Coronary Artery (RCA)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [-0.25, 0.88, 0.82],
        [-0.78, 0.64, 0.72],
        [-1.12, 0.34, 0.28],
        [-1.08, 0.14, -0.38],
        [-0.65, 0.05, -0.92],
        [-0.12, 0.0, -1.06],
      ]),
      0.052,
      0.026,
      coronaryArteryMat,
      36,
      12,
      0.0,
    );

    // 8) Right Marginal Branch (Acute Marginal)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [-0.95, 0.46, 0.55],
        [-0.9, -0.1, 0.68],
        [-0.6, -0.64, 0.72],
        [-0.15, -1.08, 0.62],
      ]),
      0.034,
      0.014,
      coronaryArteryMat,
      24,
      10,
      0.0,
    );

    // 9) Anterior Right Ventricular Branch & Companion Vein
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [-0.55, 0.68, 0.84],
        [-0.44, 0.2, 1.08],
        [-0.26, -0.3, 1.12],
      ]),
      0.028,
      0.013,
      coronaryArteryMat,
      20,
      10,
      0.0,
    );
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [-0.18, -0.45, 1.1],
        [-0.36, 0.08, 1.1],
        [-0.5, 0.52, 0.92],
      ]),
      0.014,
      0.028,
      coronaryVeinMat,
      20,
      10,
      0.0,
    );

    // 10) Posterior Interventricular Artery (PDA)
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [-0.1, 0.02, -1.06],
        [0.02, -0.42, -0.98],
        [0.18, -0.9, -0.78],
        [0.38, -1.35, -0.42],
      ]),
      0.04,
      0.016,
      coronaryArteryMat,
      24,
      10,
      0.0,
    );

    // 11) Middle Cardiac Vein
    addTaperedVessel(
      coronaryGroup,
      hugVentricleSurface([
        [0.45, -1.25, -0.46],
        [0.18, -0.78, -0.84],
        [-0.04, -0.32, -1.02],
        [-0.18, 0.08, -1.06],
      ]),
      0.016,
      0.042,
      coronaryVeinMat,
      24,
      10,
      0.0,
    );

    // 14 Hemisphere-Fading Anatomical Pin Labels
    const pins: HeartPinRuntime[] = HEART_PINS.map((pin) => {
      const el = buildPinElement(pin.label, pin.color);
      labelsLayer.appendChild(el);
      return { ...pin, el };
    });

    const updatePinLabels = () => {
      const vw = viewport.clientWidth;
      const vh = viewport.clientHeight;
      if (vw <= 0 || vh <= 0) return;

      if (!showLabelsRef.current) {
        for (const p of pins) {
          p.el.style.display = 'none';
        }
        return;
      }

      heartGroup.updateMatrixWorld(true);
      _worldCenter.setFromMatrixPosition(heartGroup.matrixWorld);
      _camDir.subVectors(camera.position, _worldCenter).normalize();

      for (const p of pins) {
        _worldPos.copy(p.localPos).applyMatrix4(heartGroup.matrixWorld);
        _pinDir.subVectors(_worldPos, _worldCenter).normalize();
        const dot = _pinDir.dot(_camDir);

        if (dot < -0.18) {
          p.el.style.display = 'none';
          continue;
        }

        _projected.copy(_worldPos).project(camera);
        if (_projected.z > 1) {
          p.el.style.display = 'none';
          continue;
        }

        const x = (_projected.x * 0.5 + 0.5) * vw;
        const y = (-_projected.y * 0.5 + 0.5) * vh;
        const opacity = THREE.MathUtils.clamp((dot + 0.18) / 0.35, 0.15, 0.96);

        p.el.style.display = 'flex';
        p.el.style.opacity = opacity.toFixed(3);
        p.el.style.left = `${x}px`;
        p.el.style.top = `${y}px`;
      }
    };

    const reticle = createFloorReticle(2.3);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(heartGroup, 0.14, 2.3);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(heartGroup, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(heartGroup, reticle);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let clockTime = 0;
    let lastTimestamp = performance.now();

    // Smooth 550ms cubic ease-out Reset View state
    let resetAnimating = false;
    let resetStartTime = 0;
    const resetFromCam = new THREE.Vector3();
    const resetFromTarget = new THREE.Vector3();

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

        let stillAnimating = false;

        if (heartbeatRef.current) {
          clockTime += dt * 1.2; // 72 BPM
          const phase = clockTime % 1.0;

          const atrialWave = Math.exp(-Math.pow((phase - 0.12) / 0.055, 2));
          const ventricularWave = Math.exp(-Math.pow((phase - 0.28) / 0.075, 2));
          const aorticPulse = Math.exp(-Math.pow((phase - 0.36) / 0.09, 2));

          atriaGroup.scale.setScalar(1.0 - atrialWave * 0.038 + ventricularWave * 0.015);

          const vRad = 1.0 - ventricularWave * 0.045;
          const vLong = 1.0 - ventricularWave * 0.025;
          ventriclesMesh.scale.set(vRad, vLong, vRad);
          coronaryGroup.scale.set(vRad, vLong, vRad);

          heartGroup.rotation.y = -0.14 + ventricularWave * 0.028;
          vesselsGroup.scale.setScalar(1.0 + aorticPulse * 0.022);
          stillAnimating = true;
        }

        if (resetAnimating) {
          const elapsed = now - resetStartTime;
          const t = Math.min(1, elapsed / 550);
          const easeOut = 1 - Math.pow(1 - t, 3);
          camera.position.lerpVectors(resetFromCam, DEFAULT_CAM_POS, easeOut);
          controls.target.lerpVectors(resetFromTarget, DEFAULT_TARGET, easeOut);
          if (t >= 1) {
            camera.position.copy(DEFAULT_CAM_POS);
            controls.target.copy(DEFAULT_TARGET);
            resetAnimating = false;
          } else {
            stillAnimating = true;
          }
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, heartGroup, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, heartGroup, liveArActiveRef.current && !isSoftwareGl, -0.15)) {
          stillAnimating = true;
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          stillAnimating = true;
        }

        updatePinLabels();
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
      syncHeartbeat: (playing: boolean) => {
        heartbeatRef.current = playing;
        lastTimestamp = performance.now();
        requestRender();
      },
      syncLabels: (visible: boolean) => {
        showLabelsRef.current = visible;
        updatePinLabels();
        requestRender();
      },
      resetView: () => {
        smoothReset.cancel();
        if (isSoftwareGl) {
          camera.position.copy(DEFAULT_CAM_POS);
          controls.target.copy(DEFAULT_TARGET);
          controls.update();
          updatePinLabels();
          requestRender();
          return;
        }
        resetFromCam.copy(camera.position);
        resetFromTarget.copy(controls.target);
        resetStartTime = performance.now();
        resetAnimating = true;
        requestRender();
      },
      smoothResetView: () => {
        resetAnimating = false;
        smoothReset.start(camera, controls, DEFAULT_CAM_POS, DEFAULT_TARGET, isSoftwareGl);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(heartGroup, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(heartGroup, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), heartGroup, false, -0.15);
        }
        requestRender();
      },
    };

    const onControlsStart = () => {
      resetAnimating = false;
      smoothReset.cancel();
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);
    const unregisterHandGesture = registerGestureListener((delta) => {
      resetAnimating = false;
      smoothReset.cancel();
      applyThreeOrbitGesture(camera, controls, delta);
      requestRender();
    });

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
      const w = viewport.clientWidth;
      const h = viewport.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      updatePinLabels();
      requestRender();
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(viewport);

    updatePinLabels();
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      unregisterHandGesture();
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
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

      if (renderer.domElement.parentNode === canvasHost) {
        canvasHost.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.syncHeartbeat(heartbeat);
  }, [heartbeat]);

  useEffect(() => {
    controllerRef.current?.syncLabels(showLabels);
  }, [showLabels]);

  useEffect(() => {
    if (mountedResetTokenRef.current === resetViewToken) return;
    mountedResetTokenRef.current = resetViewToken;
    controllerRef.current?.resetView();
  }, [resetViewToken]);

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
      ref={viewportRef}
      data-testid="heart-viewport"
      className={`relative z-10 w-full h-full min-h-[540px] flex-1 overflow-hidden select-none ${
        backdropActive
          ? 'bg-transparent'
          : 'bg-[radial-gradient(circle_at_50%_45%,#24191c_0%,#120c0e_65%,#090607_100%)]'
      }`}
    >
      <div
        ref={canvasHostRef}
        className="absolute inset-0 w-full h-full"
      />
      <div
        id="labels-layer"
        ref={labelsLayerRef}
        className="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
      />
      {contextLost && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#090607]/95 text-rose-100 text-sm">
          3D graphics context interrupted. Restoring anatomical viewport...
        </div>
      )}
    </div>
  );
}
