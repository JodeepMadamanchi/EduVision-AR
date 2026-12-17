import * as THREE from 'three';
import {
  formatStrokeBadge,
  getFourStrokeState,
  solveSliderCrank,
} from '../../hardware/engineKinematics';
import { ModelResourceTracker } from '../builderUtils';
import {
  createBrushedDarkMetalMaterial,
  createEpoxyIcMaterial,
  createGoldPinMaterial,
  createMattePlasticMaterial,
  createSteelShieldMaterial,
} from '../materials';
import { createBrushedMetalTextures } from '../textures';
import type { BuiltHardwareModel } from '../types';

function createHelicalSpringCurve(
  radius: number,
  height: number,
  turns: number,
): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const steps = turns * 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, t * height, Math.sin(angle) * radius));
  }
  return new THREE.CatmullRomCurve3(pts);
}

const CRANK_RADIUS = 0.34;
const ROD_LENGTH = 1.06;
const HEAD_DECK_Y = 1.9;
const PISTON_CROWN_OFFSET = 0.32;

const _coolColor = new THREE.Color(0x38bdf8);
const _hotColor = new THREE.Color(0xf97316);
const _flameColor = new THREE.Color(0xfacc15);
const _exhaustColor = new THREE.Color(0x94a3b8);
const _tmpColor = new THREE.Color();

