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

interface LatheViewportProps {
  exploded: boolean;
  spinning: boolean;
  showAllLabels: boolean;
  resetViewToken: number;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
}

interface LathePartRecord {
  id: string;
  name: string;
  info: string;
  group: THREE.Group;
  basePos: THREE.Vector3;
  explodePos: THREE.Vector3;
  labelOffset: THREE.Vector3;
  labelEl: HTMLDivElement;
}

const DEFAULT_CAM_POS = new THREE.Vector3(-0.35, 2.35, 7.6);
const DEFAULT_TARGET = new THREE.Vector3(-0.2, -0.1, 0);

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

export function LatheViewport({
  exploded,
  spinning,
  showAllLabels,
  resetViewToken,
  selectedPartId,
  onSelectPart,
}: LatheViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  const explodedRef = useRef(exploded);
  explodedRef.current = exploded;

  const spinningRef = useRef(spinning);
  spinningRef.current = spinning;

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
    syncSpinning: (nextSpinning: boolean) => void;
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

    const scene = new THREE.Scene();
    const bgHex = 0x0b0d10;
    const latheBgColor = new THREE.Color(bgHex);
    scene.background = backdropActiveRef.current ? null : latheBgColor;
    renderer.setClearColor(
      backdropActiveRef.current ? 0x000000 : bgHex,
      backdropActiveRef.current ? 0 : 1,
    );

    const camera = new THREE.PerspectiveCamera(
      38,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.copy(DEFAULT_TARGET);
    controls.minDistance = 3.0;
    controls.maxDistance = 16.0;
    controls.update();

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.95));

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
    keyLight.position.set(5, 8, 7);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.95);
    fillLight.position.set(-6, 4, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xeab308, 0.45);
    rimLight.position.set(2, 3, -6);
    scene.add(rimLight);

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

    const slateBlueMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x567189,
        metalness: 0.45,
        roughness: 0.38,
      }),
    );
    const darkSlateMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x455c70,
        metalness: 0.5,
        roughness: 0.4,
      }),
    );
    const bedSteelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.72,
        roughness: 0.3,
      }),
    );
    const railSteelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xaab6c4,
        metalness: 0.78,
        roughness: 0.26,
      }),
    );
    const whiteMetalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        metalness: 0.35,
        roughness: 0.28,
      }),
    );
    const brassGoldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        metalness: 0.85,
        roughness: 0.24,
      }),
    );

    const latheRoot = new THREE.Group();
    scene.add(latheRoot);

    const parts: LathePartRecord[] = [];
    const interactiveMeshes: THREE.Mesh[] = [];

    const registerComponent = (cfg: {
      id: string;
      name: string;
      info: string;
      basePos: THREE.Vector3;
      explodeOffset: THREE.Vector3;
      labelOffset?: THREE.Vector3;
      buildFn: (group: THREE.Group) => void;
    }): LathePartRecord => {
      const group = new THREE.Group();
      group.position.copy(cfg.basePos);
      cfg.buildFn(group);
      latheRoot.add(group);

      const labelEl = buildLabelElement(cfg.name);
      labelsLayer.appendChild(labelEl);

      const record: LathePartRecord = {
        id: cfg.id,
        name: cfg.name,
        info: cfg.info,
        group,
        basePos: cfg.basePos.clone(),
        explodePos: cfg.basePos.clone().add(cfg.explodeOffset),
        labelOffset: cfg.labelOffset ?? new THREE.Vector3(0, 0.5, 0),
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
                clonedMats.set(m, copy);
                materials.push(copy);
              }
              return copy;
            });
          } else if (mesh.material) {
            let copy = clonedMats.get(mesh.material);
            if (!copy) {
              copy = mesh.material.clone();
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

    // 1. Pedestal Base & Chip Tray
    registerComponent({
      id: 'lathe_base',
      name: 'Pedestal Base & Chip Tray',
      info: 'Heavy cast-iron pedestal legs and wide swarf/coolant drip pan providing rigid vibration damping.',
      basePos: new THREE.Vector3(0, -1.04, 0),
      explodeOffset: new THREE.Vector3(0, -0.65, 0),
      labelOffset: new THREE.Vector3(-1.4, -0.1, 0.8),
      buildFn: (g) => {
        const tray = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(6.3, 0.22, 1.95)),
          slateBlueMat,
        );
        g.add(tray);

        const legGeo = trackGeo(new THREE.BoxGeometry(1.25, 0.72, 1.55));
        for (const lx of [-2.25, 2.25]) {
          const leg = new THREE.Mesh(legGeo, slateBlueMat);
          leg.position.set(lx, -0.47, 0);
          g.add(leg);
        }
      },
    });

    // 2. Lathe Bedways & Leadscrew
    registerComponent({
      id: 'lathe_bedways',
      name: 'Lathe Bedways & Leadscrew',
      info: 'Precision-ground cast bed with parallel guide rails, brass threading leadscrew, and power feed rod.',
      basePos: new THREE.Vector3(0, -0.64, 0),
      explodeOffset: new THREE.Vector3(0, -0.25, 0),
      labelOffset: new THREE.Vector3(1.85, 0.35, 0.5),
      buildFn: (g) => {
        const bedBody = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(5.7, 0.58, 1.45)),
          bedSteelMat,
        );
        g.add(bedBody);

        const railGeo = trackGeo(new THREE.BoxGeometry(5.7, 0.12, 0.24));
        for (const rz of [-0.44, 0.44]) {
          const rail = new THREE.Mesh(railGeo, railSteelMat);
          rail.position.set(0, 0.35, rz);
          g.add(rail);
        }

        const leadScrew = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 4.35, 24)),
          brassGoldMat,
        );
        leadScrew.rotation.z = Math.PI / 2;
        leadScrew.position.set(0.58, 0.1, 0.76);
        g.add(leadScrew);

        const feedRod = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 4.35, 24)),
          whiteMetalMat,
        );
        feedRod.rotation.z = Math.PI / 2;
        feedRod.position.set(0.58, -0.1, 0.76);
        g.add(feedRod);
      },
    });

    // 3. Headstock & Speed Gearbox
    registerComponent({
      id: 'lathe_headstock',
      name: 'Headstock & Speed Gearbox',
      info: 'Houses the main spindle bearings and multi-speed gear train controlled by three rotary brass speed dials.',
      basePos: new THREE.Vector3(-1.95, 0.51, 0),
      explodeOffset: new THREE.Vector3(-0.75, 0.55, 0),
      labelOffset: new THREE.Vector3(0, 0.85, 0),
      buildFn: (g) => {
        const housing = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.75, 1.6, 1.5)),
          slateBlueMat,
        );
        g.add(housing);

        const dialGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 32));
        const dialCoords: Array<[number, number, number]> = [
          [-0.4, 0.22, 0.77],
          [0.24, 0.22, 0.77],
          [-0.08, -0.28, 0.77],
        ];
        for (const [dx, dy, dz] of dialCoords) {
          const dial = new THREE.Mesh(dialGeo, brassGoldMat);
          dial.rotation.x = Math.PI / 2;
          dial.position.set(dx, dy, dz);
          g.add(dial);
        }

        const lever = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.34, 16)),
          railSteelMat,
        );
        lever.position.set(0.31, 0.34, 0.83);
        lever.rotation.z = -0.52;
        g.add(lever);
      },
    });

    // 4. 3-Jaw Self-Centering Chuck
    let chuckSpinner: THREE.Group | null = null;
    registerComponent({
      id: 'lathe_chuck',
      name: '3-Jaw Self-Centering Chuck',
      info: 'Scroll-plate chuck with three synchronized stepped steel jaws for concentric clamping of cylindrical stock.',
      basePos: new THREE.Vector3(-0.86, 0.54, 0),
      explodeOffset: new THREE.Vector3(-0.25, 0.55, 0),
      labelOffset: new THREE.Vector3(0, 0.62, 0),
      buildFn: (g) => {
        chuckSpinner = new THREE.Group();
        g.add(chuckSpinner);

        const body = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.56, 0.56, 0.42, 48)),
          whiteMetalMat,
        );
        body.rotation.z = Math.PI / 2;
        chuckSpinner.add(body);

        const jawBaseGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.16, 0.12));
        const jawStepGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.1, 0.1));

        for (let i = 0; i < 3; i++) {
          const angle = (i / 3) * Math.PI * 2 + 0.35;
          const jawGroup = new THREE.Group();
          jawGroup.rotation.x = angle;

          const jawBase = new THREE.Mesh(jawBaseGeo, railSteelMat);
          jawBase.position.set(0.25, 0.36, 0);

          const jawStep = new THREE.Mesh(jawStepGeo, bedSteelMat);
          jawStep.position.set(0.28, 0.28, 0);

          jawGroup.add(jawBase, jawStep);
          chuckSpinner.add(jawGroup);
        }
      },
    });

    // 5. Cylindrical Workpiece
    let workpieceMesh: THREE.Mesh | null = null;
    registerComponent({
      id: 'lathe_workpiece',
      name: 'Cylindrical Workpiece',
      info: 'Machined bar stock held between the 3-jaw chuck and tailstock center for external turning and facing.',
      basePos: new THREE.Vector3(0.16, 0.54, 0),
      explodeOffset: new THREE.Vector3(0, 0.95, 0),
      labelOffset: new THREE.Vector3(-0.2, 0.32, 0),
      buildFn: (g) => {
        workpieceMesh = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.27, 0.27, 1.62, 48)),
          whiteMetalMat,
        );
        workpieceMesh.rotation.z = Math.PI / 2;
        g.add(workpieceMesh);
      },
    });

    // 6. Carriage & Tool Post Assembly
    const carriageBaseX = 0.52;
    const carriageRecord = registerComponent({
      id: 'lathe_carriage',
      name: 'Carriage & Tool Post Assembly',
      info: 'Traverses along the bedways via the apron handwheel; supports the cross-slide, compound rest, and cutting tool post.',
      basePos: new THREE.Vector3(carriageBaseX, -0.22, 0),
      explodeOffset: new THREE.Vector3(0, 0.45, 0.55),
      labelOffset: new THREE.Vector3(0, 0.78, 0.2),
      buildFn: (g) => {
        const saddle = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.95, 0.14, 1.56)),
          railSteelMat,
        );
        g.add(saddle);

        const apron = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.88, 0.66, 0.16)),
          darkSlateMat,
        );
        apron.position.set(0, -0.36, 0.76);
        g.add(apron);

        const handwheel = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.2, 0.032, 16, 40)),
          brassGoldMat,
        );
        handwheel.position.set(-0.18, -0.4, 0.86);
        g.add(handwheel);

        const crossSlide = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.68, 0.14, 0.96)),
          railSteelMat,
        );
        crossSlide.position.set(0, 0.14, 0.08);
        g.add(crossSlide);

        const compound = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.48, 0.12, 0.6)),
          bedSteelMat,
        );
        compound.position.set(0, 0.27, 0.18);
        g.add(compound);

        const toolPost = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.34, 0.22, 0.34)),
          railSteelMat,
        );
        toolPost.position.set(0, 0.44, 0.24);
        g.add(toolPost);

        const toolStud = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 0.18, 24)),
          brassGoldMat,
        );
        toolStud.position.set(0, 0.62, 0.24);
        g.add(toolStud);
      },
    });

    // 7. Tailstock & Live Center
    registerComponent({
      id: 'lathe_tailstock',
      name: 'Tailstock & Live Center',
      info: 'Clamps along the bedways to support long workpieces with a retractable quill, conical center, and handwheel.',
      basePos: new THREE.Vector3(1.98, 0.28, 0),
      explodeOffset: new THREE.Vector3(0.75, 0.55, 0),
      labelOffset: new THREE.Vector3(0, 0.55, 0),
      buildFn: (g) => {
        const body = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.15, 0.96, 1.15)),
          slateBlueMat,
        );
        g.add(body);

        const quill = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.17, 0.17, 0.42, 32)),
          whiteMetalMat,
        );
        quill.rotation.z = Math.PI / 2;
        quill.position.set(-0.68, 0.26, 0);
        g.add(quill);

        const coneTip = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(0.11, 0.28, 32)),
          brassGoldMat,
        );
        coneTip.rotation.z = Math.PI / 2;
        coneTip.position.set(-1.02, 0.26, 0);
        g.add(coneTip);

        const tailWheel = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.24, 0.032, 16, 40)),
          brassGoldMat,
        );
        tailWheel.rotation.y = Math.PI / 2;
        tailWheel.position.set(0.62, 0.26, 0);
        g.add(tailWheel);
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

    if (explodedRef.current) {
      for (const p of parts) {
        p.group.position.copy(p.explodePos);
      }
    }
    applySelectionAndLabels(selectedPartIdRef.current, showAllLabelsRef.current);

    const reticle = createFloorReticle(3.8);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(latheRoot, 0.04);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(latheRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(latheRoot, reticle);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let feedPhase = 0;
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
        const alpha = isSoftwareGl ? 0.25 : 1 - Math.pow(0.9, frameScale);

        let stillAnimating = false;

        for (const p of parts) {
          const target = explodedRef.current ? p.explodePos : p.basePos;
          if (p === carriageRecord && spinningRef.current && !explodedRef.current) {
            feedPhase += 0.025 * frameScale;
            const offsetX = Math.sin(feedPhase) * 0.42;
            p.group.position.set(
              carriageBaseX + offsetX,
              p.basePos.y,
              p.basePos.z,
            );
            stillAnimating = true;
          } else if (p.group.position.distanceToSquared(target) > 0.000001) {
            p.group.position.lerp(target, alpha);
            if (p.group.position.distanceToSquared(target) <= 0.000001) {
              p.group.position.copy(target);
            } else {
              stillAnimating = true;
            }
          }
        }

        if (spinningRef.current) {
          if (chuckSpinner) chuckSpinner.rotation.x += 0.14 * frameScale;
          if (workpieceMesh) workpieceMesh.rotation.x += 0.14 * frameScale;
          stillAnimating = true;
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, latheRoot, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, latheRoot, liveArActiveRef.current && !isSoftwareGl, 0)) {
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
      syncSpinning: (nextSpinning: boolean) => {
        spinningRef.current = nextSpinning;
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
        scene.background = active ? null : latheBgColor;
        renderer.setClearColor(active ? 0x000000 : bgHex, active ? 0 : 1);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(latheRoot, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(latheRoot, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), latheRoot, false, 0);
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
        const record = hits[0].object.userData.partRecord as LathePartRecord | undefined;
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
    controllerRef.current?.syncSpinning(spinning);
  }, [spinning]);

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
        data-testid="lathe-viewport"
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
