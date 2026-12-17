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
  isClickGesture,
  stepExplodeProgress,
} from '../hardware/kinematics';
import {
  useHandControl,
  useHandResetListener,
} from '../hand/HandControlContext';
import { applyThreeOrbitGesture } from '../hand/handGestureMath';
import { setPartHighlight, tagPartMeshes } from './materials';

export type IcStrokeName =
  | 'INTAKE STROKE'
  | 'COMPRESSION STROKE'
  | 'POWER STROKE'
  | 'EXHAUST STROKE';

export interface IcEngineTelemetry {
  degrees: number;
  phaseIndex: 0 | 1 | 2 | 3;
  phaseName: IcStrokeName;
}

interface IcEngineViewportProps {
  running: boolean;
  speed: number;
  resetToken: number;
  exploded: boolean;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  onTelemetryChange: (telemetry: IcEngineTelemetry) => void;
}

const STROKE_NAMES: readonly IcStrokeName[] = [
  'INTAKE STROKE',
  'COMPRESSION STROKE',
  'POWER STROKE',
  'EXHAUST STROKE',
];

const CRANK_RADIUS = 0.48;
const ROD_LENGTH = 1.55;
const CRANK_CENTER_Y = -2.0;

const DEFAULT_CAM_POS = new THREE.Vector3(5, 3, 7);
const DEFAULT_TARGET = new THREE.Vector3(0, -0.4, 0);

// Pre-allocated vectors for zero per-frame GC in connecting rod quaternion alignment
const _top = new THREE.Vector3();
const _bottom = new THREE.Vector3();
const _direction = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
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

