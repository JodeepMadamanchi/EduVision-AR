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

const CRANK_RADIUS = 0.34;
const ROD_LENGTH = 1.06;
const HEAD_DECK_Y = 1.9;
const PISTON_CROWN_OFFSET = 0.32;

const _coolColor = new THREE.Color(0x38bdf8);
const _hotColor = new THREE.Color(0xf97316);
const _flameColor = new THREE.Color(0xfde047);
const _exhaustColor = new THREE.Color(0x94a3b8);
const _tmpColor = new THREE.Color();

export function buildSiEngineModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'si_engine_model';

  const metalTex = createBrushedMetalTextures('#7e8997', maxAnisotropy);
  tracker.tex(metalTex.map);
  tracker.tex(metalTex.bumpMap);

  const translucentBlockMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.22,
      roughness: 0.22,
      metalness: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.1,
    }),
  );
  const castMetalMat = tracker.mat(
    createBrushedDarkMetalMaterial(metalTex.map, metalTex.bumpMap),
  );
  const steelMat = tracker.mat(createSteelShieldMaterial(metalTex.map, metalTex.bumpMap));
  const brassMat = tracker.mat(createGoldPinMaterial());
  const ceramicMat = tracker.mat(createMattePlasticMaterial(0xf1f5f9));
  const ringMat = tracker.mat(createEpoxyIcMaterial());

  // 1. Translucent Cylinder Block & Crankcase + Dynamic Thermodynamic Gas/Flow Visuals
  const blockGroup = new THREE.Group();
  const cyl = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.88, 0.88, 1.4, 32, 1, true)),
    translucentBlockMat,
  );
  cyl.position.set(0, 1.2, 0);
  cyl.renderOrder = 3;
  blockGroup.add(cyl);

  const crankcase = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(2.05, 1.0, 1.7)),
    translucentBlockMat,
  );
  crankcase.position.set(0, 0, 0);
  crankcase.renderOrder = 3;
  blockGroup.add(crankcase);

  const gasMat = tracker.mat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  const gasMesh = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.72, 0.72, 1, 24)),
    gasMat,
  );
  gasMesh.renderOrder = 1;
  blockGroup.add(gasMesh);

  // Air-fuel intake stream & burnt exhaust gas particles
  const streamGeo = tracker.geo(new THREE.SphereGeometry(0.055, 8, 8));
  const intakeParticleMat = tracker.mat(
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0 }),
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
  root.add(blockGroup);

  // 2. Central Spark Plug + Bright Electric Arc Flash at ~360 deg TDC
  const sparkGroup = new THREE.Group();
  const shell = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 6)),
    steelMat,
  );
  shell.position.set(0, 2.38, 0);
  sparkGroup.add(shell);

  const thread = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 16)),
    castMetalMat,
  );
  thread.position.set(0, 2.16, 0);
  sparkGroup.add(thread);

  const ceramicBody = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.085, 0.095, 0.38, 16)),
    ceramicMat,
  );
  ceramicBody.position.set(0, 2.68, 0);
  sparkGroup.add(ceramicBody);

  const ribGeo = tracker.geo(new THREE.TorusGeometry(0.092, 0.014, 8, 18));
  ribGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(ribGeo, ceramicMat);
    rib.position.set(0, 2.58 + i * 0.08, 0);
    sparkGroup.add(rib);
  }

  const terminal = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.038, 0.038, 0.1, 12)),
    brassMat,
  );
  terminal.position.set(0, 2.91, 0);
  sparkGroup.add(terminal);

  const centerElectrode = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.024, 0.024, 0.12, 10)),
    brassMat,
  );
  centerElectrode.position.set(0, 1.98, 0);
  sparkGroup.add(centerElectrode);

  const groundStrap = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.08, 0.02, 0.03)),
    steelMat,
  );
  groundStrap.position.set(0.03, 1.9, 0);
  sparkGroup.add(groundStrap);

  const sparkArcMat = tracker.mat(
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
    }),
  );
  const sparkArc = new THREE.Mesh(tracker.geo(new THREE.SphereGeometry(0.11, 12, 10)), sparkArcMat);
  sparkArc.position.set(0, 1.9, 0);
  sparkGroup.add(sparkArc);
  root.add(sparkGroup);

  // 3. Cylinder Head with Intake & Exhaust Manifold Ports
  const headGroup = new THREE.Group();
  const headMesh = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(1.9, 0.38, 1.7)),
    castMetalMat,
  );
  headMesh.position.set(0, 2.09, 0);
  headGroup.add(headMesh);

  const portGeo = tracker.geo(new THREE.CylinderGeometry(0.19, 0.19, 0.42, 18));
  portGeo.rotateX(Math.PI / 2);
  const intakePort = new THREE.Mesh(portGeo, steelMat);
  intakePort.position.set(-0.44, 2.1, 0.92);
  headGroup.add(intakePort);
  const exhaustPort = new THREE.Mesh(portGeo, brassMat);
  exhaustPort.position.set(0.44, 2.1, -0.92);
  headGroup.add(exhaustPort);
  root.add(headGroup);

  // 4. Intake & Exhaust Valves + Half-Speed Overhead Camshaft Lobes
  const camValvesGroup = new THREE.Group();
  const camShaftSpin = new THREE.Group();
  camShaftSpin.position.set(0, 2.52, 0);
  const camBarGeo = tracker.geo(new THREE.CylinderGeometry(0.075, 0.075, 1.75, 16));
  camBarGeo.rotateZ(Math.PI / 2);
  camShaftSpin.add(new THREE.Mesh(camBarGeo, steelMat));

  const lobeGeo = tracker.geo(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 18));
  lobeGeo.rotateZ(Math.PI / 2);
  lobeGeo.scale(1, 1.45, 1);
  const camLobeIn = new THREE.Mesh(lobeGeo, castMetalMat);
  camLobeIn.position.set(-0.44, 0.05, 0);
  const camLobeEx = new THREE.Mesh(lobeGeo, brassMat);
  camLobeEx.position.set(0.44, -0.05, 0);
  camShaftSpin.add(camLobeIn, camLobeEx);
  camValvesGroup.add(camShaftSpin);

  const stemGeo = tracker.geo(new THREE.CylinderGeometry(0.04, 0.04, 0.62, 12));
  const discGeo = tracker.geo(new THREE.CylinderGeometry(0.22, 0.14, 0.055, 20));
  const buildValve = (vx: number, isExhaust: boolean) => {
    const vGrp = new THREE.Group();
    const stem = new THREE.Mesh(stemGeo, steelMat);
    stem.position.set(vx, 2.18, 0);
    const disc = new THREE.Mesh(discGeo, isExhaust ? brassMat : steelMat);
    disc.position.set(vx, 1.88, 0);
    vGrp.add(stem, disc);
    camValvesGroup.add(vGrp);
    return vGrp;
  };
  const intakeValveMoving = buildValve(-0.44, false);
  const exhaustValveMoving = buildValve(0.44, true);
  root.add(camValvesGroup);

  // 5. Piston & Wrist Pin
  const pistonGroup = new THREE.Group();
  const pistonMoving = new THREE.Group();
  const piston = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.74, 0.74, 0.56, 28)),
    steelMat,
  );
  piston.position.set(0, 0.04, 0);
  pistonMoving.add(piston);

  const ringGeo = tracker.geo(new THREE.TorusGeometry(0.748, 0.019, 8, 30));
  ringGeo.rotateX(Math.PI / 2);
  for (let r = 0; r < 2; r++) {
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 0.22 - r * 0.1, 0);
    pistonMoving.add(ring);
  }
  const wristPinGeo = tracker.geo(new THREE.CylinderGeometry(0.1, 0.1, 1.12, 16));
  wristPinGeo.rotateX(Math.PI / 2);
  pistonMoving.add(new THREE.Mesh(wristPinGeo, brassMat));
  pistonGroup.add(pistonMoving);
  root.add(pistonGroup);

  // 6. Connecting Rod
  const conrodGroup = new THREE.Group();
  const conrodMoving = new THREE.Group();
  const rod = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.17, ROD_LENGTH, 0.12)),
    steelMat,
  );
  rod.position.set(0, ROD_LENGTH * 0.5, 0);
  conrodMoving.add(rod);

  const bigEndGeo = tracker.geo(new THREE.CylinderGeometry(0.24, 0.24, 0.24, 20));
  bigEndGeo.rotateX(Math.PI / 2);
  conrodMoving.add(new THREE.Mesh(bigEndGeo, castMetalMat));
  conrodGroup.add(conrodMoving);
  root.add(conrodGroup);

  // 7. Crankshaft & Timing Sprocket
  const crankGroup = new THREE.Group();
  const crankSpin = new THREE.Group();
  const shaftGeo = tracker.geo(new THREE.CylinderGeometry(0.14, 0.14, 2.3, 20));
  shaftGeo.rotateZ(Math.PI / 2);
  crankSpin.add(new THREE.Mesh(shaftGeo, steelMat));

  const webGeo = tracker.geo(new THREE.BoxGeometry(0.14, 0.64, 0.5));
  for (const wx of [-0.28, 0.28]) {
    const web = new THREE.Mesh(webGeo, castMetalMat);
    web.position.set(wx, 0.1, 0);
    crankSpin.add(web);
  }
  const crankPinGeo = tracker.geo(new THREE.CylinderGeometry(0.14, 0.14, 0.46, 18));
  crankPinGeo.rotateZ(Math.PI / 2);
  const crankPin = new THREE.Mesh(crankPinGeo, brassMat);
  crankPin.position.set(0, CRANK_RADIUS, 0);
  crankSpin.add(crankPin);

  const sprocketGeo = tracker.geo(new THREE.CylinderGeometry(0.36, 0.36, 0.11, 24));
  sprocketGeo.rotateZ(Math.PI / 2);
  const sprocket = new THREE.Mesh(sprocketGeo, brassMat);
  sprocket.position.set(1.1, 0, 0);
  crankSpin.add(sprocket);
  crankGroup.add(crankSpin);
  root.add(crankGroup);

  let crankAngleDeg = 0;

  const applyCycleAtAngle = (deg: number) => {
    const k = solveSliderCrank(deg, CRANK_RADIUS, ROD_LENGTH);
    const s = getFourStrokeState(deg);

    crankSpin.rotation.z = k.crankAngleRad;
    conrodMoving.position.set(k.crankPinX, k.crankPinY, 0);
    conrodMoving.rotation.z = k.rodAngleRad;
    pistonMoving.position.set(0, k.pistonPinY, 0);

    camShaftSpin.rotation.z = k.camAngleRad;
    intakeValveMoving.position.y = -s.intakeValveLift * 0.22;
    exhaustValveMoving.position.y = -s.exhaustValveLift * 0.22;

    const crownTop = k.pistonPinY + PISTON_CROWN_OFFSET;
    const gasHeight = Math.max(0.06, HEAD_DECK_Y - crownTop);
    gasMesh.position.set(0, crownTop + gasHeight * 0.5, 0);
    gasMesh.scale.set(1, gasHeight, 1);

    if (s.strokeNumber === 3) {
      _tmpColor.copy(_hotColor).lerp(_flameColor, s.combustionIntensity);
      gasMat.color.copy(_tmpColor);
      gasMat.opacity = 0.24 + s.combustionIntensity * 0.48;
    } else if (s.strokeNumber === 4) {
      _tmpColor.copy(_hotColor).lerp(_exhaustColor, 0.65);
      gasMat.color.copy(_tmpColor);
      gasMat.opacity = 0.25;
    } else {
      _tmpColor.copy(_coolColor).lerp(_hotColor, s.chamberTemperature);
      gasMat.color.copy(_tmpColor);
      gasMat.opacity = 0.2 + s.chamberTemperature * 0.28;
    }

    sparkArc.visible = s.sparkActive;
    sparkArcMat.opacity = s.sparkActive ? 0.95 : 0;
    sparkArc.scale.setScalar(s.sparkActive ? 1.15 : 0.4);

    intakeParticleMat.opacity = s.intakeFlowOpacity;
    const inPhase = (deg % 180) / 180;
    for (let i = 0; i < intakeParticles.length; i++) {
      const p = intakeParticles[i];
      p.visible = s.intakeFlowOpacity > 0.04;
      const u = (inPhase + i / intakeParticles.length) % 1;
      p.position.set(-0.44, 2.08 - u * 0.65, 0.88 - u * 0.88);
    }

    exhaustParticleMat.opacity = s.exhaustFlowOpacity;
    const exPhase = ((deg - 540 + 720) % 180) / 180;
    for (let i = 0; i < exhaustParticles.length; i++) {
      const p = exhaustParticles[i];
      p.visible = s.exhaustFlowOpacity > 0.04;
      const u = (exPhase + i / exhaustParticles.length) % 1;
      p.position.set(0.44, 1.45 + u * 0.65, -u * 0.96);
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
    tracker.registerPart('si_block', blockGroup, [0, 0, 0]),
    tracker.registerPart('si_spark_plug', sparkGroup, [0, 1.08, 0]),
    tracker.registerPart('si_head', headGroup, [0, 0.66, 0]),
    tracker.registerPart('si_cam_valves', camValvesGroup, [0, 0.38, 0.85]),
    tracker.registerPart('si_piston_pin', pistonGroup, [0, 0.18, 1.35]),
    tracker.registerPart('si_conrod', conrodGroup, [0, -0.15, 1.8]),
    tracker.registerPart('si_crankshaft', crankGroup, [-1.4, -0.15, 0]),
  ];

  return {
    id: 'si_engine',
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
