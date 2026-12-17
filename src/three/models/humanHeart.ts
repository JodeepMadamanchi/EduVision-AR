import * as THREE from 'three';
import { ModelResourceTracker } from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

export function buildHumanHeartModel(): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'human_heart_model';

  // Inner anatomical group tilted leftward like a real human heart in the mediastinum
  const heartCore = new THREE.Group();
  heartCore.rotation.z = 0.22;
  root.add(heartCore);

  // Calibrated biological tissue materials: oxygenated crimson vs deoxygenated blue-purple
  const oxyAtriumMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd12c38,
      roughness: 0.4,
      metalness: 0.04,
      clearcoat: 0.35,
      clearcoatRoughness: 0.28,
    }),
  );
  const oxyVentricleInnerMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x991b1b,
      roughness: 0.48,
      metalness: 0.04,
      clearcoat: 0.25,
    }),
  );
  const oxyVentricleWallMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe11d48,
      transparent: true,
      opacity: 0.34,
      roughness: 0.3,
      metalness: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const deoxyAtriumMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x3b5bdb,
      roughness: 0.42,
      metalness: 0.04,
      clearcoat: 0.3,
    }),
  );
  const deoxyVentricleInnerMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1e3a8a,
      roughness: 0.48,
      metalness: 0.04,
      clearcoat: 0.25,
    }),
  );
  const deoxyVentricleWallMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.3,
      roughness: 0.32,
      metalness: 0.04,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const valveMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xfef3c7,
      roughness: 0.36,
      metalness: 0.03,
      clearcoat: 0.4,
      side: THREE.DoubleSide,
    }),
  );
  const septumMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x9d174d,
      roughness: 0.52,
      metalness: 0.03,
    }),
  );
  const aortaMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      roughness: 0.36,
      metalness: 0.05,
      clearcoat: 0.38,
    }),
  );
  const pulmonaryMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x4361ee,
      roughness: 0.4,
      metalness: 0.04,
      clearcoat: 0.3,
    }),
  );
  const pulVeinMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe11d48,
      roughness: 0.38,
      metalness: 0.04,
      clearcoat: 0.32,
    }),
  );
  const venaCavaMat = tracker.mat(
    new THREE.MeshPhysicalMaterial({
      color: 0x2541b2,
      roughness: 0.44,
      metalness: 0.04,
    }),
  );
  const nodeMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    }),
  );

  // 1. Superior & Inferior Vena Cava
  const venaCavaGroup = new THREE.Group();
  const svc = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.16, 0.17, 0.9, 18)),
    venaCavaMat,
  );
  svc.position.set(-0.62, 1.15, -0.1);
  venaCavaGroup.add(svc);

  const ivc = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.17, 0.18, 0.72, 18)),
    venaCavaMat,
  );
  ivc.position.set(-0.62, -0.25, -0.2);
  venaCavaGroup.add(ivc);
  heartCore.add(venaCavaGroup);

  // 2. Right Atrium (deoxygenated receiving chamber)
  const rightAtriumGroup = new THREE.Group();
  const raOuterGeo = tracker.geo(new THREE.SphereGeometry(0.54, 24, 20));
  raOuterGeo.scale(1.0, 0.92, 0.88);
  const raOuter = new THREE.Mesh(raOuterGeo, deoxyVentricleWallMat);
  raOuter.position.set(-0.56, 0.5, 0.12);
  raOuter.renderOrder = 2;
  rightAtriumGroup.add(raOuter);

  const raCavityGeo = tracker.geo(new THREE.SphereGeometry(0.4, 20, 16));
  raCavityGeo.scale(0.95, 0.88, 0.82);
  const raCavity = new THREE.Mesh(raCavityGeo, deoxyAtriumMat);
  raCavity.position.set(-0.56, 0.5, 0.12);
  rightAtriumGroup.add(raCavity);

  const aurGeo = tracker.geo(new THREE.SphereGeometry(0.2, 16, 14));
  aurGeo.scale(1.2, 0.75, 0.85);
  const aur = new THREE.Mesh(aurGeo, deoxyAtriumMat);
  aur.position.set(-0.82, 0.68, 0.36);
  rightAtriumGroup.add(aur);
  heartCore.add(rightAtriumGroup);

  // 3. Tricuspid Valve (3 cusps at Right AV orifice)
  const tricuspidGroup = new THREE.Group();
  const triRing = new THREE.Mesh(
    tracker.geo(new THREE.TorusGeometry(0.22, 0.025, 10, 22)),
    valveMat,
  );
  triRing.rotation.x = Math.PI / 2;
  triRing.position.set(-0.48, 0.06, 0.16);
  tricuspidGroup.add(triRing);

  const cuspGeo = tracker.geo(new THREE.ConeGeometry(0.11, 0.18, 12));
  const triFlaps: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const flap = new THREE.Mesh(cuspGeo, valveMat);
    flap.position.set(-0.48 + Math.cos(a) * 0.12, -0.02, 0.16 + Math.sin(a) * 0.12);
    flap.rotation.z = Math.PI;
    flap.rotation.y = a;
    tricuspidGroup.add(flap);
    triFlaps.push(flap);
  }
  heartCore.add(tricuspidGroup);

  // 4. Right Ventricle (thinner muscular wall + cutaway outer wall)
  const rightVentricleGroup = new THREE.Group();
  const rvShellGeo = tracker.geo(new THREE.SphereGeometry(0.64, 26, 22));
  rvShellGeo.scale(0.95, 1.32, 0.86);
  const rvShell = new THREE.Mesh(rvShellGeo, deoxyVentricleWallMat);
  rvShell.position.set(-0.4, -0.45, 0.18);
  rvShell.rotation.z = 0.24;
  rvShell.renderOrder = 2;
  rightVentricleGroup.add(rvShell);

  const rvCoreGeo = tracker.geo(new THREE.SphereGeometry(0.51, 22, 18));
  rvCoreGeo.scale(0.9, 1.24, 0.78);
  const rvCore = new THREE.Mesh(rvCoreGeo, deoxyVentricleInnerMat);
  rvCore.position.set(-0.4, -0.45, 0.18);
  rvCore.rotation.z = 0.24;
  rightVentricleGroup.add(rvCore);
  heartCore.add(rightVentricleGroup);

  // 5. Pulmonary Semilunar Valve (3 pocket cusps)
  const pulValveGroup = new THREE.Group();
  const pulRing = new THREE.Mesh(
    tracker.geo(new THREE.TorusGeometry(0.16, 0.022, 10, 20)),
    valveMat,
  );
  pulRing.rotation.x = Math.PI / 2;
  pulRing.position.set(-0.2, 0.25, 0.36);
  pulValveGroup.add(pulRing);
  const semiCuspGeo = tracker.geo(new THREE.SphereGeometry(0.08, 12, 10, 0, Math.PI));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const pocket = new THREE.Mesh(semiCuspGeo, valveMat);
    pocket.position.set(-0.2 + Math.cos(a) * 0.08, 0.28, 0.36 + Math.sin(a) * 0.08);
    pocket.rotation.y = a;
    pulValveGroup.add(pocket);
  }
  heartCore.add(pulValveGroup);

  // 6. Pulmonary Trunk & Bifurcated Left/Right Pulmonary Arteries
  const pulmonaryGroup = new THREE.Group();
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.2, 0.26, 0.36),
    new THREE.Vector3(-0.16, 0.85, 0.32),
    new THREE.Vector3(-0.08, 1.12, 0.14),
  ]);
  pulmonaryGroup.add(
    new THREE.Mesh(tracker.geo(new THREE.TubeGeometry(trunkCurve, 22, 0.16, 16, false)), pulmonaryMat),
  );
  const leftPulmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 1.12, 0.14),
    new THREE.Vector3(0.36, 1.16, 0.06),
    new THREE.Vector3(0.92, 1.06, -0.05),
  ]);
  const rightPulmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 1.12, 0.14),
    new THREE.Vector3(-0.56, 1.1, 0.06),
    new THREE.Vector3(-0.98, 1.02, -0.05),
  ]);
  pulmonaryGroup.add(
    new THREE.Mesh(tracker.geo(new THREE.TubeGeometry(leftPulmCurve, 18, 0.11, 14, false)), pulmonaryMat),
    new THREE.Mesh(tracker.geo(new THREE.TubeGeometry(rightPulmCurve, 18, 0.11, 14, false)), pulmonaryMat),
  );
  heartCore.add(pulmonaryGroup);

  // 7. Four Pulmonary Veins returning oxygenated blood
  const pulVeinsGroup = new THREE.Group();
  const pvGeo = tracker.geo(new THREE.CylinderGeometry(0.08, 0.09, 0.42, 14));
  pvGeo.rotateZ(Math.PI / 2);
  for (const [vx, vy, vz] of [
    [0.98, 0.68, -0.26],
    [0.98, 0.44, -0.18],
    [0.86, 0.66, -0.44],
    [0.86, 0.42, -0.38],
  ]) {
    const pv = new THREE.Mesh(pvGeo, pulVeinMat);
    pv.position.set(vx, vy, vz);
    pulVeinsGroup.add(pv);
  }
  heartCore.add(pulVeinsGroup);

  // 8. Left Atrium (oxygenated receiving chamber)
  const leftAtriumGroup = new THREE.Group();
  const laOuterGeo = tracker.geo(new THREE.SphereGeometry(0.52, 24, 20));
  laOuterGeo.scale(1.04, 0.88, 0.86);
  const laOuter = new THREE.Mesh(laOuterGeo, oxyVentricleWallMat);
  laOuter.position.set(0.46, 0.54, -0.18);
  laOuter.renderOrder = 2;
  leftAtriumGroup.add(laOuter);

  const laCavityGeo = tracker.geo(new THREE.SphereGeometry(0.38, 20, 16));
  laCavityGeo.scale(0.98, 0.82, 0.8);
  const laCavity = new THREE.Mesh(laCavityGeo, oxyAtriumMat);
  laCavity.position.set(0.46, 0.54, -0.18);
  leftAtriumGroup.add(laCavity);
  heartCore.add(leftAtriumGroup);

  // 9. Bicuspid (Mitral) Valve (2 distinct flaps)
  const bicuspidGroup = new THREE.Group();
  const biRing = new THREE.Mesh(
    tracker.geo(new THREE.TorusGeometry(0.21, 0.025, 10, 22)),
    valveMat,
  );
  biRing.rotation.x = Math.PI / 2;
  biRing.position.set(0.42, 0.08, -0.1);
  bicuspidGroup.add(biRing);

  const biFlapGeo = tracker.geo(new THREE.ConeGeometry(0.13, 0.2, 12));
  const biFlaps: THREE.Mesh[] = [];
  for (const offset of [-0.1, 0.1]) {
    const flap = new THREE.Mesh(biFlapGeo, valveMat);
    flap.position.set(0.42 + offset, -0.02, -0.1);
    flap.rotation.z = Math.PI;
    bicuspidGroup.add(flap);
    biFlaps.push(flap);
  }
  heartCore.add(bicuspidGroup);

  // 10. Left Ventricle (Noticeably thicker muscular myocardium wall + apex)
  const leftVentricleGroup = new THREE.Group();
  const lvShellGeo = tracker.geo(new THREE.SphereGeometry(0.76, 30, 24));
  lvShellGeo.scale(0.98, 1.48, 0.98);
  const lvShell = new THREE.Mesh(lvShellGeo, oxyVentricleWallMat);
  lvShell.position.set(0.32, -0.48, -0.04);
  lvShell.rotation.z = 0.28;
  lvShell.renderOrder = 2;
  leftVentricleGroup.add(lvShell);

  // Thick muscular myocardium collar showing ~3x wall thickness vs right ventricle
  const myoCollarGeo = tracker.geo(new THREE.TorusGeometry(0.48, 0.16, 14, 28));
  myoCollarGeo.rotateX(Math.PI / 2);
  const myoCollar = new THREE.Mesh(myoCollarGeo, oxyVentricleInnerMat);
  myoCollar.position.set(0.32, -0.32, -0.04);
  leftVentricleGroup.add(myoCollar);

  const lvCoreGeo = tracker.geo(new THREE.SphereGeometry(0.44, 22, 18));
  lvCoreGeo.scale(0.86, 1.38, 0.84);
  const lvCore = new THREE.Mesh(lvCoreGeo, oxyVentricleInnerMat);
  lvCore.position.set(0.32, -0.48, -0.04);
  lvCore.rotation.z = 0.28;
  leftVentricleGroup.add(lvCore);

  const apex = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.4, 0.62, 22)),
    oxyVentricleInnerMat,
  );
  apex.position.set(0.55, -1.18, 0.06);
  apex.rotation.z = Math.PI + 0.28;
  leftVentricleGroup.add(apex);
  heartCore.add(leftVentricleGroup);

  // 11. Aortic Semilunar Valve
  const aorticValveGroup = new THREE.Group();
  const aoRing = new THREE.Mesh(
    tracker.geo(new THREE.TorusGeometry(0.17, 0.024, 10, 22)),
    valveMat,
  );
  aoRing.rotation.x = Math.PI / 2;
  aoRing.position.set(0.1, 0.3, 0.05);
  aorticValveGroup.add(aoRing);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const pocket = new THREE.Mesh(semiCuspGeo, valveMat);
    pocket.position.set(0.1 + Math.cos(a) * 0.09, 0.34, 0.05 + Math.sin(a) * 0.09);
    pocket.rotation.y = a;
    aorticValveGroup.add(pocket);
  }
  heartCore.add(aorticValveGroup);

  // 12. Aortic Arch
  const aortaGroup = new THREE.Group();
  const aortaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.1, 0.32, 0.05),
    new THREE.Vector3(0.08, 1.15, 0.08),
    new THREE.Vector3(0.36, 1.48, -0.08),
    new THREE.Vector3(0.68, 1.15, -0.34),
    new THREE.Vector3(0.58, -0.1, -0.46),
  ]);
  aortaGroup.add(
    new THREE.Mesh(tracker.geo(new THREE.TubeGeometry(aortaCurve, 36, 0.19, 18, false)), aortaMat),
  );
  const branchGeo = tracker.geo(new THREE.CylinderGeometry(0.06, 0.07, 0.38, 14));
  for (const [bx, by, bz] of [
    [-0.02, 1.54, 0.05],
    [0.24, 1.62, -0.02],
    [0.48, 1.55, -0.14],
  ]) {
    const branch = new THREE.Mesh(branchGeo, aortaMat);
    branch.position.set(bx, by, bz);
    aortaGroup.add(branch);
  }
  heartCore.add(aortaGroup);

  // 13. Interatrial & Interventricular Septum
  const septumGroup = new THREE.Group();
  const ivSeptum = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.16, 1.38, 0.82)),
    septumMat,
  );
  ivSeptum.position.set(-0.04, -0.42, 0.05);
  ivSeptum.rotation.z = 0.24;
  septumGroup.add(ivSeptum);

  const iaSeptum = new THREE.Mesh(
    tracker.geo(new THREE.BoxGeometry(0.12, 0.62, 0.65)),
    septumMat,
  );
  iaSeptum.position.set(-0.04, 0.48, -0.03);
  septumGroup.add(iaSeptum);
  heartCore.add(septumGroup);

  // 14. SA Node & AV Node Conduction Markers + Bundle of His
  const conductionGroup = new THREE.Group();
  const nodeGeo = tracker.geo(new THREE.SphereGeometry(0.095, 16, 14));
  const saNode = new THREE.Mesh(nodeGeo, nodeMat);
  saNode.position.set(-0.74, 0.78, 0.25);
  conductionGroup.add(saNode);

  const avNode = new THREE.Mesh(nodeGeo, nodeMat);
  avNode.position.set(-0.16, 0.22, 0.12);
  conductionGroup.add(avNode);

  const hisCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.74, 0.78, 0.25),
    new THREE.Vector3(-0.45, 0.52, 0.2),
    new THREE.Vector3(-0.16, 0.22, 0.12),
    new THREE.Vector3(-0.04, -0.35, 0.08),
  ]);
  conductionGroup.add(
    new THREE.Mesh(tracker.geo(new THREE.TubeGeometry(hisCurve, 24, 0.025, 8, false)), nodeMat),
  );
  heartCore.add(conductionGroup);

  // Blood Flow Animation Particle Streams (Deoxygenated Blue + Oxygenated Red loops)
  const deoxyPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 1.38, -0.1), // SVC
    new THREE.Vector3(-0.56, 0.52, 0.12), // Right Atrium
    new THREE.Vector3(-0.48, 0.02, 0.16), // Tricuspid Valve
    new THREE.Vector3(-0.38, -0.58, 0.18), // Right Ventricle
    new THREE.Vector3(-0.2, 0.25, 0.36), // Pulmonary Valve
    new THREE.Vector3(-0.14, 0.96, 0.24), // Pulmonary Trunk
    new THREE.Vector3(0.75, 1.08, -0.02), // Pulmonary Artery branch
  ]);

  const oxyPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.95, 0.56, -0.22), // Pulmonary Veins
    new THREE.Vector3(0.46, 0.54, -0.18), // Left Atrium
    new THREE.Vector3(0.42, 0.04, -0.1), // Bicuspid/Mitral Valve
    new THREE.Vector3(0.36, -0.72, -0.02), // Left Ventricle
    new THREE.Vector3(0.1, 0.32, 0.05), // Aortic Valve
    new THREE.Vector3(0.18, 1.28, 0.02), // Ascending Aorta / Arch
    new THREE.Vector3(0.65, 1.05, -0.35), // Descending Aorta
  ]);

  const BLOOD_COUNT = 18;
  const corpuscleGeo = tracker.geo(new THREE.SphereGeometry(0.052, 10, 10));
  const deoxyStreamMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    }),
  );
  const oxyStreamMat = tracker.mat(
    new THREE.MeshStandardMaterial({
      color: 0xf87171,
      emissive: 0xef4444,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    }),
  );

  const deoxyParticles = new THREE.InstancedMesh(corpuscleGeo, deoxyStreamMat, BLOOD_COUNT);
  const oxyParticles = new THREE.InstancedMesh(corpuscleGeo, oxyStreamMat, BLOOD_COUNT);
  deoxyParticles.frustumCulled = false;
  oxyParticles.frustumCulled = false;
  deoxyParticles.visible = false;
  oxyParticles.visible = false;
  heartCore.add(deoxyParticles, oxyParticles);

  const _pt = new THREE.Vector3();
  const _dummy = new THREE.Object3D();
  let flowPhase = 0;

  const onAnimateFrame = (
    dt: number,
    _elapsed: number,
    explodeProgress: number,
    playing: boolean,
  ): undefined => {
    const activeFlow = playing && explodeProgress < 0.25;
    deoxyParticles.visible = activeFlow;
    oxyParticles.visible = activeFlow;

    if (!playing) {
      rightAtriumGroup.scale.setScalar(1);
      leftAtriumGroup.scale.setScalar(1);
      rightVentricleGroup.scale.setScalar(1);
      leftVentricleGroup.scale.setScalar(1);
      return;
    }

    flowPhase = (flowPhase + dt * 0.48) % 1;

    // Physiological cardiac beat rhythm (~72 bpm feel: atrial kick followed by ventricular systole)
    const beatCycle = (flowPhase * 2) % 1;
    const atrialPulse = 1 + Math.sin(beatCycle * Math.PI * 2) * 0.045;
    const ventPulse = 1 + Math.sin((beatCycle - 0.22) * Math.PI * 2) * 0.055;
    rightAtriumGroup.scale.setScalar(atrialPulse);
    leftAtriumGroup.scale.setScalar(atrialPulse);
    rightVentricleGroup.scale.setScalar(ventPulse);
    leftVentricleGroup.scale.setScalar(ventPulse);

    // Subtle valve leaflet opening/closing flutter synced to cardiac beat
    const avOpen = Math.max(0, Math.sin(beatCycle * Math.PI * 2));
    for (const f of triFlaps) {
      f.scale.set(1, 0.75 + avOpen * 0.35, 1);
    }
    for (const f of biFlaps) {
      f.scale.set(1, 0.75 + avOpen * 0.35, 1);
    }

    for (let i = 0; i < BLOOD_COUNT; i++) {
      const u = (flowPhase + i / BLOOD_COUNT) % 1;
      deoxyPath.getPointAt(u, _pt);
      _dummy.position.copy(_pt);
      _dummy.scale.setScalar(0.85 + Math.sin(u * Math.PI) * 0.35);
      _dummy.updateMatrix();
      deoxyParticles.setMatrixAt(i, _dummy.matrix);

      oxyPath.getPointAt(u, _pt);
      _dummy.position.copy(_pt);
      _dummy.scale.setScalar(0.85 + Math.sin(u * Math.PI) * 0.35);
      _dummy.updateMatrix();
      oxyParticles.setMatrixAt(i, _dummy.matrix);
    }
    deoxyParticles.instanceMatrix.needsUpdate = true;
    oxyParticles.instanceMatrix.needsUpdate = true;
  };

  root.position.y = 2.04;

  const parts = [
    tracker.registerPart('heart_vena_cava', venaCavaGroup, [-0.95, 0.35, -0.35]),
    tracker.registerPart('heart_right_atrium', rightAtriumGroup, [-0.85, 0.28, 0.32]),
    tracker.registerPart('heart_tricuspid', tricuspidGroup, [-0.7, 0.02, 0.45]),
    tracker.registerPart('heart_right_ventricle', rightVentricleGroup, [-0.78, -0.36, 0.5]),
    tracker.registerPart('heart_pulmonary_valve', pulValveGroup, [-0.3, 0.25, 0.75]),
    tracker.registerPart('heart_pulmonary', pulmonaryGroup, [-0.35, 0.48, 0.52]),
    tracker.registerPart('heart_pulmonary_veins', pulVeinsGroup, [1.1, 0.3, -0.35]),
    tracker.registerPart('heart_left_atrium', leftAtriumGroup, [0.85, 0.28, -0.3]),
    tracker.registerPart('heart_bicuspid', bicuspidGroup, [0.68, 0.04, -0.25]),
    tracker.registerPart('heart_left_ventricle', leftVentricleGroup, [0.82, -0.38, 0.24]),
    tracker.registerPart('heart_aortic_valve', aorticValveGroup, [0.18, 0.28, 0.35]),
    tracker.registerPart('heart_aorta', aortaGroup, [0.35, 0.52, -0.12]),
    tracker.registerPart('heart_septum', septumGroup, [0, -0.25, -0.55]),
    tracker.registerPart('heart_conduction', conductionGroup, [-0.45, 0.3, 0.65]),
  ];

  return {
    id: 'heart',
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
