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

export function buildMillingMachineModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'milling_machine_model';

  const metalTex = createBrushedMetalTextures('#7a8594', maxAnisotropy);
  tracker.tex(metalTex.map);
  tracker.tex(metalTex.bumpMap);

  const enamelMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.25,
      clearcoat: 0.3,
    }),
  );
  const castIronMat = tracker.mat(
    createBrushedDarkMetalMaterial(metalTex.map, metalTex.bumpMap),
  );
  const steelMat = tracker.mat(createSteelShieldMaterial(metalTex.map, metalTex.bumpMap));
  const brassMat = tracker.mat(createGoldPinMaterial());
  const billetMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      metalness: 0.85,
      roughness: 0.28,
    }),
  );
  const machinedSlotMat = tracker.mat(createMattePlasticMaterial(0x0ea5e9));

  // 1. Heavy Cast-Iron Base & Vertical Column
  const baseColumnGroup = new THREE.Group();
  const basePlate = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(2.1, 0.28, 2.3)),
    enamelMat,
  );
  basePlate.position.set(0, 0.14, -0.1);
  baseColumnGroup.add(basePlate);

  const column = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.95, 2.75, 1.05)),
    enamelMat,
  );
  column.position.set(0, 1.65, -0.68);
  baseColumnGroup.add(column);

  // Vertical dovetail guideway plate on front of column
  const ways = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.68, 2.15, 0.1)),
    steelMat,
  );
  ways.position.set(0, 1.4, -0.14);
  baseColumnGroup.add(ways);
  root.add(baseColumnGroup);

  // 2. Knee & Vertical Elevating Screw (Z-axis elevation)
  const kneeGroup = new THREE.Group();
  const kneeBody = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.86, 0.65, 1.15)),
    enamelMat,
  );
  kneeBody.position.set(0, 1.25, 0.45);
  kneeGroup.add(kneeBody);

  const elevScrew = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.085, 0.085, 0.9, 16)),
    steelMat,
  );
  elevScrew.position.set(0, 0.65, 0.45);
  kneeGroup.add(elevScrew);
  root.add(kneeGroup);

  // 3. Cross-Slide Saddle (Y-axis feed)
  const saddleGroup = new THREE.Group();
  const saddle = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(1.15, 0.18, 0.85)),
    castIronMat,
  );
  saddle.position.set(0, 1.65, 0.45);
  saddleGroup.add(saddle);
  root.add(saddleGroup);

  // 4. T-Slot Worktable, Precision Vise & Billet Workpiece (feeds along X-axis during milling)
  const tableViseGroup = new THREE.Group();
  const tableSlide = new THREE.Group();
  tableViseGroup.add(tableSlide);

  const worktable = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(2.55, 0.18, 0.72)),
    steelMat,
  );
  worktable.position.set(0, 1.82, 0.45);
  tableSlide.add(worktable);

  // Machined T-slots across table top
  const tSlotGeo = tracker.geo(new THREE.BoxGeometry(2.52, 0.02, 0.04));
  for (const tz of [0.26, 0.45, 0.64]) {
    const slot = new THREE.Mesh(tSlotGeo, castIronMat);
    slot.position.set(0, 1.915, tz);
    tableSlide.add(slot);
  }

  // Machine vise + clamped metal billet + progressive machined channel groove
  const viseBase = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.75, 0.14, 0.56)),
    castIronMat,
  );
  viseBase.position.set(0, 1.98, 0.45);
  tableSlide.add(viseBase);

  const jawGeo = tracker.geo(new THREE.BoxGeometry(0.72, 0.18, 0.1));
  const fixedJaw = new THREE.Mesh(jawGeo, steelMat);
  fixedJaw.position.set(0, 2.12, 0.24);
  const movableJaw = new THREE.Mesh(jawGeo, steelMat);
  movableJaw.position.set(0, 2.12, 0.66);
  tableSlide.add(fixedJaw, movableJaw);

  const workpiece = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.95, 0.22, 0.3)),
    billetMat,
  );
  workpiece.position.set(0, 2.16, 0.45);
  tableSlide.add(workpiece);

  // Progressive machined slot highlight strip on top of workpiece
  const grooveMesh = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.95, 0.03, 0.14)),
    machinedSlotMat,
  );
  grooveMesh.position.set(0, 2.265, 0.45);
  grooveMesh.scale.x = 0.05;
  tableSlide.add(grooveMesh);
  root.add(tableViseGroup);

  // 5. Overarm Ram & Vertical Spindle Head
  const headGroup = new THREE.Group();
  const ram = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.68, 0.36, 1.65)),
    enamelMat,
  );
  ram.position.set(0, 3.05, -0.15);
  headGroup.add(ram);

  const spindleHousing = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.26, 0.24, 0.62, 24)),
    castIronMat,
  );
  spindleHousing.position.set(0, 2.86, 0.45);
  headGroup.add(spindleHousing);

  const quill = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.14, 0.14, 0.28, 20)),
    steelMat,
  );
  quill.position.set(0, 2.48, 0.45);
  headGroup.add(quill);
  root.add(headGroup);

  // 6. Rotating Multi-Tooth Helical Milling Cutter + Metallic Chip Particles
  const cutterGroup = new THREE.Group();
  const cutterSpin = new THREE.Group();
  cutterSpin.position.set(0, 2.3, 0.45);
  cutterGroup.add(cutterSpin);

  const cutterBody = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.11, 0.11, 0.32, 16)),
    brassMat,
  );
  cutterSpin.add(cutterBody);

  // 6 cutting flutes around perimeter
  const fluteGeo = tracker.geo(new THREE.BoxGeometry(0.035, 0.26, 0.05));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const flute = new THREE.Mesh(fluteGeo, steelMat);
    flute.position.set(Math.cos(a) * 0.11, -0.02, Math.sin(a) * 0.11);
    flute.rotation.y = -a;
    flute.rotation.x = 0.22;
    cutterSpin.add(flute);
  }

  // Chip particles flying from cutter-workpiece contact
  const CHIP_COUNT = 12;
  const chipGeo = tracker.geo(new THREE.BoxGeometry(0.035, 0.02, 0.05));
  const chipMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.9,
      roughness: 0.22,
    }),
  );
  const chipInstances = new THREE.InstancedMesh(chipGeo, chipMat, CHIP_COUNT);
  chipInstances.frustumCulled = false;
  chipInstances.visible = false;
  cutterGroup.add(chipInstances);
  root.add(cutterGroup);

  // 7. 3-Axis Feed Handwheels & Dials
  const handwheelsGroup = new THREE.Group();
  const hwRimGeo = tracker.geo(new THREE.TorusGeometry(0.14, 0.022, 10, 22));
  const hwHubGeo = tracker.geo(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 12));

  // X-axis table feed handwheel
  const hwX = new THREE.Group();
  hwX.position.set(1.38, 1.82, 0.45);
  hwX.rotation.y = Math.PI / 2;
  const rimX = new THREE.Mesh(hwRimGeo, brassMat);
  const hubX = new THREE.Mesh(hwHubGeo, steelMat);
  hubX.rotation.x = Math.PI / 2;
  hwX.add(rimX, hubX);

  // Y-axis cross-feed handwheel
  const hwY = new THREE.Group();
  hwY.position.set(0, 1.65, 1.02);
  const rimY = new THREE.Mesh(hwRimGeo, brassMat);
  const hubY = new THREE.Mesh(hwHubGeo, steelMat);
  hubY.rotation.x = Math.PI / 2;
  hwY.add(rimY, hubY);

  // Z-axis knee crank
  const hwZ = new THREE.Group();
  hwZ.position.set(-0.52, 1.25, 0.45);
  hwZ.rotation.y = Math.PI / 2;
  const rimZ = new THREE.Mesh(hwRimGeo, brassMat);
  const hubZ = new THREE.Mesh(hwHubGeo, steelMat);
  hubZ.rotation.x = Math.PI / 2;
  hwZ.add(rimZ, hubZ);

  handwheelsGroup.add(hwX, hwY, hwZ);
  root.add(handwheelsGroup);

  const _dummy = new THREE.Object3D();
  let runTime = 0;

  const onAnimateFrame = (
    dt: number,
    _elapsed: number,
    explodeProgress: number,
    playing: boolean,
  ): undefined => {
    if (!playing) {
      chipInstances.visible = false;
      return;
    }

    runTime += dt;
    // Continuous high-speed cutter rotation
    cutterSpin.rotation.y += dt * 16;

    // Longitudinal table X-feed sweep (-0.42 .. +0.42)
    const feedCycle = (runTime * 0.35) % 2;
    const xProgress = feedCycle <= 1 ? feedCycle : 2 - feedCycle;
    const tableX = (xProgress - 0.5) * 0.82;
    tableSlide.position.x = tableX;
    hwX.rotation.x = xProgress * Math.PI * 4;

    // Show progressive machined slot across the workpiece
    grooveMesh.scale.x = Math.max(0.06, Math.min(1, xProgress * 1.1));
    grooveMesh.position.x = -0.475 * (1 - grooveMesh.scale.x);

    // Chip ejection while assembled and feeding forward
    const cuttingActive = explodeProgress < 0.25;
    chipInstances.visible = cuttingActive;
    if (cuttingActive) {
      for (let i = 0; i < CHIP_COUNT; i++) {
        const p = (runTime * 2.2 + i / CHIP_COUNT) % 1;
        const angle = (i / CHIP_COUNT) * Math.PI * 2 + runTime * 4;
        const rad = 0.12 + p * 0.48;
        _dummy.position.set(
          Math.cos(angle) * rad,
          2.26 + Math.sin(p * Math.PI) * 0.22 - p * 0.35,
          0.45 + Math.sin(angle) * rad,
        );
        _dummy.rotation.set(p * 6, angle, p * 4);
        _dummy.scale.setScalar(1 - p * 0.55);
        _dummy.updateMatrix();
        chipInstances.setMatrixAt(i, _dummy.matrix);
      }
      chipInstances.instanceMatrix.needsUpdate = true;
    }
  };

  root.position.y = 0.04;

  const parts = [
    tracker.registerPart('mill_base_column', baseColumnGroup, [0, 0, -0.45]),
    tracker.registerPart('mill_knee', kneeGroup, [0, -0.25, 0.55]),
    tracker.registerPart('mill_saddle', saddleGroup, [0, 0.05, 0.85]),
    tracker.registerPart('mill_table_vise', tableViseGroup, [0, 0.28, 1.25]),
    tracker.registerPart('mill_head', headGroup, [0, 0.72, 0]),
    tracker.registerPart('mill_cutter', cutterGroup, [0, 0.35, 0.65]),
    tracker.registerPart('mill_handwheels', handwheelsGroup, [0.55, 0.1, 0.45]),
  ];

  return {
    id: 'milling',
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
