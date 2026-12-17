import * as THREE from 'three';
import { ModelResourceTracker } from '../builderUtils';
import {
  createBrushedDarkMetalMaterial,
  createGoldPinMaterial,
  createMattePlasticMaterial,
  createSteelShieldMaterial,
} from '../materials';
import {
  createBrushedMetalTextures,
  createProtractorScaleTexture,
} from '../textures';
import type { BuiltHardwareModel } from '../types';

// Half-taper angle alpha = 14 deg = tan^-1((D - d) / (2L))
const HALF_TAPER_ALPHA_RAD = (14 * Math.PI) / 180;

export function buildTaperTurningModel(maxAnisotropy: number): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'taper_turning_model';

  const metalTex = createBrushedMetalTextures('#85909e', maxAnisotropy);
  tracker.tex(metalTex.map);
  tracker.tex(metalTex.bumpMap);

  const protractorTex = tracker.tex(createProtractorScaleTexture(maxAnisotropy));

  const bodyMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1f3b4d,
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
  const taperBilletMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      metalness: 0.94,
      roughness: 0.14,
      envMapIntensity: 1.35,
    }),
  );
  const protractorMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: protractorTex,
      roughness: 0.35,
      metalness: 0.55,
    }),
  );

  // 1. Lathe Bed & Geared Headstock
  const bedHeadstockGroup = new THREE.Group();
  const pan = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(4.2, 0.14, 1.35)),
    bodyMat,
  );
  pan.position.set(0, 0.65, 0);
  bedHeadstockGroup.add(pan);

  const pedGeo = tracker.geo(new THREE.BoxGeometry(0.75, 0.62, 1.15));
  for (const px of [-1.55, 1.55]) {
    const ped = new THREE.Mesh(pedGeo, bodyMat);
    ped.position.set(px, 0.31, 0);
    bedHeadstockGroup.add(ped);
  }

  const bedFrame = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(3.85, 0.36, 0.88)),
    castIronMat,
  );
  bedFrame.position.set(0, 0.9, 0);
  bedHeadstockGroup.add(bedFrame);

  const wayGeo = tracker.geo(new THREE.BoxGeometry(3.85, 0.08, 0.14));
  for (const wz of [-0.28, 0.28]) {
    const way = new THREE.Mesh(wayGeo, steelMat);
    way.position.set(0, 1.11, wz);
    bedHeadstockGroup.add(way);
  }

  const hsBody = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(1.02, 0.96, 0.94)),
    bodyMat,
  );
  hsBody.position.set(-1.38, 1.61, 0);
  bedHeadstockGroup.add(hsBody);
  root.add(bedHeadstockGroup);

  // 2. 3-Jaw Chuck & Conical Tapered Workpiece (D -> d taper profile)
  const chuckWpGroup = new THREE.Group();
  const chuckSpin = new THREE.Group();
  chuckSpin.position.set(-0.74, 1.56, 0);
  chuckWpGroup.add(chuckSpin);

  const chuckBody = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 24)).rotateZ(Math.PI / 2),
    castIronMat,
  );
  chuckSpin.add(chuckBody);

  const jawGeo = tracker.geo(new THREE.BoxGeometry(0.14, 0.12, 0.09));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const jaw = new THREE.Mesh(jawGeo, steelMat);
    jaw.position.set(0.14, Math.sin(a) * 0.25, Math.cos(a) * 0.25);
    jaw.rotation.x = a;
    chuckSpin.add(jaw);
  }

  // Cylindrical shoulder near chuck + conical taper body narrowing toward tailstock (D=0.25 -> d=0.10)
  const shoulderGeo = tracker.geo(new THREE.CylinderGeometry(0.25, 0.25, 0.26, 24)).rotateZ(Math.PI / 2);
  const shoulder = new THREE.Mesh(shoulderGeo, steelMat);
  shoulder.position.set(0.25, 0, 0);
  chuckSpin.add(shoulder);

  // CylinderGeometry rotated -PI/2 around Z puts radiusTop at +X (small end d) and radiusBottom at -X (large end D)
  const coneGeo = tracker.geo(new THREE.CylinderGeometry(0.1, 0.25, 0.92, 28));
  coneGeo.rotateZ(-Math.PI / 2);
  const taperWorkpiece = new THREE.Mesh(coneGeo, taperBilletMat);
  taperWorkpiece.position.set(0.84, 0, 0);
  chuckSpin.add(taperWorkpiece);
  root.add(chuckWpGroup);

  // 3. Carriage & Cross-Slide Assembly
  const carriageGroup = new THREE.Group();
  const saddle = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.64, 0.12, 0.98)),
    castIronMat,
  );
  saddle.position.set(0.1, 1.2, 0);
  carriageGroup.add(saddle);

  const apron = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.58, 0.34, 0.16)),
    bodyMat,
  );
  apron.position.set(0.1, 0.98, 0.5);
  carriageGroup.add(apron);

  const crossSlide = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.42, 0.1, 0.78)),
    steelMat,
  );
  crossSlide.position.set(0.1, 1.31, 0.26);
  carriageGroup.add(crossSlide);
  root.add(carriageGroup);

  // 4. Swiveled Compound Rest (Angled at Half-Taper Angle alpha = 14 deg + Protractor Scale)
  const compoundGroup = new THREE.Group();
  const swivelBase = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.28, 0.3, 0.07, 28)),
    [castIronMat, protractorMat, castIronMat],
  );
  swivelBase.position.set(0.1, 1.39, 0.32);
  compoundGroup.add(swivelBase);

  // Upper angled compound slide aligned at half-taper angle alpha
  const angledSlidePivot = new THREE.Group();
  angledSlidePivot.position.set(0.1, 1.46, 0.32);
  angledSlidePivot.rotation.y = HALF_TAPER_ALPHA_RAD;
  compoundGroup.add(angledSlidePivot);

  const compoundRail = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.85, 0.09, 0.26)),
    steelMat,
  );
  angledSlidePivot.add(compoundRail);

  const compoundCrank = new THREE.Mesh(
    tracker.geo(new THREE.TorusGeometry(0.085, 0.015, 8, 16)),
    brassMat,
  );
  compoundCrank.position.set(0.48, 0, 0);
  compoundCrank.rotation.y = Math.PI / 2;
  angledSlidePivot.add(compoundCrank);
  root.add(compoundGroup);

  // 5. Single-Point Taper Cutting Tool (feeds smoothly along the angled compound slide axis)
  const toolGroup = new THREE.Group();
  const toolAngledPivot = new THREE.Group();
  toolAngledPivot.position.set(0.1, 1.54, 0.32);
  toolAngledPivot.rotation.y = HALF_TAPER_ALPHA_RAD;
  toolGroup.add(toolAngledPivot);

  const toolSlide = new THREE.Group();
  toolAngledPivot.add(toolSlide);

  const toolHolder = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.2, 0.18, 0.2)),
    castIronMat,
  );
  toolSlide.add(toolHolder);

  const toolShank = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.08, 0.06, 0.32)),
    steelMat,
  );
  toolShank.position.set(0, 0.02, -0.16);
  toolSlide.add(toolShank);

  const toolTip = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.04, 0.1, 4)),
    carbideMat,
  );
  toolTip.position.set(0, 0.02, -0.34);
  toolTip.rotation.x = -Math.PI / 2;
  toolTip.rotation.y = Math.PI / 4;
  toolSlide.add(toolTip);

  // Chip particles
  const CHIP_COUNT = 10;
  const chipGeo = tracker.geo(new THREE.TorusGeometry(0.03, 0.008, 6, 12, Math.PI * 1.4));
  const chipMesh = new THREE.InstancedMesh(chipGeo, taperBilletMat, CHIP_COUNT);
  chipMesh.frustumCulled = false;
  chipMesh.visible = false;
  toolSlide.add(chipMesh);
  root.add(toolGroup);

  // 6. Offset Tailstock (Set-Over Mechanism visibly shifted transversely on Z)
  const tailstockGroup = new THREE.Group();
  const tsSubBase = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.68, 0.16, 0.72)),
    castIronMat,
  );
  tsSubBase.position.set(1.32, 1.22, 0);
  tailstockGroup.add(tsSubBase);

  // Set-over upper tailstock body displaced slightly along +Z to illustrate set-over offset S
  const tsUpper = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.62, 0.42, 0.6)),
    bodyMat,
  );
  tsUpper.position.set(1.32, 1.5, 0.1);
  tailstockGroup.add(tsUpper);

  const tsQuill = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.1, 0.1, 0.46, 18)).rotateZ(Math.PI / 2),
    steelMat,
  );
  tsQuill.position.set(1.0, 1.56, 0.1);
  tailstockGroup.add(tsQuill);

  const tsCenter = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.075, 0.22, 18)).rotateZ(Math.PI / 2),
    brassMat,
  );
  tsCenter.position.set(0.68, 1.56, 0.1);
  tailstockGroup.add(tsCenter);

  const setOverScrew = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 12)).rotateX(Math.PI / 2),
    brassMat,
  );
  setOverScrew.position.set(1.32, 1.26, 0.44);
  tailstockGroup.add(setOverScrew);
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
      chipMesh.visible = false;
      return;
    }

    runTime += dt;
    chuckSpin.rotation.x += dt * 13;

    // Smooth angled pass along local +X -> -X of the compound slide (angled at alpha)
    const pass = (runTime * 0.34) % 1;
    const slideX = 0.38 - pass * 0.72;
    toolSlide.position.set(slideX, 0, -0.05);
    compoundCrank.rotation.x = pass * Math.PI * 5;

    const cuttingActive = explodeProgress < 0.25;
    chipMesh.visible = cuttingActive;
    if (cuttingActive) {
      for (let i = 0; i < CHIP_COUNT; i++) {
        const u = (runTime * 2.5 + i / CHIP_COUNT) % 1;
        _dummy.position.set(
          Math.sin(i * 2.7) * 0.04,
          0.02 + Math.sin(u * Math.PI) * 0.15 - u * 0.4,
          -0.34 + u * 0.3,
        );
        _dummy.rotation.set(u * 7, i, u * 5);
        _dummy.scale.setScalar(1 - u * 0.5);
        _dummy.updateMatrix();
        chipMesh.setMatrixAt(i, _dummy.matrix);
      }
      chipMesh.instanceMatrix.needsUpdate = true;
    }
  };

  root.position.y = 0.04;

  const parts = [
    tracker.registerPart('taper_bed_headstock', bedHeadstockGroup, [-0.55, -0.3, 0]),
    tracker.registerPart('taper_chuck_workpiece', chuckWpGroup, [-0.25, 0.58, 0.55]),
    tracker.registerPart('taper_carriage', carriageGroup, [0, 0.05, 0.85]),
    tracker.registerPart('taper_compound_rest', compoundGroup, [0, 0.45, 0.9]),
    tracker.registerPart('taper_tool', toolGroup, [0, 0.88, 0.9]),
    tracker.registerPart('taper_tailstock', tailstockGroup, [0.95, 0.32, 0.25]),
  ];

  return {
    id: 'taper_turning',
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
