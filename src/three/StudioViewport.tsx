import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { useAROptions } from '../ar/AROptionsContext';
import { createDropInAnimator } from '../ar/dropInAnimation';
import { createFloorReticle } from '../ar/floorReticle';
import { stepLiveArBob } from '../ar/liveArBob';
import { createSmoothResetController } from '../ar/smoothReset';
import { applyXRayToObject, createXRayMaterialMap } from '../ar/xrayManager';
import { getModelSpec, type HardwareModelId } from '../hardware/catalog';
import type { TraversalState } from '../hardware/graphTraversal';
import {
  computeExplodedPosition,
  isClickGesture,
  stepExplodeProgress,
} from '../hardware/kinematics';
import {
  useHandControl,
  useHandResetListener,
} from '../hand/HandControlContext';
import { applyThreeOrbitGesture } from '../hand/handGestureMath';
import { setPartHighlight } from './materials';
import { buildHardwareModel, disposeBuiltModel } from './models';
import {
  createContactShadowTexture,
  createStudioFloorVignetteTexture,
} from './textures';
import type { BuiltHardwareModel } from './types';

interface StudioViewportProps {
  modelId: HardwareModelId;
  exploded: boolean;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  traversalState?: TraversalState | null;
  animationPlaying?: boolean;
  onCycleStatusChange?: (status: string) => void;
}

const _ndc = new THREE.Vector2();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();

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

