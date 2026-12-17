import * as THREE from 'three';
import { ModelResourceTracker } from '../builderUtils';
import {
  createBrushedDarkMetalMaterial,
  createGoldPinMaterial,
  createMattePlasticMaterial,
  createSteelShieldMaterial,
} from '../materials';
import { createBrushedMetalTextures } from '../textures';
import type { BuiltHardwareModel } from '../types';

function createHelicalFluteCurve(
  radius: number,
  length: number,
  turns: number,
  phaseOffset: number,
): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const steps = turns * 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2 + phaseOffset;
    pts.push(
      new THREE.Vector3(
        Math.cos(angle) * radius,
        -t * length,
        Math.sin(angle) * radius,
      ),
    );
  }
  return new THREE.CatmullRomCurve3(pts);
}

export function buildDrillingMachineModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'drilling_machine_model';

  const metalTex = createBrushedMetalTextures('#7a8695', maxAnisotropy);
  tracker.tex(metalTex.map);
  tracker.tex(metalTex.bumpMap);

  const housingMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1e3a5f,
      roughness: 0.4,
      metalness: 0.25,
      clearcoat: 0.35,
    }),
  );
  const castIronMat = tracker.mat(
    createBrushedDarkMetalMaterial(metalTex.map, metalTex.bumpMap),
  );
  const steelMat = tracker.mat(createSteelShieldMaterial(metalTex.map, metalTex.bumpMap));
  const brassMat = tracker.mat(createGoldPinMaterial());
  const blockMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      metalness: 0.8,
      roughness: 0.32,
    }),
  );
  const holeMat = tracker.mat(createMattePlasticMaterial(0x0f172a));

  // 1. Cast-Iron Base Plate
  const baseGroup = new THREE.Group();
  const basePlate = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(1.75, 0.22, 2.05)),
    castIronMat,
  );
  basePlate.position.set(0, 0.11, 0);
  baseGroup.add(basePlate);

  const flange = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.32, 0.36, 0.12, 22)),
    castIronMat,
  );
  flange.position.set(0, 0.26, -0.58);
  baseGroup.add(flange);
  root.add(baseGroup);

  // 2. Vertical Cylindrical Pillar Column
  const columnGroup = new THREE.Group();
  const column = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.18, 0.18, 2.95, 24)),
    steelMat,
  );
  column.position.set(0, 1.72, -0.58);
  columnGroup.add(column);
  root.add(columnGroup);

  // 3. Adjustable Worktable & Clamped Workpiece
  const tableGroup = new THREE.Group();
  const tableBracket = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.24, 0.24, 0.26, 20)),
    castIronMat,
  );
  tableBracket.position.set(0, 1.32, -0.58);
  tableGroup.add(tableBracket);

  const tableArm = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.34, 0.16, 0.85)),
    castIronMat,
  );
  tableArm.position.set(0, 1.32, -0.15);
  tableGroup.add(tableArm);

  const tablePlate = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(1.35, 0.14, 1.25)),
    steelMat,
  );
  tablePlate.position.set(0, 1.44, 0.35);
  tableGroup.add(tablePlate);

  const workpiece = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.75, 0.26, 0.65)),
    blockMat,
  );
  workpiece.position.set(0, 1.64, 0.35);
  tableGroup.add(workpiece);

  // Clamps holding workpiece
  const clampGeo = tracker.geo(new THREE.BoxGeometry(0.14, 0.08, 0.36));
  for (const cx of [-0.42, 0.42]) {
    const clamp = new THREE.Mesh(clampGeo, brassMat);
    clamp.position.set(cx, 1.68, 0.35);
    tableGroup.add(clamp);
  }

  // Drilled hole preview ring on workpiece top
  const boreHole = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 18)),
    holeMat,
  );
  boreHole.position.set(0, 1.775, 0.35);
  boreHole.scale.setScalar(0.1);
  tableGroup.add(boreHole);
  root.add(tableGroup);

  // 4. Drill Head & Belt/Gear Drive Housing
  const headGroup = new THREE.Group();
  const headBody = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.68, 0.52, 1.55)),
    housingMat,
  );
  headBody.position.set(0, 3.05, -0.15);
  headGroup.add(headBody);

  const motorBody = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 20)),
    castIronMat,
  );
  motorBody.position.set(0, 3.12, -1.02);
  headGroup.add(motorBody);

  const beltCover = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.74, 0.24, 1.75)),
    housingMat,
  );
  beltCover.position.set(0, 3.42, -0.25);
  headGroup.add(beltCover);
  root.add(headGroup);

  // 5. Quill Spindle & 3-Jaw Keyed Chuck (translates downward on Z-feed)
  const spindleChuckGroup = new THREE.Group();
  const spindleFeed = new THREE.Group();
  spindleChuckGroup.add(spindleFeed);

  const quillSleeve = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.14, 0.14, 0.56, 20)),
    steelMat,
  );
  quillSleeve.position.set(0, 2.66, 0.35);
  spindleFeed.add(quillSleeve);

  const chuckSpin = new THREE.Group();
  chuckSpin.position.set(0, 2.28, 0.35);
  spindleFeed.add(chuckSpin);

  const chuckBody = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.17, 0.15, 0.28, 20)),
    castIronMat,
  );
  chuckSpin.add(chuckBody);

  const chuckCollar = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 16)),
    brassMat,
  );
  chuckCollar.position.set(0, 0.06, 0);
  chuckSpin.add(chuckCollar);
  root.add(spindleChuckGroup);

  // 6. Helical Fluted Twist Drill Bit + Swarf Chips
  const drillBitGroup = new THREE.Group();
  const drillBitFeed = new THREE.Group();
  drillBitGroup.add(drillBitFeed);

  const drillBitSpin = new THREE.Group();
  drillBitSpin.position.set(0, 2.14, 0.35);
  drillBitFeed.add(drillBitSpin);

  const shank = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.065, 0.065, 0.45, 16)),
    steelMat,
  );
  shank.position.set(0, -0.22, 0);
  drillBitSpin.add(shank);

  // Dual helical flutes spiraling down the drill bit
  for (const phase of [0, Math.PI]) {
    const fluteGeo = tracker.geo(
      new THREE.TubeGeometry(createHelicalFluteCurve(0.068, 0.38, 2.5, phase), 36, 0.018, 8, false),
    );
    const flute = new THREE.Mesh(fluteGeo, brassMat);
    flute.position.set(0, -0.06, 0);
    drillBitSpin.add(flute);
  }

  const tip = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.068, 0.1, 16)),
    steelMat,
  );
  tip.position.set(0, -0.49, 0);
  tip.rotation.x = Math.PI;
  drillBitSpin.add(tip);

  // Helical swarf chip ejections
  const SWARF_COUNT = 10;
  const swarfGeo = tracker.geo(new THREE.TorusGeometry(0.032, 0.01, 6, 12, Math.PI * 1.4));
  const swarfMat = tracker.mat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.25 }),
  );
  const swarfMesh = new THREE.InstancedMesh(swarfGeo, swarfMat, SWARF_COUNT);
  swarfMesh.frustumCulled = false;
  swarfMesh.visible = false;
  drillBitGroup.add(swarfMesh);
  root.add(drillBitGroup);

  // 7. 3-Spoke Quill Feed Lever Handle (rotates synchronously with quill downward stroke)
  const leverGroup = new THREE.Group();
  const leverPivot = new THREE.Group();
  leverPivot.position.set(0.38, 2.95, 0.35);
  leverGroup.add(leverPivot);

  const hub = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 16)),
    castIronMat,
  );
  hub.rotation.z = Math.PI / 2;
  leverPivot.add(hub);

  const spokeGeo = tracker.geo(new THREE.CylinderGeometry(0.022, 0.022, 0.44, 10));
  const knobGeo = tracker.geo(new THREE.SphereGeometry(0.045, 12, 10));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arm = new THREE.Group();
    arm.rotation.x = a;
    const spoke = new THREE.Mesh(spokeGeo, steelMat);
    spoke.position.set(0.04, 0.22, 0);
    const knob = new THREE.Mesh(knobGeo, brassMat);
    knob.position.set(0.04, 0.45, 0);
    arm.add(spoke, knob);
    leverPivot.add(arm);
  }
  root.add(leverGroup);

  const _dummy = new THREE.Object3D();
  let runTime = 0;

  const onAnimateFrame = (
    dt: number,
    _elapsed: number,
    explodeProgress: number,
    playing: boolean,
  ): undefined => {
    if (!playing) {
      swarfMesh.visible = false;
      return;
    }

    runTime += dt;
    // Continuous spindle + twist drill rotation
    chuckSpin.rotation.y += dt * 15;
    drillBitSpin.rotation.y += dt * 15;

    // Smooth vertical quill feed stroke (0 -> -0.26 -> 0)
    const cycle = (runTime * 0.42) % 2;
    const feedDown = cycle <= 1 ? Math.sin((cycle * Math.PI) / 2) : Math.cos(((cycle - 1) * Math.PI) / 2);
    const zOffset = -feedDown * 0.24;

    spindleFeed.position.y = zOffset;
    drillBitFeed.position.y = zOffset;
    leverPivot.rotation.x = -feedDown * 1.1;

    // Expand hole bore preview when drill engages workpiece
    const holeScale = Math.max(0.15, Math.min(1, feedDown * 1.25));
    boreHole.scale.set(holeScale, 1, holeScale);

    const cuttingActive = explodeProgress < 0.25 && feedDown > 0.35;
    swarfMesh.visible = cuttingActive;
    if (cuttingActive) {
      for (let i = 0; i < SWARF_COUNT; i++) {
        const u = (runTime * 1.9 + i / SWARF_COUNT) % 1;
        const angle = (i / SWARF_COUNT) * Math.PI * 2 + runTime * 8;
        const r = 0.08 + u * 0.26;
        _dummy.position.set(
          Math.cos(angle) * r,
          1.78 + u * 0.22,
          0.35 + Math.sin(angle) * r,
        );
        _dummy.rotation.set(u * 5, angle, u * 4);
        _dummy.scale.setScalar(1 - u * 0.45);
        _dummy.updateMatrix();
        swarfMesh.setMatrixAt(i, _dummy.matrix);
      }
      swarfMesh.instanceMatrix.needsUpdate = true;
    }
  };

  root.position.y = 0.04;

  const parts = [
    tracker.registerPart('drill_base', baseGroup, [0, -0.25, 0]),
    tracker.registerPart('drill_column', columnGroup, [0, 0, -0.75]),
    tracker.registerPart('drill_table', tableGroup, [0, -0.15, 0.95]),
    tracker.registerPart('drill_head', headGroup, [0, 0.75, 0]),
    tracker.registerPart('drill_spindle_chuck', spindleChuckGroup, [0, 0.25, 0.55]),
    tracker.registerPart('drill_bit', drillBitGroup, [0, -0.35, 0.55]),
    tracker.registerPart('drill_feed_lever', leverGroup, [0.95, 0.35, 0.3]),
  ];

  return {
    id: 'drilling',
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
