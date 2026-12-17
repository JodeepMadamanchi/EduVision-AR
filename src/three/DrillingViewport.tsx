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

export type DrillingAssemblyId =
  | 'base'
  | 'column'
  | 'table'
  | 'workpiece'
  | 'head'
  | 'motor'
  | 'handle'
  | 'spindle'
  | 'drillbit';

export interface DrillingPartInfo {
  id: DrillingAssemblyId;
  category: string;
  title: string;
  formula: string;
}

export const DRILLING_PART_INFO: Record<DrillingAssemblyId, DrillingPartInfo> = {
  base: {
    id: 'base',
    category: 'Structural Foundation',
    title: 'Cast-Iron Base Plate',
    formula: 'Material: Grey Cast Iron (FG 260) | Flatness: ±0.02 mm',
  },
  column: {
    id: 'column',
    category: 'Vertical Support',
    title: 'Cylindrical Pillar Column',
    formula: 'Deflection Limit: δ = F·L³ / (3·E·I)',
  },
  table: {
    id: 'table',
    category: 'Workholding Support',
    title: 'Adjustable Worktable & Clamp',
    formula: 'Clamping: Split-collar friction lock',
  },
  workpiece: {
    id: 'workpiece',
    category: 'Target Specimen',
    title: 'Workpiece & Brass Vise Block',
    formula: 'Clamping Force ≥ 2.5 × Cutting Torque',
  },
  head: {
    id: 'head',
    category: 'Power Transmission',
    title: 'Drill Head & Belt Drive Housing',
    formula: 'Spindle Speed: N = (1000 · V) / (π · D) RPM',
  },
  motor: {
    id: 'motor',
    category: 'Prime Mover',
    title: 'Rear Electric Induction Motor',
    formula: 'Power: 1.5 kW (2 HP) • 1440 RPM Synchronous',
  },
  handle: {
    id: 'handle',
    category: 'Manual Feed Mechanism',
    title: '3-Spoke Capstan Feed Handle',
    formula: 'Linear Feed: Δz = r_pinion · θ_handle',
  },
  spindle: {
    id: 'spindle',
    category: 'Rotating Assembly',
    title: 'Quill & 3-Jaw Keyed Chuck',
    formula: 'Chuck Capacity: 1.5 – 16 mm shank',
  },
  drillbit: {
    id: 'drillbit',
    category: 'Cutting Tool',
    title: 'Helical Twist Drill Bit',
    formula: 'Point Angle: 118° | Helix Angle: 30°',
  },
};

interface DrillingViewportProps {
  exploded: boolean;
  running: boolean;
  resetViewToken: number;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
}

interface AssemblyRecord {
  id: DrillingAssemblyId;
  group: THREE.Group;
  assembledPos: THREE.Vector3;
  explodedPos: THREE.Vector3;
  materials: THREE.MeshStandardMaterial[];
}

interface ChipParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
  active: boolean;
}

const DEFAULT_CAM_POS = new THREE.Vector3(-1.35, 3.35, 6.2);
const DEFAULT_TARGET = new THREE.Vector3(0.05, 2.35, 0);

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

function createBrushedSteelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#adb6c4';
    ctx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y++) {
      const shade = 148 + Math.floor(Math.sin(y * 0.45) * 18 + ((y * 37) % 24));
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
      ctx.fillRect(0, y, 256, 1);
    }

    for (let i = 0; i < 420; i++) {
      const y = (i * 53) % 256;
      const x = (i * 97) % 256;
      const len = 24 + ((i * 29) % 72);
      const bright = i % 2 === 0;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.14)' : 'rgba(30,41,59,0.12)';
      ctx.fillRect(x, y, len, 1);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 3);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function DrillingViewport({
  exploded,
  running,
  resetViewToken,
  selectedPartId,
  onSelectPart,
}: DrillingViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  const explodedRef = useRef(exploded);
  explodedRef.current = exploded;

  const runningRef = useRef(running);
  runningRef.current = running;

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
    syncRunning: (nextRunning: boolean) => void;
    syncSelection: (nextPartId: string | null) => void;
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
    if (!container) return;

    container.innerHTML = '';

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
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const drillBgColor = new THREE.Color(0x06090f);
    scene.background = backdropActiveRef.current ? null : drillBgColor;
    renderer.setClearColor(
      backdropActiveRef.current ? 0x000000 : 0x06090f,
      backdropActiveRef.current ? 0 : 1,
    );

    const camera = new THREE.PerspectiveCamera(
      42,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.copy(DEFAULT_TARGET);
    controls.minDistance = 2.5;
    controls.maxDistance = 14;
    controls.update();

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(-4, 8, 6);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.9);
    fillLight.position.set(5, 4, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfef08a, 0.65);
    rimLight.position.set(2, 6, -6);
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

    const brushedTex = createBrushedSteelTexture();
    textures.push(brushedTex);

    const matSilver = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd5dce4,
        metalness: 0.72,
        roughness: 0.28,
      }),
    );
    const matBrushedSteel = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9aa4b2,
        map: brushedTex,
        metalness: 0.78,
        roughness: 0.3,
      }),
    );
    const matSlate = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x768190,
        metalness: 0.55,
        roughness: 0.38,
      }),
    );
    const matDarkSteel = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4f5866,
        metalness: 0.65,
        roughness: 0.36,
      }),
    );
    const matNavyHead = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x223b66,
        metalness: 0.42,
        roughness: 0.34,
      }),
    );
    const matHeadCap = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x586d8c,
        metalness: 0.5,
        roughness: 0.34,
      }),
    );
    const matGold = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        metalness: 0.85,
        roughness: 0.22,
      }),
    );

    const machineRoot = new THREE.Group();
    scene.add(machineRoot);

    const assemblies: AssemblyRecord[] = [];
    const interactiveMeshes: THREE.Mesh[] = [];

    const createAssembly = (cfg: {
      id: DrillingAssemblyId;
      assembledPos: [number, number, number];
      explodedOffset: [number, number, number];
      build: (group: THREE.Group) => void;
    }): AssemblyRecord => {
      const group = new THREE.Group();
      const assembledPos = new THREE.Vector3(...cfg.assembledPos);
      const explodedPos = assembledPos
        .clone()
        .add(new THREE.Vector3(...cfg.explodedOffset));
      group.position.copy(assembledPos);
      cfg.build(group);
      machineRoot.add(group);

      const assemblyMaterials: THREE.MeshStandardMaterial[] = [];
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.material instanceof THREE.MeshStandardMaterial) {
            const cloned = mesh.material.clone();
            mesh.material = cloned;
            materials.push(cloned);
            assemblyMaterials.push(cloned);
          }
          mesh.userData.assemblyId = cfg.id;
          interactiveMeshes.push(mesh);
        }
      });

      const record: AssemblyRecord = {
        id: cfg.id,
        group,
        assembledPos,
        explodedPos,
        materials: assemblyMaterials,
      };
      assemblies.push(record);
      return record;
    };

    // 1. Base
    createAssembly({
      id: 'base',
      assembledPos: [0, 0.15, 0],
      explodedOffset: [0, -0.45, 0],
      build: (g) => {
        const plate = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(2.35, 0.26, 2.35)),
          matSilver,
        );
        g.add(plate);

        const flange = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.32, 0.42, 0.18, 24)),
          matSlate,
        );
        flange.position.set(0.55, 0.22, 0);
        g.add(flange);
      },
    });

    // 2. Column
    createAssembly({
      id: 'column',
      assembledPos: [0.55, 2.15, 0],
      explodedOffset: [0.45, 0, 0],
      build: (g) => {
        const pillar = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 3.65, 32)),
          matBrushedSteel,
        );
        g.add(pillar);
      },
    });

    // 3. Worktable
    createAssembly({
      id: 'table',
      assembledPos: [-0.32, 1.85, 0],
      explodedOffset: [-0.55, -0.15, 0.35],
      build: (g) => {
        const worktable = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.48, 0.16, 1.52)),
          matSilver,
        );
        g.add(worktable);

        const bracketArm = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.32, 0.16, 0.24)),
          matDarkSteel,
        );
        bracketArm.position.set(0.74, 0.04, 0);
        g.add(bracketArm);

        const columnCollar = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.27, 0.27, 0.32, 28)),
          matSlate,
        );
        columnCollar.position.set(0.87, 0.04, 0);
        g.add(columnCollar);
      },
    });

    // 4. Workpiece & Vise Block
    createAssembly({
      id: 'workpiece',
      assembledPos: [-0.38, 2.14, 0],
      explodedOffset: [-0.55, 0.25, 0.65],
      build: (g) => {
        const viseBlock = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.76, 0.42, 0.78)),
          matSlate,
        );
        g.add(viseBlock);

        const nameplate = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.44, 0.11, 0.08)),
          matGold,
        );
        nameplate.position.set(0, -0.02, 0.41);
        g.add(nameplate);
      },
    });

    // 5. Drill Head
    createAssembly({
      id: 'head',
      assembledPos: [0.12, 4.18, 0],
      explodedOffset: [0, 0.75, 0],
      build: (g) => {
        const mainHead = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(2.15, 0.78, 1.05)),
          matNavyHead,
        );
        g.add(mainHead);

        const topCap = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(2.22, 0.14, 1.12)),
          matHeadCap,
        );
        topCap.position.set(0, 0.46, 0);
        g.add(topCap);

        const rearOverhang = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.65, 0.18, 1.05)),
          matNavyHead,
        );
        rearOverhang.position.set(0.85, 0.3, 0);
        g.add(rearOverhang);
      },
    });

    // 6. Motor
    createAssembly({
      id: 'motor',
      assembledPos: [1.18, 4.12, 0],
      explodedOffset: [0.85, 0.75, 0],
      build: (g) => {
        const body = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.27, 0.27, 0.72, 28)),
          matBrushedSteel,
        );
        g.add(body);

        const topCap = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 28)),
          matSilver,
        );
        topCap.position.set(0, 0.38, 0);
        g.add(topCap);
      },
    });

    // 7. 3-Spoke Feed Handle
    const handleRecord = createAssembly({
      id: 'handle',
      assembledPos: [-0.42, 4.02, 0.56],
      explodedOffset: [-0.45, 0.65, 0.75],
      build: (g) => {
        const hub = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 24)),
          matDarkSteel,
        );
        hub.rotation.x = Math.PI / 2;
        g.add(hub);

        const centerCap = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 20)),
          matGold,
        );
        centerCap.rotation.x = Math.PI / 2;
        g.add(centerCap);

        const spokeLen = 0.54;
        const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, spokeLen, 14));
        const knobGeo = trackGeo(new THREE.SphereGeometry(0.055, 18, 18));

        for (const deg of [90, 210, 330]) {
          const rad = (deg * Math.PI) / 180;
          const spoke = new THREE.Mesh(spokeGeo, matSilver);
          spoke.position.set(
            Math.cos(rad) * (spokeLen * 0.5),
            Math.sin(rad) * (spokeLen * 0.5),
            0,
          );
          spoke.rotation.z = rad - Math.PI / 2;
          g.add(spoke);

          const knob = new THREE.Mesh(knobGeo, matGold);
          knob.position.set(Math.cos(rad) * spokeLen, Math.sin(rad) * spokeLen, 0);
          g.add(knob);
        }
      },
    });

    // 8. Spindle & Chuck
    const spindleRecord = createAssembly({
      id: 'spindle',
      assembledPos: [-0.38, 3.38, 0],
      explodedOffset: [-0.55, 0.25, 0],
      build: (g) => {
        const quillSleeve = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.15, 0.15, 0.52, 24)),
          matDarkSteel,
        );
        quillSleeve.position.set(0, 0.2, 0);
        g.add(quillSleeve);

        const chuckShoulder = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.185, 0.185, 0.14, 28)),
          matSilver,
        );
        chuckShoulder.position.set(0, -0.1, 0);
        g.add(chuckShoulder);

        const goldCollar = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.195, 0.195, 0.11, 28)),
          matGold,
        );
        goldCollar.position.set(0, -0.22, 0);
        g.add(goldCollar);

        const chuckNose = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.16, 0.095, 0.18, 24)),
          matDarkSteel,
        );
        chuckNose.position.set(0, -0.35, 0);
        g.add(chuckNose);
      },
    });

    // 9. Helical Twist Drill Bit
    const drillBitRecord = createAssembly({
      id: 'drillbit',
      assembledPos: [-0.38, 2.66, 0],
      explodedOffset: [-0.55, -0.05, 0],
      build: (g) => {
        const shaft = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.052, 0.045, 0.62, 18)),
          matBrushedSteel,
        );
        g.add(shaft);

        const helixPoints: THREE.Vector3[] = [];
        const turns = 4.2;
        const segments = 68;
        for (let i = 0; i <= segments; i++) {
          const u = i / segments;
          const theta = u * turns * Math.PI * 2;
          const y = -0.27 + u * 0.54;
          helixPoints.push(
            new THREE.Vector3(Math.cos(theta) * 0.072, y, Math.sin(theta) * 0.072),
          );
        }
        const helixCurve = new THREE.CatmullRomCurve3(helixPoints);
        const helixGeo = trackGeo(new THREE.TubeGeometry(helixCurve, 72, 0.024, 10, false));
        const helixMesh = new THREE.Mesh(helixGeo, matGold);
        g.add(helixMesh);

        const pointTip = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.045, 0.004, 0.075, 18)),
          matBrushedSteel,
        );
        pointTip.position.set(0, -0.34, 0);
        g.add(pointTip);
      },
    });

    // 24 Flying Gold Metal Chip Particles
    const chipGeo = trackGeo(new THREE.BoxGeometry(0.025, 0.012, 0.035));
    const chipMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        metalness: 0.85,
        roughness: 0.22,
      }),
    );
    const chipPool: ChipParticle[] = [];
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(chipGeo, chipMat);
      mesh.visible = false;
      scene.add(mesh);
      chipPool.push({
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        life: 0,
        maxLife: 0.8,
        active: false,
      });
    }

    const spawnChip = (chip: ChipParticle) => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.75 + Math.random() * 1.15;
      chip.mesh.position.set(
        -0.38 + (Math.random() - 0.5) * 0.06,
        2.36,
        (Math.random() - 0.5) * 0.06,
      );
      chip.vx = Math.cos(angle) * speed;
      chip.vy = 1.15 + Math.random() * 1.45;
      chip.vz = Math.sin(angle) * speed;
      chip.rx = (Math.random() - 0.5) * 14;
      chip.ry = (Math.random() - 0.5) * 14;
      chip.life = 0;
      chip.maxLife = 0.55 + Math.random() * 0.45;
      chip.active = true;
      chip.mesh.visible = true;
    };

    const clearChips = () => {
      for (const chip of chipPool) {
        chip.active = false;
        chip.mesh.visible = false;
      }
    };

    const applySelectionHighlight = (partId: string | null) => {
      for (const a of assemblies) {
        const selected = a.id === partId;
        for (const mat of a.materials) {
          mat.emissive.setHex(selected ? 0x0ea5e9 : 0x000000);
          mat.emissiveIntensity = selected ? 0.45 : 0;
        }
      }
    };

    if (explodedRef.current) {
      for (const a of assemblies) {
        a.group.position.copy(a.explodedPos);
      }
    }
    applySelectionHighlight(selectedPartIdRef.current);

    const reticle = createFloorReticle(2.2);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(machineRoot, 0.035, 2.2);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(machineRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(machineRoot, reticle);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let drillClock = 0;
    let chipEmitCursor = 0;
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
        const frameScale = isSoftwareGl ? 1 : dt * 60;
        const lerpAlpha = isSoftwareGl ? 0.25 : 1 - Math.pow(0.9, frameScale);

        let stillAnimating = false;
        let stroke = 0;
        const isDrillingActive = runningRef.current && !explodedRef.current;

        if (isDrillingActive) {
          drillClock += dt;
          stroke = (Math.sin(drillClock * 2.2 - Math.PI / 2) + 1) * 0.11;
          stillAnimating = true;
        }

        for (const a of assemblies) {
          const target = explodedRef.current ? a.explodedPos : a.assembledPos;
          if (isDrillingActive && (a === spindleRecord || a === drillBitRecord)) {
            a.group.position.lerp(
              target.clone().setY(target.y - stroke),
              Math.max(lerpAlpha, 0.35),
            );
            stillAnimating = true;
          } else if (a.group.position.distanceToSquared(target) > 0.000001) {
            a.group.position.lerp(target, lerpAlpha);
            if (a.group.position.distanceToSquared(target) <= 0.000001) {
              a.group.position.copy(target);
            } else {
              stillAnimating = true;
            }
          }
        }

        if (isDrillingActive) {
          spindleRecord.group.rotation.y += 0.32 * frameScale;
          drillBitRecord.group.rotation.y += 0.32 * frameScale;
          handleRecord.group.rotation.z = stroke * 4.5;

          if (stroke > 0.08) {
            for (let emit = 0; emit < 2; emit++) {
              const candidate = chipPool[chipEmitCursor % chipPool.length];
              chipEmitCursor++;
              if (!candidate.active) {
                spawnChip(candidate);
              }
            }
          }
          stillAnimating = true;
        } else if (Math.abs(handleRecord.group.rotation.z) > 0.001) {
          handleRecord.group.rotation.z *= 1 - lerpAlpha;
          if (Math.abs(handleRecord.group.rotation.z) <= 0.001) {
            handleRecord.group.rotation.z = 0;
          } else {
            stillAnimating = true;
          }
        }

        let anyChipsActive = false;
        for (const chip of chipPool) {
          if (!chip.active) continue;
          chip.life += dt;
          if (chip.life >= chip.maxLife || chip.mesh.position.y < 1.93) {
            chip.active = false;
            chip.mesh.visible = false;
            continue;
          }
          chip.vy -= 5.8 * dt;
          chip.mesh.position.x += chip.vx * dt;
          chip.mesh.position.y += chip.vy * dt;
          chip.mesh.position.z += chip.vz * dt;
          chip.mesh.rotation.x += chip.rx * dt;
          chip.mesh.rotation.y += chip.ry * dt;
          anyChipsActive = true;
        }
        if (anyChipsActive) {
          stillAnimating = true;
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, machineRoot, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, machineRoot, liveArActiveRef.current && !isSoftwareGl, 0)) {
          stillAnimating = true;
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          stillAnimating = true;
        }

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
        if (nextExploded) {
          clearChips();
        }
        lastTimestamp = performance.now();
        requestRender();
      },
      syncRunning: (nextRunning: boolean) => {
        runningRef.current = nextRunning;
        if (!nextRunning) {
          clearChips();
        } else {
          drillClock = 0;
        }
        lastTimestamp = performance.now();
        requestRender();
      },
      syncSelection: (nextPartId: string | null) => {
        applySelectionHighlight(nextPartId);
        requestRender();
      },
      resetView: () => {
        smoothReset.cancel();
        drillClock = 0;
        handleRecord.group.rotation.z = 0;
        clearChips();
        applySelectionHighlight(null);
        camera.position.copy(DEFAULT_CAM_POS);
        controls.target.copy(DEFAULT_TARGET);
        controls.update();
        requestRender();
      },
      smoothResetView: () => {
        smoothReset.start(camera, controls, DEFAULT_CAM_POS, DEFAULT_TARGET, isSoftwareGl);
        requestRender();
      },
      syncBackdrop: (active: boolean) => {
        scene.background = active ? null : drillBgColor;
        renderer.setClearColor(active ? 0x000000 : 0x06090f, active ? 0 : 1);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(machineRoot, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(machineRoot, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), machineRoot, false, 0);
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
        const hitId = hits[0].object.userData.assemblyId as DrillingAssemblyId | undefined;
        if (hitId) {
          applySelectionHighlight(hitId);
          onSelectPartRef.current(hitId);
          requestRender();
          return;
        }
      }

      if (selectedPartIdRef.current !== null) {
        applySelectionHighlight(null);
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

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      unregisterHandGesture();
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      controls.dispose();
      reticle.dispose();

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
    controllerRef.current?.syncRunning(running);
  }, [running]);

  useEffect(() => {
    controllerRef.current?.syncSelection(selectedPartId);
  }, [selectedPartId]);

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
      className={`relative z-10 w-full h-full min-h-[540px] flex-1 overflow-hidden ${
        backdropActive ? 'bg-transparent' : 'bg-[#06090f]'
      }`}
    >
      <div
        ref={containerRef}
        data-testid="drilling-viewport"
        className={`relative w-full h-full min-h-[540px] flex-1 overflow-hidden select-none ${
          backdropActive ? 'bg-transparent' : 'bg-[#06090f]'
        }`}
      />
      {contextLost && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#06090f]/95 text-slate-200 text-sm">
          3D graphics context interrupted. Restoring studio viewport...
        </div>
      )}
    </div>
  );
}
