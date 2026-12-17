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

export function buildLatheMachineModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'lathe_machine_model';

  const metalTex = createBrushedMetalTextures('#85909e', maxAnisotropy);
  tracker.tex(metalTex.map);
  tracker.tex(metalTex.bumpMap);

  const machineBodyMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x2a4052,
      roughness: 0.42,
      metalness: 0.24,
      clearcoat: 0.3,
    }),
  );
  const castIronMat = tracker.mat(
    createBrushedDarkMetalMaterial(metalTex.map, metalTex.bumpMap),
  );
  const steelMat = tracker.mat(createSteelShieldMaterial(metalTex.map, metalTex.bumpMap));
  const brassMat = tracker.mat(createGoldPinMaterial());
  const carbideMat = tracker.mat(createMattePlasticMaterial(0xf59e0b));
  const turnedMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      metalness: 0.94,
      roughness: 0.14,
      envMapIntensity: 1.3,
    }),
  );

  // 1. Heavy Bed with Dual Prismatic V-Guideways & Pedestal Feet
  const bedGroup = new THREE.Group();
  const chipPan = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(4.2, 0.14, 1.35)),
    machineBodyMat,
  );
  chipPan.position.set(0, 0.65, 0);
  bedGroup.add(chipPan);

  const pedGeo = tracker.geo(new THREE.BoxGeometry(0.75, 0.62, 1.15));
  for (const px of [-1.55, 1.55]) {
    const ped = new THREE.Mesh(pedGeo, machineBodyMat);
    ped.position.set(px, 0.31, 0);
    bedGroup.add(ped);
  }

  const bedFrame = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(3.85, 0.36, 0.88)),
    castIronMat,
  );
  bedFrame.position.set(0, 0.9, 0);
  bedGroup.add(bedFrame);

  // Precision hardened V-guideways on top of bed
  const wayGeo = tracker.geo(new THREE.BoxGeometry(3.85, 0.08, 0.14));
  for (const wz of [-0.28, 0.28]) {
    const way = new THREE.Mesh(wayGeo, steelMat);
    way.position.set(0, 1.11, wz);
    bedGroup.add(way);
  }
  root.add(bedGroup);

  // 2. Headstock with Gear Lever Controls
  const headstockGroup = new THREE.Group();
  const hsBody = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(1.05, 0.98, 0.96)),
    machineBodyMat,
  );
  hsBody.position.set(-1.38, 1.62, 0);
  headstockGroup.add(hsBody);

  // Gear selector dials & levers on front panel
  const dialGeo = tracker.geo(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 18));
  dialGeo.rotateX(Math.PI / 2);
  for (const [dx, dy] of [
    [-1.58, 1.72],
    [-1.22, 1.72],
    [-1.4, 1.44],
  ]) {
    const dial = new THREE.Mesh(dialGeo, brassMat);
    dial.position.set(dx, dy, 0.5);
    headstockGroup.add(dial);
  }
  const leverArm = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 10)),
    steelMat,
  );
  leverArm.position.set(-1.18, 1.78, 0.56);
  leverArm.rotation.z = -0.5;
  headstockGroup.add(leverArm);
  root.add(headstockGroup);

  // 3. Rotating 3-Jaw Self-Centering Chuck & Stepped Cylindrical Workpiece
  const chuckWpGroup = new THREE.Group();
  const chuckSpin = new THREE.Group();
  chuckSpin.position.set(-0.74, 1.56, 0);
  chuckWpGroup.add(chuckSpin);

  const chuckBodyGeo = tracker.geo(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 24));
  chuckBodyGeo.rotateZ(Math.PI / 2);
  chuckSpin.add(new THREE.Mesh(chuckBodyGeo, castIronMat));

  const jawGeo = tracker.geo(new THREE.BoxGeometry(0.14, 0.12, 0.09));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const jaw = new THREE.Mesh(jawGeo, steelMat);
    jaw.position.set(0.14, Math.sin(a) * 0.25, Math.cos(a) * 0.25);
    jaw.rotation.x = a;
    chuckSpin.add(jaw);
  }

  // Raw stock cylinder + dynamically expanding turned-down OD sleeve
  const rawStockGeo = tracker.geo(new THREE.CylinderGeometry(0.19, 0.19, 1.15, 24));
  rawStockGeo.rotateZ(Math.PI / 2);
  const rawStock = new THREE.Mesh(rawStockGeo, steelMat);
  rawStock.position.set(0.68, 0, 0);
  chuckSpin.add(rawStock);

  const turnedStockGeo = tracker.geo(new THREE.CylinderGeometry(0.155, 0.155, 1.15, 24));
  turnedStockGeo.rotateZ(Math.PI / 2);
  const turnedStock = new THREE.Mesh(turnedStockGeo, turnedMat);
  turnedStock.position.set(0.68, 0, 0);
  turnedStock.scale.set(1.02, 1.02, 1.02);
  chuckSpin.add(turnedStock);
  root.add(chuckWpGroup);

  // 4. Carriage (Apron + Saddle + Cross-Slide + Compound Rest) — slides along X bed
  const carriageGroup = new THREE.Group();
  const carriageSlide = new THREE.Group();
  carriageGroup.add(carriageSlide);

  const saddle = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.64, 0.12, 0.98)),
    castIronMat,
  );
  saddle.position.set(0.28, 1.2, 0);
  carriageSlide.add(saddle);

  const apron = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.58, 0.36, 0.16)),
    machineBodyMat,
  );
  apron.position.set(0.28, 0.98, 0.5);
  carriageSlide.add(apron);

  const crossSlide = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.38, 0.1, 0.72)),
    steelMat,
  );
  crossSlide.position.set(0.28, 1.31, 0.22);
  carriageSlide.add(crossSlide);

  const compound = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.26, 0.09, 0.42)),
    castIronMat,
  );
  compound.position.set(0.28, 1.4, 0.28);
  carriageSlide.add(compound);

  const handwheel = new THREE.Mesh(
    tracker.geo(new THREE.TorusGeometry(0.11, 0.018, 8, 18)),
    brassMat,
  );
  handwheel.position.set(0.14, 0.95, 0.62);
  carriageSlide.add(handwheel);
  root.add(carriageGroup);

  // 5. 4-Way Tool Post & Single-Point Carbide Cutting Tool (travels with carriage)
  const toolPostGroup = new THREE.Group();
  const toolSlide = new THREE.Group();
  toolPostGroup.add(toolSlide);

  const postBlock = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.22, 0.22, 0.22)),
    castIronMat,
  );
  postBlock.position.set(0.28, 1.54, 0.32);
  toolSlide.add(postBlock);

  const clampBolt = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10)),
    brassMat,
  );
  clampBolt.position.set(0.28, 1.69, 0.32);
  toolSlide.add(clampBolt);

  const toolShank = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.08, 0.07, 0.34)),
    steelMat,
  );
  toolShank.position.set(0.28, 1.54, 0.18);
  toolSlide.add(toolShank);

  // Carbide tip contacting workpiece outer diameter
  const tip = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.042, 0.1, 4)),
    carbideMat,
  );
  tip.position.set(0.24, 1.54, 0.02);
  tip.rotation.x = -Math.PI / 2;
  tip.rotation.y = Math.PI / 4;
  toolSlide.add(tip);

  // Curled turning chip particles flying off tool nose
  const CHIP_COUNT = 10;
  const chipGeo = tracker.geo(new THREE.TorusGeometry(0.032, 0.009, 6, 12, Math.PI * 1.5));
  const chipInstances = new THREE.InstancedMesh(chipGeo, turnedMat, CHIP_COUNT);
  chipInstances.frustumCulled = false;
  chipInstances.visible = false;
  toolSlide.add(chipInstances);
  root.add(toolPostGroup);

  // 6. Lead Screw & Feed Rod
  const leadscrewGroup = new THREE.Group();
  const screwGeo = tracker.geo(new THREE.CylinderGeometry(0.036, 0.036, 2.75, 14));
  screwGeo.rotateZ(Math.PI / 2);
  const leadScrew = new THREE.Mesh(screwGeo, brassMat);
  leadScrew.position.set(0.42, 0.98, 0.52);
  leadscrewGroup.add(leadScrew);

  const feedRod = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.026, 0.026, 2.75, 12)).rotateZ(Math.PI / 2),
    steelMat,
  );
  feedRod.position.set(0.42, 0.86, 0.52);
  leadscrewGroup.add(feedRod);
  root.add(leadscrewGroup);

  // 7. Tailstock with Handwheel & Live Center
  const tailstockGroup = new THREE.Group();
  const tsBase = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.68, 0.52, 0.68)),
    machineBodyMat,
  );
  tsBase.position.set(1.25, 1.4, 0);
  tailstockGroup.add(tsBase);

  const tsBarrel = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.11, 0.11, 0.52, 18)).rotateZ(Math.PI / 2),
    steelMat,
  );
  tsBarrel.position.set(0.95, 1.56, 0);
  tailstockGroup.add(tsBarrel);

  const liveCenter = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.08, 0.24, 18)).rotateZ(Math.PI / 2),
    brassMat,
  );
  liveCenter.position.set(0.62, 1.56, 0);
  tailstockGroup.add(liveCenter);

  const tsWheel = new THREE.Mesh(
    tracker.geo(new THREE.TorusGeometry(0.14, 0.022, 10, 20)),
    brassMat,
  );
  tsWheel.position.set(1.64, 1.56, 0);
  tsWheel.rotation.y = Math.PI / 2;
  tailstockGroup.add(tsWheel);
  root.add(tailstockGroup);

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
    // Continuous high-speed chuck + workpiece rotation
    chuckSpin.rotation.x += dt * 13;
    leadScrew.rotation.x += dt * 8;

    // Carriage feeds longitudinally from right (x=+0.15) toward chuck (x=-0.52) and returns
    const pass = (runTime * 0.32) % 1;
    const feedX = 0.18 - pass * 0.65;
    carriageSlide.position.x = feedX;
    toolSlide.position.x = feedX;
    handwheel.rotation.z = pass * Math.PI * 4;

    const cuttingActive = explodeProgress < 0.25;
    chipInstances.visible = cuttingActive;
    if (cuttingActive) {
      for (let i = 0; i < CHIP_COUNT; i++) {
        const u = (runTime * 2.4 + i / CHIP_COUNT) % 1;
        _dummy.position.set(
          0.22 + (Math.sin(i * 3.1) * 0.04) + u * 0.06,
          1.54 + Math.sin(u * Math.PI) * 0.16 - u * 0.45,
          0.04 + u * 0.35,
        );
        _dummy.rotation.set(u * 8, u * 5, i);
        _dummy.scale.setScalar(1 - u * 0.5);
        _dummy.updateMatrix();
        chipInstances.setMatrixAt(i, _dummy.matrix);
      }
      chipInstances.instanceMatrix.needsUpdate = true;
    }
  };

  root.position.y = 0.04;

  const parts = [
    tracker.registerPart('lathe_bed', bedGroup, [0, -0.35, 0]),
    tracker.registerPart('lathe_headstock', headstockGroup, [-0.95, 0.35, 0]),
    tracker.registerPart('lathe_chuck_workpiece', chuckWpGroup, [-0.25, 0.55, 0.65]),
    tracker.registerPart('lathe_carriage', carriageGroup, [0, 0.15, 0.95]),
    tracker.registerPart('lathe_toolpost', toolPostGroup, [0, 0.72, 0.95]),
    tracker.registerPart('lathe_leadscrew', leadscrewGroup, [0, -0.1, 1.1]),
    tracker.registerPart('lathe_tailstock', tailstockGroup, [0.95, 0.35, 0]),
  ];

  return {
    id: 'lathe',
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
