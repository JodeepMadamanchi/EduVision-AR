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

export const TAPER_L = 5;
export const TAPER_R0 = 1.2;
export const TAPER_R1 = 0.5;
export const TAPER_XS = 0.6;
export const TAPER_LT = TAPER_L - TAPER_XS; // 4.4
export const TAPER_K = (TAPER_R0 - TAPER_R1) / TAPER_LT;
export const TAPER_TH = Math.atan(TAPER_K);
export const TAPER_LC = TAPER_LT / Math.cos(TAPER_TH);

interface TaperTurningViewportProps {
  playing: boolean;
  speed: number;
  showLabels: boolean;
}

interface LabelAnchorDef {
  text: string;
  parent: THREE.Object3D;
  localPos: THREE.Vector3;
  offset: [number, number];
}

interface LabelRuntime extends LabelAnchorDef {
  el: HTMLDivElement;
  line: SVGLineElement;
  dot: SVGCircleElement;
}

const TARGET = new THREE.Vector3(2.4, -0.2, 1);
const CAM_AZ = 0.55;
const CAM_EL = 0.38;
const CAM_DIST = 13;

const DEFAULT_CAM_POS = new THREE.Vector3(
  TARGET.x + CAM_DIST * Math.cos(CAM_EL) * Math.sin(CAM_AZ),
  TARGET.y + CAM_DIST * Math.sin(CAM_EL),
  TARGET.z + CAM_DIST * Math.cos(CAM_EL) * Math.cos(CAM_AZ),
);

const STEEL = 0x7e8ea0;
const BLUE = 0x2f5d80;
const DARK = 0x1f3a52;
const GOLD = 0xe0a82e;

const SVG_NS = 'http://www.w3.org/2000/svg';
const _worldPos = new THREE.Vector3();
const _proj = new THREE.Vector3();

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