export function IcEngineViewport({
  running,
  speed,
  resetToken,
  exploded,
  selectedPartId,
  onSelectPart,
  onTelemetryChange,
}: IcEngineViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  const runningRef = useRef(running);
  runningRef.current = running;

  const speedRef = useRef(speed);
  speedRef.current = speed;

  const explodedRef = useRef(exploded);
  explodedRef.current = exploded;

  const selectedPartIdRef = useRef<string | null>(selectedPartId);
  selectedPartIdRef.current = selectedPartId;

  const onSelectPartRef = useRef(onSelectPart);
  onSelectPartRef.current = onSelectPart;

  const onTelemetryChangeRef = useRef(onTelemetryChange);
  onTelemetryChangeRef.current = onTelemetryChange;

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

  const controllerRef = useRef<{
    setRunning: (nextRunning: boolean) => void;
    resetCycle: () => void;
    syncExplodeTarget: (nextExploded: boolean) => void;
    syncSelectedPart: (partId: string | null) => void;
    smoothResetView: () => void;
    syncBackdrop: (active: boolean) => void;
    syncFloorReticle: (visible: boolean) => void;
    syncXRay: (enabled: boolean) => void;
    syncDropIn: (enabled: boolean) => void;
    syncLiveAr: (active: boolean) => void;
  } | null>(null);

  const mountedResetTokenRef = useRef(resetToken);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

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
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(initialWidth, initialHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = 0x101722;
    const engineBgColor = new THREE.Color(bgHex);
    scene.background = backdropActiveRef.current ? null : engineBgColor;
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
      50,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.minDistance = 2.5;
    controls.maxDistance = 18;
    controls.target.copy(DEFAULT_TARGET);
    controls.update();

    // Lighting matching the reference setup
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x354052, 2);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 2.5);
    dirLight.position.set(5, 8, 6);
    dirLight.castShadow = !isSoftwareGl;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 25;
    dirLight.shadow.camera.left = -5;
    dirLight.shadow.camera.right = 5;
    dirLight.shadow.camera.top = 5;
    dirLight.shadow.camera.bottom = -5;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.normalBias = 0.02;
    scene.add(dirLight);

    // Reference ground grid
    const grid = new THREE.GridHelper(12, 24, 0x52637a, 0x273449);
    grid.position.y = -2.85;
    grid.visible = !backdropActiveRef.current;
    scene.add(grid);

    const engineRoot = new THREE.Group();
    scene.add(engineRoot);

    // Track geometries and materials for strict cleanup on unmount
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    // Exact reference materials
    const steel = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8b9bab,
        metalness: 0.8,
        roughness: 0.25,
      }),
    );
    const steelInnerCutaway = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8b9bab,
        metalness: 0.8,
        roughness: 0.25,
        side: THREE.DoubleSide,
      }),
    );
    const dark = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x303d4c,
        metalness: 0.8,
        roughness: 0.3,
      }),
    );
    const gold = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd6a52d,
        metalness: 0.75,
        roughness: 0.2,
      }),
    );
    const glass = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x5b9fc4,
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const flameMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff5900,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    );
    const sprayMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffc32c,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      }),
    );

    interface PartEntry {
      partId: string;
      group: THREE.Group;
      explodeOffset: readonly [number, number, number];
      meshes: THREE.Mesh[];
    }
    const partEntries: PartEntry[] = [];
    const registerPart = (
      partId: string,
      group: THREE.Group,
      explodeOffset: readonly [number, number, number],
      meshes: THREE.Mesh[],
    ) => {
      tagPartMeshes(meshes, partId, (m) => {
        materials.push(m);
      });
      partEntries.push({ partId, group, explodeOffset, meshes });
    };

    // 1. Crankcase, Inner Steel Cylinder, Outer Translucent Glass Cylinder
    const blockGroup = new THREE.Group();
    const crankcase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.2, 0.8, 2)),
      dark,
    );
    crankcase.position.set(0, -2.25, 0);
    blockGroup.add(crankcase);

    // Cutaway facing front-right camera (5,3,7) so piston, 3 gold rings, spray & flame stay clearly visible inside glass
    const innerCylinder = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.76, 0.76, 1.9, 48, 1, true, 1.75, 4.01)),
      steelInnerCutaway,
    );
    innerCylinder.position.set(0, -0.45, 0);
    blockGroup.add(innerCylinder);

    const outerGlassCylinder = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.83, 0.83, 1.95, 48)),
      glass,
    );
    outerGlassCylinder.position.set(0, -0.45, 0);
    outerGlassCylinder.renderOrder = 3;
    blockGroup.add(outerGlassCylinder);

    // Fuel spray cone & combustion flame inside bore (not clickable parts)
    const sprayCone = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.12, 0.45, 24)),
      sprayMat,
    );
    sprayCone.position.set(0, 0.42, -0.4);
    sprayCone.visible = false;
    sprayCone.renderOrder = 2;
    sprayCone.userData.skipXRay = true;
    blockGroup.add(sprayCone);

    const flameSphere = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.28, 24, 24)),
      flameMat,
    );
    flameSphere.position.set(0, 0.32, 0);
    flameSphere.scale.set(1, 0.8, 0.8);
    flameSphere.visible = false;
    flameSphere.renderOrder = 2;
    flameSphere.userData.skipXRay = true;
    blockGroup.add(flameSphere);

    engineRoot.add(blockGroup);
    registerPart('ic_block', blockGroup, [0, 0, 0], [
      crankcase,
      innerCylinder,
      outerGlassCylinder,
    ]);
    // Keep outer glass non-shadow-casting so interior receives crisp light
    outerGlassCylinder.castShadow = false;

    // 2. Cylinder Head & Top Fuel Injector
    const headInjectorGroup = new THREE.Group();
    const cylinderHead = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2, 0.35, 1.8)),
      dark,
    );
    cylinderHead.position.set(0, 0.72, 0);
    headInjectorGroup.add(cylinderHead);

    const injectorBody = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 48)),
      gold,
    );
    injectorBody.position.set(0, 1.1, -0.4);
    headInjectorGroup.add(injectorBody);

    const injectorNozzle = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 48)),
      steel,
    );
    injectorNozzle.position.set(0, 0.78, -0.4);
    headInjectorGroup.add(injectorNozzle);

    engineRoot.add(headInjectorGroup);
    registerPart('ic_head_injector', headInjectorGroup, [0, 0.95, 0], [
      cylinderHead,
      injectorBody,
      injectorNozzle,
    ]);

    // 3. Intake & Exhaust Valves (stems, gold heads, springs) + Half-Speed Overhead Camshaft
    const valvesGroup = new THREE.Group();
    const valveMeshes: THREE.Mesh[] = [];

    const stemGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.8, 20));
    const valveHeadGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 24));
    const springGeo = trackGeo(new THREE.TorusGeometry(0.1, 0.025, 8, 24));
    springGeo.rotateX(Math.PI / 2);

    const createValve = (x: number) => {
      const moving = new THREE.Group();
      const stem = new THREE.Mesh(stemGeo, steel);
      stem.position.set(x, 1.15, 0.1);
      const head = new THREE.Mesh(valveHeadGeo, gold);
      head.position.set(x, 0.55, 0.1);
      moving.add(stem, head);

      const spring = new THREE.Mesh(springGeo, steel);
      spring.position.set(x, 1.25, 0.1);

      valvesGroup.add(moving, spring);
      valveMeshes.push(stem, head, spring);
      return moving;
    };

    const intakeValve = createValve(-0.38);
    const exhaustValve = createValve(0.38);

    const camGroup = new THREE.Group();
    camGroup.position.set(0, 1.55, 0.45);
    const camBodyGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 1.5, 32));
    camBodyGeo.rotateX(Math.PI / 2);
    const camBody = new THREE.Mesh(camBodyGeo, steel);
    camGroup.add(camBody);
    valveMeshes.push(camBody);

    const lobeGeo = trackGeo(new THREE.SphereGeometry(0.2, 24, 16));
    for (const lx of [-0.4, 0, 0.4]) {
      const lobe = new THREE.Mesh(lobeGeo, gold);
      lobe.position.set(lx, 0, 0);
      lobe.scale.set(1, 1.3, 0.7);
      camGroup.add(lobe);
      valveMeshes.push(lobe);
    }
    valvesGroup.add(camGroup);

    engineRoot.add(valvesGroup);
    registerPart('ic_valves', valvesGroup, [0, 1.45, 0], valveMeshes);

    // 4. Piston with 3 Gold Piston Rings
    const pistonGroup = new THREE.Group();
    const pistonAssembly = new THREE.Group();
    const pistonMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.66, 0.66, 0.3, 48)),
      steel,
    );
    pistonAssembly.add(pistonMesh);

    const ringGeo = trackGeo(new THREE.TorusGeometry(0.67, 0.025, 8, 48));
    ringGeo.rotateX(Math.PI / 2);
    const pistonRings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(ringGeo, gold);
      ring.position.y = -0.07 - i * 0.07;
      pistonAssembly.add(ring);
      pistonRings.push(ring);
    }
    pistonGroup.add(pistonAssembly);
    engineRoot.add(pistonGroup);
    registerPart('ic_piston', pistonGroup, [0, 0.2, 1.5], [
      pistonMesh,
      ...pistonRings,
    ]);

    // 5. Gold Connecting Rod aligned dynamically via quaternion
    const conrodGroup = new THREE.Group();
    const conRod = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 1, 24)),
      gold,
    );
    conrodGroup.add(conRod);
    engineRoot.add(conrodGroup);
    registerPart('ic_conrod', conrodGroup, [0, -0.1, 2.0], [conRod]);

    // 6. Crankshaft Axle & Crank Pin
    const crankshaftGroup = new THREE.Group();
    const crankAxleGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.15, 2.8, 48));
    crankAxleGeo.rotateX(Math.PI / 2);
    const crankAxle = new THREE.Mesh(crankAxleGeo, steel);
    crankAxle.position.set(0, CRANK_CENTER_Y, 0);
    crankshaftGroup.add(crankAxle);

    const crankPinGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.65, 48));
    crankPinGeo.rotateX(Math.PI / 2);
    const crankPin = new THREE.Mesh(crankPinGeo, gold);
    crankshaftGroup.add(crankPin);

    engineRoot.add(crankshaftGroup);
    registerPart('ic_crankshaft', crankshaftGroup, [0, -0.45, -1.3], [
      crankAxle,
      crankPin,
    ]);

    // 7. Z-Axis Toothed Flywheel (36 teeth + gold hub) rotating clockwise
    const flywheelPartGroup = new THREE.Group();
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, CRANK_CENTER_Y, 1.55);

    const wheelGeo = trackGeo(new THREE.CylinderGeometry(1.05, 1.05, 0.25, 64));
    wheelGeo.rotateX(Math.PI / 2);
    const mainWheel = new THREE.Mesh(wheelGeo, dark);
    wheelGroup.add(mainWheel);

    const hubGeo = trackGeo(new THREE.CylinderGeometry(0.3, 0.3, 0.4, 48));
    hubGeo.rotateX(Math.PI / 2);
    const hubMesh = new THREE.Mesh(hubGeo, gold);
    wheelGroup.add(hubMesh);

    const toothGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.12, 0.3));
    const flywheelMeshes: THREE.Mesh[] = [mainWheel, hubMesh];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const tooth = new THREE.Mesh(toothGeo, steel);
      tooth.position.set(Math.cos(a) * 1.08, Math.sin(a) * 1.08, 0);
      tooth.rotation.z = a;
      wheelGroup.add(tooth);
      flywheelMeshes.push(tooth);
    }

    flywheelPartGroup.add(wheelGroup);
    engineRoot.add(flywheelPartGroup);
    registerPart('ic_flywheel', flywheelPartGroup, [0, 0, 1.45], flywheelMeshes);

    const clickableMeshes: THREE.Mesh[] = partEntries
      .flatMap((p) => p.meshes)
      .filter((m) => m !== outerGlassCylinder);

    // Simulation state
    let rotation = 0;
    let explodeProgress = explodedRef.current ? 1 : 0;
    let targetExplode = explodeProgress;
    let lastReportedDeg = -1;
    let lastReportedPhase = -1;

    const applyExplode = (progress: number) => {
      for (const entry of partEntries) {
        entry.group.position.set(
          entry.explodeOffset[0] * progress,
          entry.explodeOffset[1] * progress,
          entry.explodeOffset[2] * progress,
        );
      }
    };

    const updateEngine = (rot: number) => {
      const cycle = ((rot % (4 * Math.PI)) + 4 * Math.PI) % (4 * Math.PI);
      const degrees = (cycle * 180) / Math.PI;
      const currentPhase = (Math.floor(cycle / Math.PI) % 4) as 0 | 1 | 2 | 3;

      const theta = Math.PI / 2 - rot;
      const crankX = CRANK_RADIUS * Math.cos(theta);
      const crankY = CRANK_CENTER_Y + CRANK_RADIUS * Math.sin(theta);
      const pistonY =
        CRANK_CENTER_Y +
        CRANK_RADIUS * Math.sin(theta) +
        Math.sqrt(Math.max(0.0001, ROD_LENGTH * ROD_LENGTH - crankX * crankX));

      // Piston + 3 gold rings
      pistonAssembly.position.set(0, pistonY, 0);

      // Crank pin
      crankPin.position.set(crankX, crankY, 0);

      // Connecting rod quaternion alignment between crank pin & wrist pin
      _top.set(0, pistonY, 0);
      _bottom.set(crankX, crankY, 0);
      _direction.subVectors(_top, _bottom);
      const len = Math.max(0.0001, _direction.length());
      conRod.position.addVectors(_top, _bottom).multiplyScalar(0.5);
      conRod.scale.set(1, len, 1);
      conRod.quaternion.setFromUnitVectors(_up, _direction.divideScalar(len));

      // Clockwise flywheel & half-speed overhead camshaft
      wheelGroup.rotation.z = -rot;
      camGroup.rotation.z = -rot / 2;

      // Intake & exhaust valve actuation
      intakeValve.position.y = currentPhase === 0 ? -0.15 : 0;
      exhaustValve.position.y = currentPhase === 3 ? -0.15 : 0;

      // Fuel spray cone right before TDC of compression
      sprayCone.visible = cycle >= 2 * Math.PI - 0.16 && cycle < 2 * Math.PI;

      // Pulsing orange combustion flame during early power stroke
      const isCombustion = cycle >= 2 * Math.PI && cycle < 2.75 * Math.PI;
      flameSphere.visible = isCombustion;
      if (isCombustion) {
        const pulse = 0.7 + 0.35 * Math.sin(cycle * 8);
        flameSphere.scale.setScalar(pulse);
      }

      const roundedDeg = Math.round(degrees) % 720;
      if (roundedDeg !== lastReportedDeg || currentPhase !== lastReportedPhase) {
        lastReportedDeg = roundedDeg;
        lastReportedPhase = currentPhase;
        onTelemetryChangeRef.current({
          degrees: roundedDeg,
          phaseIndex: currentPhase,
          phaseName: STROKE_NAMES[currentPhase],
        });
      }
    };

    const syncHighlight = (partId: string | null) => {
      for (const entry of partEntries) {
        setPartHighlight(entry.meshes, entry.partId === partId);
      }
    };

    applyExplode(explodeProgress);
    updateEngine(rotation);
    syncHighlight(selectedPartIdRef.current);

    const reticle = createFloorReticle(2.5);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(engineRoot, 0.04, 2.5);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(engineRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(engineRoot, reticle);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let previous = performance.now();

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

        const dt = Math.min((now - previous) / 1000, 0.05);
        previous = now;

        let stillAnimating = false;

        if (runningRef.current) {
          rotation += dt * 2.5 * speedRef.current;
          updateEngine(rotation);
          stillAnimating = true;
        }

        if (explodeProgress !== targetExplode) {
          explodeProgress = stepExplodeProgress(explodeProgress, targetExplode, dt, 9.5);
          applyExplode(explodeProgress);
          if (explodeProgress !== targetExplode) {
            stillAnimating = true;
          }
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, engineRoot, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, engineRoot, liveArActiveRef.current && !isSoftwareGl, 0)) {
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
      setRunning: (nextRunning: boolean) => {
        runningRef.current = nextRunning;
        previous = performance.now();
        requestRender();
      },
      resetCycle: () => {
        rotation = 0;
        lastReportedDeg = -1;
        lastReportedPhase = -1;
        updateEngine(rotation);
        previous = performance.now();
        requestRender();
      },
      syncExplodeTarget: (nextExploded: boolean) => {
        targetExplode = nextExploded ? 1 : 0;
        previous = performance.now();
        requestRender();
      },
      syncSelectedPart: (partId: string | null) => {
        syncHighlight(partId);
        requestRender();
      },
      smoothResetView: () => {
        smoothReset.start(camera, controls, DEFAULT_CAM_POS, DEFAULT_TARGET, isSoftwareGl);
        requestRender();
      },
      syncBackdrop: (active: boolean) => {
        scene.background = active ? null : engineBgColor;
        grid.visible = !active;
        renderer.setClearColor(active ? 0x000000 : bgHex, active ? 0 : 1);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(engineRoot, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(engineRoot, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), engineRoot, false, 0);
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

    // Raycasting for part click inspection (ignoring orbit drags)
    const raycaster = new THREE.Raycaster();
    let pointerDownX = 0;
    let pointerDownY = 0;
    let pointerDownBtn = -1;
    let lastHoverCheck = 0;

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      pointerDownBtn = e.button;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (pointerDownBtn !== 0 && e.pointerType === 'mouse') return;
      if (!isClickGesture(pointerDownX, pointerDownY, e.clientX, e.clientY)) {
        return;
      }

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);

      if (hits.length > 0) {
        const hitPartId = hits[0].object.userData.partId as string | undefined;
        if (hitPartId) {
          syncHighlight(hitPartId);
          onSelectPartRef.current(hitPartId);
          requestRender();
          return;
        }
      }

      if (selectedPartIdRef.current !== null) {
        syncHighlight(null);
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
      const hits = raycaster.intersectObjects(clickableMeshes, false);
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

    // Kick off initial render / simulation loop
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
      grid.dispose();

      const uniqueGeometries = new Set<THREE.BufferGeometry>(geometries);
      for (const g of uniqueGeometries) {
        g.dispose();
      }
      const uniqueMaterials = new Set<THREE.Material>(materials);
      for (const m of uniqueMaterials) {
        m.dispose();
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
    controllerRef.current?.setRunning(running);
  }, [running]);

  useEffect(() => {
    if (mountedResetTokenRef.current === resetToken) return;
    mountedResetTokenRef.current = resetToken;
    controllerRef.current?.resetCycle();
  }, [resetToken]);

  useEffect(() => {
    controllerRef.current?.syncExplodeTarget(exploded);
  }, [exploded]);

  useEffect(() => {
    controllerRef.current?.syncSelectedPart(selectedPartId);
  }, [selectedPartId]);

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
        backdropActive ? 'bg-transparent' : 'bg-[#101722]'
      }`}
    >
      <div
        ref={mountRef}
        data-testid="ic-engine-viewport"
        className="w-full h-full select-none"
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#101722]/95 text-slate-200 text-sm">
          3D graphics context interrupted. Restoring studio viewport...
        </div>
      )}
    </div>
  );
}