export function StudioViewport({
  modelId,
  exploded,
  selectedPartId,
  onSelectPart,
  traversalState = null,
  animationPlaying = false,
  onCycleStatusChange,
}: StudioViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  // Refs synced from React props so the WebGL lifecycle mounts only once
  const onSelectPartRef = useRef(onSelectPart);
  onSelectPartRef.current = onSelectPart;

  const onCycleStatusChangeRef = useRef(onCycleStatusChange);
  onCycleStatusChangeRef.current = onCycleStatusChange;

  const modelIdRef = useRef<HardwareModelId>(modelId);
  const explodedRef = useRef<boolean>(exploded);
  const selectedPartIdRef = useRef<string | null>(selectedPartId);
  const traversalStateRef = useRef<TraversalState | null>(traversalState);
  const animationPlayingRef = useRef<boolean>(animationPlaying);

  const backdropActiveRef = useRef<boolean>(cameraBackdrop !== 'off');
  backdropActiveRef.current = cameraBackdrop !== 'off';
  const floorReticleRef = useRef<boolean>(floorReticle);
  floorReticleRef.current = floorReticle;
  const xRayRef = useRef<boolean>(xRay);
  xRayRef.current = xRay;
  const dropInRef = useRef<boolean>(dropInAnimation);
  dropInRef.current = dropInAnimation;
  const liveArActiveRef = useRef<boolean>(liveArActive);
  liveArActiveRef.current = liveArActive;

  // Imperative bridge exposed to prop-sync effects
  const controllerRef = useRef<{
    switchModel: (nextId: HardwareModelId) => void;
    syncExplodeTarget: (nextExploded: boolean) => void;
    syncSelectedPart: (nextPartId: string | null) => void;
    syncTraversalState: (nextState: TraversalState | null) => void;
    syncAnimationPlaying: (playing: boolean) => void;
    syncBackdrop: (active: boolean) => void;
    syncFloorReticle: (visible: boolean) => void;
    syncXRay: (enabled: boolean) => void;
    syncDropIn: (enabled: boolean) => void;
    syncLiveAr: (active: boolean) => void;
    smoothResetView: () => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    const bgHex = 0x0b0e14;
    const studioBackground = new THREE.Color(bgHex);
    const studioFog = new THREE.FogExp2(bgHex, 0.032);
    scene.background = backdropActiveRef.current ? null : studioBackground;
    scene.fog = backdropActiveRef.current ? null : studioFog;
    renderer.setClearColor(
      backdropActiveRef.current ? 0x000000 : bgHex,
      backdropActiveRef.current ? 0 : 1,
    );

    // Mandatory studio environment map for metallic PCBs, gold pins & aluminum heat spreaders
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    const initialSpec = getModelSpec(modelIdRef.current);
    camera.position.set(...initialSpec.camera.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialSpec.camera.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.minDistance = 2.4;
    controls.maxDistance = 26;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    // Three-point metallic studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0xc4dbff, 0x101520, 0.55);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff3e0, 1.75);
    keyLight.position.set(5.5, 8.5, 6.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xa5c9ff, 0.65);
    fillLight.position.set(-6.0, 3.5, 4.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x7cc4ff, 1.15);
    rimLight.position.set(-2.5, 5.0, -7.0);
    scene.add(rimLight);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const overheadSoftbox = new THREE.RectAreaLight(0xf1f5f9, 1.1, 7, 3);
      overheadSoftbox.position.set(0, 6.2, 1.2);
      overheadSoftbox.lookAt(0, 0, 0);
      scene.add(overheadSoftbox);
    }

    // Seamless radial studio floor glow + soft contact shadow grounding
    const floorTex = createStudioFloorVignetteTexture(maxAnisotropy);
    const floorGeo = new THREE.PlaneGeometry(24, 24);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshBasicMaterial({
      map: floorTex,
      transparent: true,
      depthWrite: false,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = -0.04;
    floorMesh.visible = !backdropActiveRef.current;
    scene.add(floorMesh);

    const contactTex = createContactShadowTexture(maxAnisotropy);
    const contactGeo = new THREE.PlaneGeometry(8.5, 5.8);
    contactGeo.rotateX(-Math.PI / 2);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const contactShadowMesh = new THREE.Mesh(contactGeo, contactMat);
    contactShadowMesh.position.y = -0.015;
    scene.add(contactShadowMesh);

    // Optional AR helpers (Floor Reticle, X-Ray, Smooth Reset, Drop-In)
    const reticle = createFloorReticle(2.4);
    reticle.group.visible = floorReticleRef.current;
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();

    // Active model & animation state
    let activeModel: BuiltHardwareModel = buildHardwareModel(
      modelIdRef.current,
      maxAnisotropy,
    );
    scene.add(activeModel.root);

    let clickableMeshes: THREE.Mesh[] = activeModel.parts.flatMap((p) => p.meshes);
    let explodeProgress = explodedRef.current ? 1 : 0;
    let targetExplode = explodeProgress;
    let cameraAnimating = false;
    let lastTimestamp = performance.now();
    let lastReportedCycleStatus = '';

    const applyExplodeProgress = (progress: number) => {
      for (const part of activeModel.parts) {
        const [x, y, z] = computeExplodedPosition(
          part.basePosition,
          part.explodeOffset,
          progress,
        );
        part.group.position.set(x, y, z);
      }
      activeModel.onProgressUpdate?.(progress);
    };
    applyExplodeProgress(explodeProgress);
    if (traversalStateRef.current) {
      activeModel.updateTraversal?.(traversalStateRef.current);
    }
    reticle.positionBelowObject(activeModel.root, 0.035);
    if (xRayRef.current) {
      applyXRayToObject(activeModel.root, true, xraySavedMap);
    }
    if (dropInRef.current) {
      dropIn.trigger(activeModel.root, reticle);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // On-demand coalesced rendering + software-WebGL afterDraw pacing
    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;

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

        const dt = Math.min((now - lastTimestamp) / 1000, 0.1);
        lastTimestamp = now;

        // Advance explode/assemble kinematics
        let stillAnimating = false;
        if (explodeProgress !== targetExplode) {
          explodeProgress = stepExplodeProgress(explodeProgress, targetExplode, dt, 9.5);
          applyExplodeProgress(explodeProgress);
          if (explodeProgress !== targetExplode) {
            stillAnimating = true;
          }
        }

        // Advance continuous mechanical / biological / machining simulation if active
        if (activeModel.onAnimateFrame) {
          const cycleStatus = activeModel.onAnimateFrame(
            dt,
            now / 1000,
            explodeProgress,
            animationPlayingRef.current,
          );
          if (cycleStatus && cycleStatus !== lastReportedCycleStatus) {
            lastReportedCycleStatus = cycleStatus;
            onCycleStatusChangeRef.current?.(cycleStatus);
          }
          if (animationPlayingRef.current) {
            stillAnimating = true;
          }
        }

        // Advance smooth camera framing transition on model switch
        if (cameraAnimating) {
          const k = 1 - Math.exp(-7.5 * Math.max(dt, 0.016));
          camera.position.lerp(_camGoalPos, k);
          controls.target.lerp(_camGoalTarget, k);

          if (
            camera.position.distanceToSquared(_camGoalPos) < 0.0004 &&
            controls.target.distanceToSquared(_camGoalTarget) < 0.0004
          ) {
            camera.position.copy(_camGoalPos);
            controls.target.copy(_camGoalTarget);
            cameraAnimating = false;
          } else {
            stillAnimating = true;
          }
        }

        if (smoothReset.step(now, camera, controls)) {
          stillAnimating = true;
        }
        if (dropIn.step(now, activeModel.root, reticle)) {
          stillAnimating = true;
        }
        if (stepLiveArBob(now, activeModel.root, liveArActiveRef.current && !isSoftwareGl, 0)) {
          stillAnimating = true;
        }

        controls.update();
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

    const syncHighlight = (partId: string | null) => {
      for (const part of activeModel.parts) {
        setPartHighlight(part.meshes, part.partId === partId);
      }
    };

    controllerRef.current = {
      switchModel: (nextId: HardwareModelId) => {
        if (activeModel.id === nextId) return;
        scene.remove(activeModel.root);
        disposeBuiltModel(activeModel);

        activeModel = buildHardwareModel(nextId, maxAnisotropy);
        scene.add(activeModel.root);
        clickableMeshes = activeModel.parts.flatMap((p) => p.meshes);

        // Reset explode progress immediately to current target or keep synced
        explodeProgress = explodedRef.current ? 1 : 0;
        targetExplode = explodeProgress;
        applyExplodeProgress(explodeProgress);
        if (traversalStateRef.current) {
          activeModel.updateTraversal?.(traversalStateRef.current);
        }
        lastReportedCycleStatus = '';
        if (activeModel.onAnimateFrame) {
          const initialStatus = activeModel.onAnimateFrame(0, 0, explodeProgress, false);
          if (initialStatus) {
            lastReportedCycleStatus = initialStatus;
            onCycleStatusChangeRef.current?.(initialStatus);
          }
        }
        syncHighlight(selectedPartIdRef.current);
        reticle.positionBelowObject(activeModel.root, 0.035);
        if (xRayRef.current) {
          applyXRayToObject(activeModel.root, true, xraySavedMap);
        }
        if (dropInRef.current) {
          dropIn.trigger(activeModel.root, reticle);
        } else {
          dropIn.resetImmediate(activeModel.root, reticle);
        }

        const nextSpec = getModelSpec(nextId);
        _camGoalPos.set(...nextSpec.camera.position);
        _camGoalTarget.set(...nextSpec.camera.target);
        smoothReset.cancel();
        cameraAnimating = !isSoftwareGl;
        if (isSoftwareGl) {
          camera.position.copy(_camGoalPos);
          controls.target.copy(_camGoalTarget);
        }
        lastTimestamp = performance.now();
        requestRender();
      },
      syncExplodeTarget: (nextExploded: boolean) => {
        targetExplode = nextExploded ? 1 : 0;
        lastTimestamp = performance.now();
        requestRender();
      },
      syncSelectedPart: (nextPartId: string | null) => {
        syncHighlight(nextPartId);
        requestRender();
      },
      syncTraversalState: (nextState: TraversalState | null) => {
        if (nextState) {
          activeModel.updateTraversal?.(nextState);
          requestRender();
        }
      },
      syncAnimationPlaying: (playing: boolean) => {
        animationPlayingRef.current = playing;
        lastTimestamp = performance.now();
        requestRender();
      },
      syncBackdrop: (active: boolean) => {
        scene.background = active ? null : studioBackground;
        scene.fog = active ? null : studioFog;
        floorMesh.visible = !active;
        renderer.setClearColor(active ? 0x000000 : bgHex, active ? 0 : 1);
        requestRender();
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
        requestRender();
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(activeModel.root, enabled, xraySavedMap);
        requestRender();
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(activeModel.root, reticle);
          requestRender();
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), activeModel.root, false, 0);
        }
        requestRender();
      },
      smoothResetView: () => {
        cameraAnimating = false;
        const spec = getModelSpec(modelIdRef.current);
        smoothReset.start(
          camera,
          controls,
          new THREE.Vector3(...spec.camera.position),
          new THREE.Vector3(...spec.camera.target),
          isSoftwareGl,
        );
        requestRender();
      },
    };

    // OrbitControls events
    const onControlsStart = () => {
      cameraAnimating = false;
      smoothReset.cancel();
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);
    const unregisterHandGesture = registerGestureListener((delta) => {
      cameraAnimating = false;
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

      // Clicked empty background -> clear highlight & dismiss card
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

    // WebGL context loss safety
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

    // Responsive resize
    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    // Initial render
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      unregisterHandGesture();
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      controls.dispose();
      reticle.dispose();
      disposeBuiltModel(activeModel);
      floorGeo.dispose();
      floorMat.dispose();
      floorTex.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      contactTex.dispose();
      envTarget.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, []);

  // Sync model selection
  useEffect(() => {
    modelIdRef.current = modelId;
    controllerRef.current?.switchModel(modelId);
  }, [modelId]);

  // Sync explode / assemble target
  useEffect(() => {
    explodedRef.current = exploded;
    controllerRef.current?.syncExplodeTarget(exploded);
  }, [exploded]);

  // Sync highlighted part
  useEffect(() => {
    selectedPartIdRef.current = selectedPartId;
    controllerRef.current?.syncSelectedPart(selectedPartId);
  }, [selectedPartId]);

  // Sync BFS / DFS traversal colors
  useEffect(() => {
    traversalStateRef.current = traversalState;
    controllerRef.current?.syncTraversalState(traversalState);
  }, [traversalState]);

  // Sync Blood Flow / 4-Stroke Cycle / Machine Run animation playback
  useEffect(() => {
    animationPlayingRef.current = animationPlaying;
    controllerRef.current?.syncAnimationPlaying(animationPlaying);
  }, [animationPlaying]);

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

  return (
    <div
      className={`relative z-10 w-full h-full ${
        cameraBackdrop !== 'off' ? 'bg-transparent' : 'bg-[#0b0e14]'
      }`}
    >
      <div
        ref={mountRef}
        data-testid="three-viewport"
        className="w-full h-full select-none"
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0b0e14]/95 text-slate-200 text-sm">
          3D graphics context interrupted. Restoring studio viewport...
        </div>
      )}
    </div>
  );
}