export function TaperTurningViewport({
  playing,
  speed,
  showLabels,
}: TaperTurningViewportProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const svgOverlayRef = useRef<SVGSVGElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  const playingRef = useRef(playing);
  playingRef.current = playing;

  const speedRef = useRef(speed);
  speedRef.current = speed;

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

  const controllerRef = useRef<{
    syncPlaying: (nextPlaying: boolean) => void;
    syncLabels: (visible: boolean) => void;
    smoothResetView: () => void;
    syncFloorReticle: (visible: boolean) => void;
    syncXRay: (enabled: boolean) => void;
    syncDropIn: (enabled: boolean) => void;
    syncLiveAr: (active: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    const canvasHost = canvasHostRef.current;
    const svgOverlay = svgOverlayRef.current;
    const labelsLayer = labelsLayerRef.current;
    if (!viewport || !canvasHost || !svgOverlay || !labelsLayer) return;
    const viewportEl = viewport;

    canvasHost.innerHTML = '';
    svgOverlay.replaceChildren();
    labelsLayer.replaceChildren();

    const isSoftwareGl = detectSoftwareGl();
    const initialWidth = Math.max(1, viewportEl.clientWidth);
    const initialHeight = Math.max(1, viewportEl.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initialWidth, initialHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    renderer.setClearColor(0x000000, 0);
    canvasHost.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const taperRoot = new THREE.Group();
    scene.add(taperRoot);

    const camera = new THREE.PerspectiveCamera(
      40,
      initialWidth / initialHeight,
      0.1,
      100,
    );
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(TARGET);
    controls.minDistance = 6;
    controls.maxDistance = 24;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.update();

    scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 0.9));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
    dirLight.position.set(5, 10, 8);
    scene.add(dirLight);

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

    const blueMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: BLUE,
        metalness: 0.2,
        roughness: 0.7,
      }),
    );
    const darkMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: DARK,
        metalness: 0.25,
        roughness: 0.65,
      }),
    );
    const steelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: STEEL,
        metalness: 0.45,
        roughness: 0.48,
      }),
    );
    const goldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: GOLD,
        metalness: 0.65,
        roughness: 0.3,
      }),
    );
    const chuckMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb9c4cf,
        metalness: 0.6,
        roughness: 0.35,
      }),
    );
    const jawMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x56687a,
        metalness: 0.55,
        roughness: 0.4,
      }),
    );
    const wpMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdfe6ee,
        metalness: 0.7,
        roughness: 0.3,
        flatShading: true,
      }),
    );
    const swivelPlateMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8fa0b2,
        metalness: 0.45,
        roughness: 0.42,
      }),
    );
    const swivelDiscMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc7d1db,
        metalness: 0.55,
        roughness: 0.35,
      }),
    );
    const saddleMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb8c3ce,
        metalness: 0.5,
        roughness: 0.4,
      }),
    );
    const pathLineMat = trackMat(
      new THREE.LineDashedMaterial({
        color: GOLD,
        dashSize: 0.15,
        gapSize: 0.1,
      }),
    );

    // Bed & Legs
    const bed = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(14, 0.5, 5)),
      blueMat,
    );
    bed.position.set(2.5, -1.75, 1.4);
    taperRoot.add(bed);

    const legGeo = trackGeo(new THREE.BoxGeometry(1.6, 1.6, 3.6));
    const legL = new THREE.Mesh(legGeo, darkMat);
    legL.position.set(-1.5, -2.8, 1.4);
    const legR = new THREE.Mesh(legGeo, darkMat);
    legR.position.set(6.5, -2.8, 1.4);
    taperRoot.add(legL, legR);

    // Headstock
    const headstock = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.4, 3, 2.4)),
      blueMat,
    );
    headstock.position.set(-1.9, 0, 0);
    taperRoot.add(headstock);

    // Spinning Chuck & Dynamic Workpiece Group (rotates around X-axis)
    const gC = new THREE.Group();
    taperRoot.add(gC);

    const chuckCyl = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.7, 1.7, 0.8, 40)),
      chuckMat,
    );
    chuckCyl.rotation.z = Math.PI / 2;
    chuckCyl.position.x = -0.4;
    gC.add(chuckCyl);

    const jawGeo = trackGeo(new THREE.BoxGeometry(0.5, 0.35, 0.35));
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const jaw = new THREE.Mesh(jawGeo, i === 0 ? goldMat : jawMat);
      jaw.position.set(0.05, Math.cos(a) * 1.38, Math.sin(a) * 1.38);
      jaw.rotation.x = a;
      gC.add(jaw);
    }

    // Dynamic LatheGeometry Workpiece
    const wp = new THREE.Mesh(new THREE.BufferGeometry(), wpMat);
    wp.rotation.z = -Math.PI / 2;
    gC.add(wp);

    const buildWP = (xt: number) => {
      const N = 70;
      const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)];
      for (let i = 0; i <= N; i++) {
        const x = (TAPER_L * i) / N;
        const r =
          x >= xt
            ? x <= TAPER_XS
              ? TAPER_R0
              : TAPER_R1 + (TAPER_L - x) * TAPER_K
            : TAPER_R0;
        pts.push(new THREE.Vector2(r, x));
      }
      pts.push(new THREE.Vector2(0, TAPER_L));

      const nextGeo = new THREE.LatheGeometry(pts, 24);
      wp.geometry.dispose();
      wp.geometry = nextGeo;
    };

    buildWP(TAPER_L);

    // Tailstock & Live Centre
    const tailBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2, 0.35, 3)),
      blueMat,
    );
    tailBase.position.set(TAPER_L + 1.9, -1.32, 0);

    const tailUpper = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.4, 1.55, 1.4)),
      blueMat,
    );
    tailUpper.position.set(TAPER_L + 1.9, -0.375, 0);

    const tailQuill = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.3, 0.3, 1, 20)),
      chuckMat,
    );
    tailQuill.rotation.z = Math.PI / 2;
    tailQuill.position.set(TAPER_L + 1.1, 0, 0);

    const liveCentre = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.15, 0.4, 16)),
      goldMat,
    );
    liveCentre.rotation.z = Math.PI / 2;
    liveCentre.position.set(TAPER_L + 0.2, 0, 0);
    taperRoot.add(tailBase, tailUpper, tailQuill, liveCentre);

    // Carriage (Locked)
    const carriage = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(TAPER_L + 1.4, 0.6, 3.4)),
      steelMat,
    );
    carriage.position.set(TAPER_L / 2 + 0.2, -1.2, 2.2);
    taperRoot.add(carriage);

    // Compound Rest Assembly P pivoted at (L, 0, R1), rotated by TH
    const P = new THREE.Group();
    P.position.set(TAPER_L, 0, TAPER_R1);
    P.rotation.y = TAPER_TH;
    taperRoot.add(P);

    const swivelBasePlate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(TAPER_LC + 1.2, 0.16, 1.4)),
      swivelPlateMat,
    );
    swivelBasePlate.position.set(-TAPER_LC / 2, -0.84, 1.1);
    P.add(swivelBasePlate);

    const swivelDisc = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.75, 0.75, 0.25, 36)),
      swivelDiscMat,
    );
    swivelDisc.position.set(-TAPER_LC / 2, -0.72, 1.1);
    P.add(swivelDisc);

    const angleRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.75, 0.025, 8, 48)),
      goldMat,
    );
    angleRing.rotation.x = Math.PI / 2;
    angleRing.position.set(-TAPER_LC / 2, -0.6, 1.1);
    P.add(angleRing);

    const guideGeo = trackGeo(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-TAPER_LC, 0, 0),
      ]),
    );
    const guideLine = new THREE.Line(guideGeo, pathLineMat);
    guideLine.computeLineDistances();
    P.add(guideLine);

    // Sliding tool group translating along -X by -u
    const slide = new THREE.Group();
    P.add(slide);

    const saddle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.0, 0.2, 1.2)),
      saddleMat,
    );
    saddle.position.set(0, -0.25, 0.9);
    slide.add(saddle);

    const toolPost = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.5, 0.3, 0.5)),
      darkMat,
    );
    toolPost.position.set(0, 0.02, 0.7);
    slide.add(toolPost);

    const toolBit = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.16, 0.16, 0.75)),
      goldMat,
    );
    toolBit.position.set(0, 0, 0.37);
    slide.add(toolBit);

    // 10 SVG Leader-Line Callout Labels
    const labelDefs: LabelAnchorDef[] = [
      {
        text: 'Headstock',
        parent: taperRoot,
        localPos: new THREE.Vector3(-1.9, 1.5, 0),
        offset: [-30, -30],
      },
      {
        text: 'Chuck',
        parent: taperRoot,
        localPos: new THREE.Vector3(-0.4, 1.7, 0),
        offset: [-10, -62],
      },
      {
        text: 'Workpiece',
        parent: taperRoot,
        localPos: new THREE.Vector3(2.4, 1.0, 0),
        offset: [0, -52],
      },
      {
        text: 'Cutting tool',
        parent: slide,
        localPos: new THREE.Vector3(0, 0.08, 0.1),
        offset: [70, -48],
      },
      {
        text: 'Tool post',
        parent: slide,
        localPos: new THREE.Vector3(0, 0.18, 0.7),
        offset: [105, -6],
      },
      {
        text: 'Compound slide (hand feed along the angle)',
        parent: slide,
        localPos: new THREE.Vector3(0, -0.25, 1.45),
        offset: [110, 48],
      },
      {
        text: 'Swivel base (set to half taper angle)',
        parent: P,
        localPos: new THREE.Vector3(-TAPER_LC / 2, -0.72, 1.85),
        offset: [-70, 40],
      },
      {
        text: 'Carriage (locked)',
        parent: taperRoot,
        localPos: new THREE.Vector3(TAPER_L / 2 + 0.2, -1.2, 3.85),
        offset: [0, 38],
      },
      {
        text: 'Tailstock and live centre',
        parent: taperRoot,
        localPos: new THREE.Vector3(TAPER_L + 1.7, 0.4, 0),
        offset: [10, -60],
      },
      {
        text: 'Bed',
        parent: taperRoot,
        localPos: new THREE.Vector3(6.5, -1.75, 3.9),
        offset: [40, 30],
      },
    ];

    const labels: LabelRuntime[] = labelDefs.map((def) => {
      const el = document.createElement('div');
      el.className =
        'lbl absolute -translate-x-1/2 -translate-y-1/2 rounded-md border border-[#e0a82e]/70 bg-[#0d1520]/90 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-slate-100 shadow-[0_4px_14px_rgba(0,0,0,0.55)] pointer-events-none';
      el.textContent = def.text;
      labelsLayer.appendChild(el);

      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('stroke', 'rgba(224, 168, 46, 0.75)');
      line.setAttribute('stroke-width', '1.25');
      svgOverlay.appendChild(line);

      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('r', '3');
      dot.setAttribute('fill', '#e0a82e');
      svgOverlay.appendChild(dot);

      return { ...def, el, line, dot };
    });

    const placeLabels = (w: number, h: number) => {
      if (w <= 0 || h <= 0) return;

      const visible = showLabelsRef.current;
      svgOverlay.style.display = visible ? 'block' : 'none';
      labelsLayer.style.display = visible ? 'block' : 'none';
      if (!visible) return;

      svgOverlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
      scene.updateMatrixWorld(true);

      for (const lbl of labels) {
        _worldPos.copy(lbl.localPos);
        if (lbl.parent !== scene) {
          lbl.parent.localToWorld(_worldPos);
        }
        _proj.copy(_worldPos).project(camera);

        if (_proj.z > 1) {
          lbl.el.style.display = 'none';
          lbl.line.style.display = 'none';
          lbl.dot.style.display = 'none';
          continue;
        }

        const x = (_proj.x * 0.5 + 0.5) * w;
        const y = (-_proj.y * 0.5 + 0.5) * h;
        const lx = THREE.MathUtils.clamp(x + lbl.offset[0], 72, w - 72);
        const ly = THREE.MathUtils.clamp(y + lbl.offset[1], 24, h - 24);

        lbl.el.style.display = 'block';
        lbl.el.style.left = `${lx}px`;
        lbl.el.style.top = `${ly}px`;

        lbl.line.style.display = 'block';
        lbl.line.setAttribute('x1', x.toFixed(1));
        lbl.line.setAttribute('y1', y.toFixed(1));
        lbl.line.setAttribute('x2', lx.toFixed(1));
        lbl.line.setAttribute('y2', ly.toFixed(1));

        lbl.dot.style.display = 'block';
        lbl.dot.setAttribute('cx', x.toFixed(1));
        lbl.dot.setAttribute('cy', y.toFixed(1));
      }
    };

    const reticle = createFloorReticle(5.4);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(taperRoot, 0.05);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(taperRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(taperRoot, reticle);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let t = 0;
    let lastXt = -1;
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

        let stillAnimating = false;

        if (playingRef.current) {
          const spd = speedRef.current;
          t += dt * spd;
          gC.rotation.x -= dt * spd * 9;

          if (t > 11.5) {
            t = 0;
            lastXt = -1;
          }

          let u = 0;
          if (t < 9.0) {
            u = (TAPER_LC * t) / 9;
          } else if (t < 10.5) {
            u = TAPER_LC;
          } else {
            u = TAPER_LC * (1 - (t - 10.5));
          }
          slide.position.x = -u;

          const uc = t < 9 ? (TAPER_LC * t) / 9 : TAPER_LC;
          const xt = Math.max(TAPER_XS, TAPER_L - uc * Math.cos(TAPER_TH));
          if (Math.abs(xt - lastXt) > 0.003) {
            lastXt = xt;
            buildWP(xt);
          }
          stillAnimating = true;
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, taperRoot, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, taperRoot, liveArActiveRef.current && !isSoftwareGl, 0)) {
          stillAnimating = true;
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          stillAnimating = true;
        }

        placeLabels(viewportEl.clientWidth, viewportEl.clientHeight);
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
      syncPlaying: (nextPlaying: boolean) => {
        playingRef.current = nextPlaying;
        lastTimestamp = performance.now();
        requestRender();
      },
      syncLabels: (visible: boolean) => {
        showLabelsRef.current = visible;
        placeLabels(viewportEl.clientWidth, viewportEl.clientHeight);
        requestRender();
      },
      smoothResetView: () => {
        smoothReset.start(camera, controls, DEFAULT_CAM_POS, TARGET, isSoftwareGl);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(taperRoot, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(taperRoot, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), taperRoot, false, 0);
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
      const w = viewportEl.clientWidth;
      const h = viewportEl.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      placeLabels(w, h);
      requestRender();
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(viewportEl);

    placeLabels(initialWidth, initialHeight);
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
      svgOverlay.replaceChildren();
      labelsLayer.replaceChildren();

      wp.geometry.dispose();
      for (const g of new Set(geometries)) {
        g.dispose();
      }
      for (const m of new Set(materials)) {
        m.dispose();
      }

      renderer.dispose();

      if (renderer.domElement.parentNode === canvasHost) {
        canvasHost.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.syncPlaying(playing);
  }, [playing]);

  useEffect(() => {
    controllerRef.current?.syncLabels(showLabels);
  }, [showLabels]);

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
      data-testid="taper-turning-viewport"
      className={`relative z-10 w-full h-full min-h-[540px] flex-1 overflow-hidden select-none ${
        backdropActive ? 'bg-transparent' : 'bg-[#0b131e]'
      }`}
    >
      <div
        ref={canvasHostRef}
        className="absolute inset-0 w-full h-full"
      />
      <svg
        ref={svgOverlayRef}
        className="pointer-events-none absolute inset-0 z-[4] h-full w-full"
      />
      <div
        ref={labelsLayerRef}
        className="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
      />
      {contextLost && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0b131e]/95 text-slate-200 text-sm">
          3D graphics context interrupted. Restoring lathe viewport...
        </div>
      )}
    </div>
  );
}