export function buildIcEngineModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'ic_engine_model';

  const blockMetal = createBrushedMetalTextures('#7a8492', maxAnisotropy);
  tracker.tex(blockMetal.map);
  tracker.tex(blockMetal.bumpMap);

  const translucentBlockMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x8ea4bf,
      transparent: true,
      opacity: 0.22,
      roughness: 0.22,
      metalness: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.1,
    }),
  );
  const castIronMat = tracker.mat(
    createBrushedDarkMetalMaterial(blockMetal.map, blockMetal.bumpMap),
  );
  const steelMat = tracker.mat(createSteelShieldMaterial(blockMetal.map, blockMetal.bumpMap));
  const brassMat = tracker.mat(createGoldPinMaterial());
  const ringDarkMat = tracker.mat(createEpoxyIcMaterial());
  const solenoidMat = tracker.mat(createMattePlasticMaterial(0x1f2937));

  // 1. Translucent Cylinder Block & Crankcase (stays anchored)
  const blockGroup = new THREE.Group();
  const cylSleeve = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.9, 0.9, 1.4, 32, 1, true)),
    translucentBlockMat,
  );
  cylSleeve.position.set(0, 1.2, 0);
  cylSleeve.renderOrder = 3;
  blockGroup.add(cylSleeve);

  const finGeo = tracker.geo(new THREE.CylinderGeometry(1.08, 1.08, 0.035, 30));
  for (let i = 0; i < 5; i++) {
    const fin = new THREE.Mesh(finGeo, translucentBlockMat);
    fin.position.set(0, 0.72 + i * 0.24, 0);
    fin.renderOrder = 3;
    blockGroup.add(fin);
  }

  const crankcase = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(2.05, 1.0, 1.7)),
    translucentBlockMat,
  );
  crankcase.position.set(0, 0.0, 0);
  crankcase.renderOrder = 3;
  blockGroup.add(crankcase);

  // Dynamic Cylinder Gas Volume inside bore
  const gasMat = tracker.mat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  const gasMesh = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.73, 0.73, 1, 24)),
    gasMat,
  );
  gasMesh.renderOrder = 1;
  blockGroup.add(gasMesh);

  // Intake pure-air & Exhaust gas particle streams
  const streamGeo = tracker.geo(new THREE.SphereGeometry(0.055, 8, 8));
  const intakeParticleMat = tracker.mat(
    new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0 }),
  );
  const exhaustParticleMat = tracker.mat(
    new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0 }),
  );
  const intakeParticles: THREE.Mesh[] = [];
  const exhaustParticles: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const ip = new THREE.Mesh(streamGeo, intakeParticleMat);
    const ep = new THREE.Mesh(streamGeo, exhaustParticleMat);
    blockGroup.add(ip, ep);
    intakeParticles.push(ip);
    exhaustParticles.push(ep);
  }

  // High-pressure atomized diesel mist cone (fires at TDC in IC Engine — NO spark plug)
  const sprayMat = tracker.mat(
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  const sprayCone = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.32, 0.44, 18, 1, true)),
    sprayMat,
  );
  sprayCone.position.set(0, HEAD_DECK_Y - 0.24, 0);
  blockGroup.add(sprayCone);
  root.add(blockGroup);

  // 2. Cylinder Head & Direct Fuel Injector Nozzle
  const headGroup = new THREE.Group();
  const headBlock = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(1.95, 0.4, 1.75)),
    castIronMat,
  );
  headBlock.position.set(0, 2.1, 0);
  headGroup.add(headBlock);

  const portGeo = tracker.geo(new THREE.CylinderGeometry(0.18, 0.18, 0.44, 18));
  portGeo.rotateX(Math.PI / 2);
  const intakePort = new THREE.Mesh(portGeo, steelMat);
  intakePort.position.set(-0.42, 2.1, 0.92);
  headGroup.add(intakePort);
  const exhaustPort = new THREE.Mesh(portGeo, brassMat);
  exhaustPort.position.set(0.42, 2.1, -0.92);
  headGroup.add(exhaustPort);

  const injBody = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.1, 0.13, 0.66, 20)),
    steelMat,
  );
  injBody.position.set(0, 2.48, 0);
  headGroup.add(injBody);

  const injCap = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.14, 0.14, 0.2, 16)),
    solenoidMat,
  );
  injCap.position.set(0, 2.84, 0);
  headGroup.add(injCap);

  const injTip = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.05, 0.02, 0.2, 14)),
    brassMat,
  );
  injTip.position.set(0, 1.84, 0);
  headGroup.add(injTip);

  const railGeo = tracker.geo(new THREE.CylinderGeometry(0.042, 0.042, 0.5, 12));
  railGeo.rotateZ(Math.PI / 2);
  const rail = new THREE.Mesh(railGeo, brassMat);
  rail.position.set(0.28, 2.66, 0);
  headGroup.add(rail);
  root.add(headGroup);

  // 3. Intake & Exhaust Valves + Half-Speed Camshaft Lobes
  const valvesGroup = new THREE.Group();
  const stemGeo = tracker.geo(new THREE.CylinderGeometry(0.042, 0.042, 0.64, 12));
  const discGeo = tracker.geo(new THREE.CylinderGeometry(0.22, 0.15, 0.055, 20));
  const springGeo = tracker.geo(
    new THREE.TubeGeometry(createHelicalSpringCurve(0.11, 0.34, 5), 42, 0.022, 8, false),
  );
  const retainerGeo = tracker.geo(new THREE.CylinderGeometry(0.14, 0.13, 0.045, 16));

  const buildValveUnit = (vx: number, isExhaust: boolean) => {
    const valveMoving = new THREE.Group();
    const stem = new THREE.Mesh(stemGeo, steelMat);
    stem.position.set(vx, 2.18, 0);
    const disc = new THREE.Mesh(discGeo, isExhaust ? brassMat : steelMat);
    disc.position.set(vx, 1.88, 0);
    const retainer = new THREE.Mesh(retainerGeo, steelMat);
    retainer.position.set(vx, 2.48, 0);
    valveMoving.add(stem, disc, retainer);

    const spring = new THREE.Mesh(springGeo, castIronMat);
    spring.position.set(vx, 2.14, 0);

    valvesGroup.add(valveMoving, spring);
    return { valveMoving, spring };
  };

  const intakeValve = buildValveUnit(-0.42, false);
  const exhaustValve = buildValveUnit(0.42, true);

  // Half-speed camshaft above valves
  const camShaftSpin = new THREE.Group();
  camShaftSpin.position.set(0, 2.62, 0);
  const camBarGeo = tracker.geo(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 14));
  camBarGeo.rotateZ(Math.PI / 2);
  camShaftSpin.add(new THREE.Mesh(camBarGeo, steelMat));
  const lobeGeo = tracker.geo(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 16));
  lobeGeo.rotateZ(Math.PI / 2);
  lobeGeo.scale(1, 1.4, 1);
  const camLobeIn = new THREE.Mesh(lobeGeo, castIronMat);
  camLobeIn.position.set(-0.42, 0.04, 0);
  const camLobeEx = new THREE.Mesh(lobeGeo, brassMat);
  camLobeEx.position.set(0.42, -0.04, 0);
  camShaftSpin.add(camLobeIn, camLobeEx);
  valvesGroup.add(camShaftSpin);
  root.add(valvesGroup);

  // 4. Piston & Compression Rings (inner group moves vertically along cylinder axis)
  const pistonGroup = new THREE.Group();
  const pistonMoving = new THREE.Group();
  const pistonBody = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.75, 0.75, 0.58, 28)),
    steelMat,
  );
  pistonBody.position.set(0, 0.03, 0);
  pistonMoving.add(pistonBody);

  const bowl = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.4, 0.28, 0.07, 22)),
    castIronMat,
  );
  bowl.position.set(0, 0.3, 0);
  pistonMoving.add(bowl);

  const ringGeo = tracker.geo(new THREE.TorusGeometry(0.756, 0.02, 8, 30));
  ringGeo.rotateX(Math.PI / 2);
  for (let r = 0; r < 3; r++) {
    const ring = new THREE.Mesh(ringGeo, r === 2 ? brassMat : ringDarkMat);
    ring.position.set(0, 0.22 - r * 0.09, 0);
    pistonMoving.add(ring);
  }
  const wristPinGeo = tracker.geo(new THREE.CylinderGeometry(0.1, 0.1, 1.15, 14));
  wristPinGeo.rotateX(Math.PI / 2);
  pistonMoving.add(new THREE.Mesh(wristPinGeo, brassMat));
  pistonGroup.add(pistonMoving);
  root.add(pistonGroup);

  // 5. Forged Connecting Rod (local origin at big-end crankpin, +Y reaches small-end wrist pin)
  const conrodGroup = new THREE.Group();
  const conrodMoving = new THREE.Group();
  const beam = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.18, ROD_LENGTH, 0.13)),
    steelMat,
  );
  beam.position.set(0, ROD_LENGTH * 0.5, 0);
  conrodMoving.add(beam);

  const smallEndGeo = tracker.geo(new THREE.CylinderGeometry(0.15, 0.15, 0.22, 16));
  smallEndGeo.rotateX(Math.PI / 2);
  const smallEnd = new THREE.Mesh(smallEndGeo, steelMat);
  smallEnd.position.set(0, ROD_LENGTH, 0);
  conrodMoving.add(smallEnd);

  const bigEndGeo = tracker.geo(new THREE.CylinderGeometry(0.25, 0.25, 0.26, 18));
  bigEndGeo.rotateX(Math.PI / 2);
  conrodMoving.add(new THREE.Mesh(bigEndGeo, castIronMat));
  conrodGroup.add(conrodMoving);
  root.add(conrodGroup);

  // 6. Crankshaft & Counterweights (rotates around Z at (0, 0, 0))
  const crankGroup = new THREE.Group();
  const crankSpin = new THREE.Group();
  const mainJournalGeo = tracker.geo(new THREE.CylinderGeometry(0.15, 0.15, 2.35, 20));
  mainJournalGeo.rotateZ(Math.PI / 2);
  crankSpin.add(new THREE.Mesh(mainJournalGeo, steelMat));

  const webGeo = tracker.geo(new THREE.BoxGeometry(0.15, 0.68, 0.52));
  for (const wx of [-0.3, 0.3]) {
    const web = new THREE.Mesh(webGeo, castIronMat);
    web.position.set(wx, 0.1, 0);
    crankSpin.add(web);
  }
  const crankPinGeo = tracker.geo(new THREE.CylinderGeometry(0.15, 0.15, 0.48, 18));
  crankPinGeo.rotateZ(Math.PI / 2);
  const crankPin = new THREE.Mesh(crankPinGeo, brassMat);
  crankPin.position.set(0, CRANK_RADIUS, 0);
  crankSpin.add(crankPin);
  crankGroup.add(crankSpin);
  root.add(crankGroup);

  // 7. Cast-Iron Flywheel
  const flywheelGroup = new THREE.Group();
  const flywheelSpin = new THREE.Group();
  flywheelSpin.position.set(1.22, 0, 0);
  const wheelGeo = tracker.geo(new THREE.CylinderGeometry(0.92, 0.92, 0.22, 30));
  wheelGeo.rotateZ(Math.PI / 2);
  flywheelSpin.add(new THREE.Mesh(wheelGeo, castIronMat));
  const hubGeo = tracker.geo(new THREE.CylinderGeometry(0.3, 0.3, 0.28, 18));
  hubGeo.rotateZ(Math.PI / 2);
  flywheelSpin.add(new THREE.Mesh(hubGeo, steelMat));

  const toothGeo = tracker.geo(new THREE.BoxGeometry(0.13, 0.075, 0.065));
  const toothCount = 24;
  const teethMesh = new THREE.InstancedMesh(toothGeo, steelMat, toothCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < toothCount; i++) {
    const a = (i / toothCount) * Math.PI * 2;
    dummy.position.set(0, Math.sin(a) * 0.93, Math.cos(a) * 0.93);
    dummy.rotation.set(-a, 0, 0);
    dummy.updateMatrix();
    teethMesh.setMatrixAt(i, dummy.matrix);
  }
  teethMesh.instanceMatrix.needsUpdate = true;
  teethMesh.computeBoundingSphere();
  flywheelSpin.add(teethMesh);
  flywheelGroup.add(flywheelSpin);
  root.add(flywheelGroup);

  let crankAngleDeg = 0;

  const applyCycleAtAngle = (deg: number) => {
    const k = solveSliderCrank(deg, CRANK_RADIUS, ROD_LENGTH);
    const s = getFourStrokeState(deg);

    // Exact slider-crank motion
    crankSpin.rotation.z = k.crankAngleRad;
    flywheelSpin.rotation.z = k.crankAngleRad;
    conrodMoving.position.set(k.crankPinX, k.crankPinY, 0);
    conrodMoving.rotation.z = k.rodAngleRad;
    pistonMoving.position.set(0, k.pistonPinY, 0);

    // Half-speed camshaft + synchronized intake/exhaust valve lift
    camShaftSpin.rotation.z = k.camAngleRad;
    intakeValve.valveMoving.position.y = -s.intakeValveLift * 0.22;
    intakeValve.spring.scale.y = 1 - s.intakeValveLift * 0.38;
    exhaustValve.valveMoving.position.y = -s.exhaustValveLift * 0.22;
    exhaustValve.spring.scale.y = 1 - s.exhaustValveLift * 0.38;

    // Cylinder chamber gas height & color transition
    const crownTop = k.pistonPinY + PISTON_CROWN_OFFSET;
    const gasHeight = Math.max(0.06, HEAD_DECK_Y - crownTop);
    gasMesh.position.set(0, crownTop + gasHeight * 0.5, 0);
    gasMesh.scale.set(1, gasHeight, 1);

    if (s.strokeNumber === 3) {
      _tmpColor.copy(_hotColor).lerp(_flameColor, s.combustionIntensity);
      gasMat.color.copy(_tmpColor);
      gasMat.opacity = 0.24 + s.combustionIntensity * 0.45;
    } else if (s.strokeNumber === 4) {
      _tmpColor.copy(_hotColor).lerp(_exhaustColor, 0.65);
      gasMat.color.copy(_tmpColor);
      gasMat.opacity = 0.25;
    } else {
      _tmpColor.copy(_coolColor).lerp(_hotColor, s.chamberTemperature);
      gasMat.color.copy(_tmpColor);
      gasMat.opacity = 0.2 + s.chamberTemperature * 0.28;
    }

    // Diesel high-pressure spray cone at TDC Power stroke
    sprayCone.visible = s.injectorSprayProgress > 0.02;
    sprayMat.opacity = s.injectorSprayProgress * 0.85;
    sprayCone.scale.setScalar(0.6 + s.injectorSprayProgress * 0.6);

    // Intake air & Exhaust flow stream particles
    intakeParticleMat.opacity = s.intakeFlowOpacity;
    const inPhase = (deg % 180) / 180;
    for (let i = 0; i < intakeParticles.length; i++) {
      const p = intakeParticles[i];
      p.visible = s.intakeFlowOpacity > 0.04;
      const u = (inPhase + i / intakeParticles.length) % 1;
      p.position.set(-0.42, 2.08 - u * 0.65, 0.88 - u * 0.88);
    }

    exhaustParticleMat.opacity = s.exhaustFlowOpacity;
    const exPhase = ((deg - 540 + 720) % 180) / 180;
    for (let i = 0; i < exhaustParticles.length; i++) {
      const p = exhaustParticles[i];
      p.visible = s.exhaustFlowOpacity > 0.04;
      const u = (exPhase + i / exhaustParticles.length) % 1;
      p.position.set(0.42, 1.45 + u * 0.65, -u * 0.96);
    }

    return formatStrokeBadge(s);
  };

  applyCycleAtAngle(0);

  const onAnimateFrame = (
    dt: number,
    _elapsed: number,
    _explodeProgress: number,
    playing: boolean,
  ): string => {
    if (playing) {
      crankAngleDeg = (crankAngleDeg + dt * 165) % 720;
    }
    return applyCycleAtAngle(crankAngleDeg);
  };

  root.position.y = 0.82;

  const parts = [
    tracker.registerPart('ic_block', blockGroup, [0, 0, 0]),
    tracker.registerPart('ic_head_injector', headGroup, [0, 0.92, 0]),
    tracker.registerPart('ic_valves', valvesGroup, [0, 0.48, 0]),
    tracker.registerPart('ic_piston', pistonGroup, [0, 0.18, 1.35]),
    tracker.registerPart('ic_conrod', conrodGroup, [0, -0.15, 1.8]),
    tracker.registerPart('ic_crankshaft', crankGroup, [-1.4, -0.15, 0]),
    tracker.registerPart('ic_flywheel', flywheelGroup, [1.4, 0, 0]),
  ];

  return {
    id: 'ic_engine',
    root,
    parts,
    onAnimateFrame,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
