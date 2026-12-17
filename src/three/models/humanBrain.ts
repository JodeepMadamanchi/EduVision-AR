import * as THREE from 'three';
import { ModelResourceTracker } from '../builderUtils';
import type { BuiltHardwareModel } from '../types';

/**
 * Applies smooth cortical gyri/sulci folding relief and sulcus crevice shading to cerebral lobes.
 */
function applyCorticalFolds(
  geometry: THREE.BufferGeometry,
  sideSign: -1 | 0 | 1,
  amplitude = 0.024,
  freq = 10.5,
): void {
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const gyrusColor = new THREE.Color(0xe6b4ae);
  const sulcusColor = new THREE.Color(0x9a555e);
  const tempColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    // Flatten the medial wall facing the longitudinal fissure for paired hemispheres
    if (sideSign !== 0 && x * sideSign < 0) {
      x *= 0.38;
    }

    // Ridged gyri + crisp indented sulci creases
    const waveA = Math.sin(x * freq + y * 6.2 + Math.cos(z * 4.5));
    const waveB = Math.cos(z * freq - x * 4.8 + Math.sin(y * 5.2));
    const waveC = Math.sin((y + z * 0.8) * (freq * 1.35) + x * 3.1);
    const combined = waveA * 0.48 + waveB * 0.34 + waveC * 0.18;
    // Rounded gyri crowns with narrow sulci valleys
    const sulcusDepth = Math.pow(Math.abs(combined), 0.72);
    const fold = (1 - sulcusDepth * 1.45) * amplitude;

    const len = Math.hypot(x, y, z) || 1;
    const nx = x + (x / len) * fold;
    const ny = y + (y / len) * fold;
    const nz = z + (z / len) * fold;
    pos.setXYZ(i, nx, ny, nz);

    const shadeT = THREE.MathUtils.clamp(1 - sulcusDepth * 1.15, 0, 1);
    tempColor.copy(sulcusColor).lerp(gyrusColor, shadeT);
    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;
  }

  pos.needsUpdate = true;
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
}

export function buildHumanBrainModel(): BuiltHardwareModel {
  const tracker = new ModelResourceTracker();
  const root = new THREE.Group();
  root.name = 'human_brain_model';

  // Semi-translucent cortical lobes with vertex-shaded gyri/sulci reveal deep structures when assembled
  const makeCortexMat = (hex: number) =>
    tracker.mat(
      new THREE.MeshPhysicalMaterial({
        color: hex,
        vertexColors: true,
        transparent: true,
        opacity: 0.64,
        roughness: 0.44,
        metalness: 0.02,
        clearcoat: 0.32,
        clearcoatRoughness: 0.32,
      }),
    );

  const makeDeepMat = (hex: number, roughness = 0.42) =>
    tracker.mat(
      new THREE.MeshPhysicalMaterial({
        color: hex,
        roughness,
        metalness: 0.04,
        clearcoat: 0.28,
        clearcoatRoughness: 0.3,
      }),
    );

  const frontalMat = makeCortexMat(0xfff1ef);
  const parietalMat = makeCortexMat(0xf8e5e6);
  const temporalMat = makeCortexMat(0xf0dadd);
  const occipitalMat = makeCortexMat(0xf4dfe3);

  const corpusMat = makeDeepMat(0xf1e5dc, 0.38);
  const thalamusMat = makeDeepMat(0xd97706, 0.42);
  const hypoMat = makeDeepMat(0xe11d48, 0.38);
  const limbicMat = makeDeepMat(0x0284c7, 0.4);
  const midbrainMat = makeDeepMat(0xeab308, 0.45);
  const ponsMat = makeDeepMat(0xe2c7be, 0.48);
  const medullaMat = makeDeepMat(0xcbd5e1, 0.48);
  const cerebellumMat = makeDeepMat(0xb67b82, 0.58);

  const createLobe = (
    rx: number,
    ry: number,
    rz: number,
    px: number,
    py: number,
    pz: number,
    sideSign: -1 | 0 | 1,
    mat: THREE.Material,
  ): THREE.Group => {
    const grp = new THREE.Group();
    const geo = tracker.geo(new THREE.SphereGeometry(1, 48, 36));
    geo.scale(rx, ry, rz);
    applyCorticalFolds(geo, sideSign, 0.024, 10.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.renderOrder = 2;
    grp.add(mesh);
    return grp;
  };

  // Cortical Hemispheres & Lobes
  const frontalL = createLobe(0.54, 0.6, 0.76, -0.42, 0.34, 0.55, -1, frontalMat);
  const frontalR = createLobe(0.54, 0.6, 0.76, 0.42, 0.34, 0.55, 1, frontalMat);
  const parietalL = createLobe(0.52, 0.56, 0.66, -0.42, 0.56, -0.34, -1, parietalMat);
  const parietalR = createLobe(0.52, 0.56, 0.66, 0.42, 0.56, -0.34, 1, parietalMat);
  const temporalL = createLobe(0.32, 0.31, 0.66, -0.78, -0.06, 0.05, -1, temporalMat);
  const temporalR = createLobe(0.32, 0.31, 0.66, 0.78, -0.06, 0.05, 1, temporalMat);
  root.add(frontalL, frontalR, parietalL, parietalR, temporalL, temporalR);

  const occipitalGroup = new THREE.Group();
  const occGeo = tracker.geo(new THREE.SphereGeometry(0.66, 44, 34));
  occGeo.scale(1.06, 0.7, 0.58);
  applyCorticalFolds(occGeo, 0, 0.022, 11.2);
  const occMesh = new THREE.Mesh(occGeo, occipitalMat);
  occMesh.position.set(0, 0.18, -0.92);
  occMesh.renderOrder = 2;
  occipitalGroup.add(occMesh);
  root.add(occipitalGroup);

  // Deep Forebrain: Corpus Callosum (thick C-shaped myelinated tract)
  const corpusGroup = new THREE.Group();
  const ccCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.12, 0.52),
    new THREE.Vector3(0, 0.38, 0.25),
    new THREE.Vector3(0, 0.42, -0.15),
    new THREE.Vector3(0, 0.22, -0.45),
  ]);
  const ccTube = new THREE.Mesh(
    tracker.geo(new THREE.TubeGeometry(ccCurve, 28, 0.12, 16, false)),
    corpusMat,
  );
  ccTube.scale.set(2.1, 1, 1);
  corpusGroup.add(ccTube);
  root.add(corpusGroup);

  // Thalamus (paired diencephalon sensory relay ovals)
  const thalamusGroup = new THREE.Group();
  const thalGeo = tracker.geo(new THREE.SphereGeometry(0.18, 20, 16));
  thalGeo.scale(0.85, 0.78, 1.35);
  for (const tx of [-0.16, 0.16]) {
    const tMesh = new THREE.Mesh(thalGeo, thalamusMat);
    tMesh.position.set(tx, 0.12, -0.06);
    thalamusGroup.add(tMesh);
  }
  root.add(thalamusGroup);

  // Hypothalamus & Pituitary Stalk (Infundibulum + Bilobed Pituitary Gland)
  const hypoGroup = new THREE.Group();
  const hypoBody = new THREE.Mesh(
    tracker.geo(new THREE.ConeGeometry(0.16, 0.24, 16)),
    hypoMat,
  );
  hypoBody.position.set(0, -0.06, 0.12);
  hypoBody.rotation.x = Math.PI;
  hypoGroup.add(hypoBody);

  const stalk = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.032, 0.025, 0.16, 12)),
    hypoMat,
  );
  stalk.position.set(0, -0.22, 0.18);
  stalk.rotation.x = -0.3;
  hypoGroup.add(stalk);

  const pituitary = new THREE.Mesh(
    tracker.geo(new THREE.SphereGeometry(0.085, 16, 14)),
    hypoMat,
  );
  pituitary.scale.set(1.2, 0.85, 1.0);
  pituitary.position.set(0, -0.3, 0.22);
  hypoGroup.add(pituitary);
  root.add(hypoGroup);

  // Limbic System (Bilateral Hippocampus C-arcs + Amygdala nuclei)
  const limbicGroup = new THREE.Group();
  const amygGeo = tracker.geo(new THREE.SphereGeometry(0.11, 16, 14));
  for (const side of [-1, 1]) {
    const hipCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.32, -0.14, 0.22),
      new THREE.Vector3(side * 0.42, -0.02, -0.12),
      new THREE.Vector3(side * 0.28, 0.22, -0.26),
    ]);
    limbicGroup.add(
      new THREE.Mesh(tracker.geo(new THREE.TubeGeometry(hipCurve, 20, 0.065, 12, false)), limbicMat),
    );
    const amyg = new THREE.Mesh(amygGeo, limbicMat);
    amyg.position.set(side * 0.34, -0.16, 0.28);
    limbicGroup.add(amyg);
  }
  root.add(limbicGroup);

  // Midbrain (Cerebral Peduncles + 4-lobed Corpora Quadrigemina)
  const midbrainGroup = new THREE.Group();
  const peduncle = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.16, 0.15, 0.26, 18)),
    midbrainMat,
  );
  peduncle.position.set(0, -0.22, -0.14);
  peduncle.rotation.x = 0.25;
  midbrainGroup.add(peduncle);

  const colliculusGeo = tracker.geo(new THREE.SphereGeometry(0.06, 12, 10));
  for (const [cx, cy] of [
    [-0.07, -0.16],
    [0.07, -0.16],
    [-0.07, -0.26],
    [0.07, -0.26],
  ]) {
    const col = new THREE.Mesh(colliculusGeo, midbrainMat);
    col.position.set(cx, cy, -0.28);
    midbrainGroup.add(col);
  }
  root.add(midbrainGroup);

  // Pons Varolii (prominent anterior ventral bridge)
  const ponsGroup = new THREE.Group();
  const ponsGeo = tracker.geo(new THREE.SphereGeometry(0.24, 20, 16));
  ponsGeo.scale(1.12, 0.85, 0.98);
  const ponsMesh = new THREE.Mesh(ponsGeo, ponsMat);
  ponsMesh.position.set(0, -0.45, -0.15);
  ponsGroup.add(ponsMesh);
  root.add(ponsGroup);

  // Medulla Oblongata (caudal vital autonomic stem)
  const medullaGroup = new THREE.Group();
  const medullaMesh = new THREE.Mesh(
    tracker.geo(new THREE.CylinderGeometry(0.16, 0.11, 0.56, 20)),
    medullaMat,
  );
  medullaMesh.position.set(0, -0.82, -0.24);
  medullaMesh.rotation.x = 0.2;
  medullaGroup.add(medullaMesh);
  root.add(medullaGroup);

  // Cerebellum (horizontally foliated bilateral cerebellar hemispheres)
  const cerebellumGroup = new THREE.Group();
  for (const cx of [-0.36, 0.36]) {
    const hemiGeo = tracker.geo(new THREE.SphereGeometry(0.4, 24, 20));
    hemiGeo.scale(1.05, 0.72, 0.84);
    const pos = hemiGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const ridge = Math.sin(y * 36) * 0.025;
      pos.setX(i, pos.getX(i) * (1 + ridge));
      pos.setZ(i, pos.getZ(i) * (1 + ridge));
    }
    pos.needsUpdate = true;
    hemiGeo.computeVertexNormals();
    const hemi = new THREE.Mesh(hemiGeo, cerebellumMat);
    hemi.position.set(cx, -0.45, -0.7);
    cerebellumGroup.add(hemi);
  }
  root.add(cerebellumGroup);

  root.position.y = 1.85;

  const parts = [
    tracker.registerPart('brain_frontal_l', frontalL, [-0.9, 0.35, 0.85]),
    tracker.registerPart('brain_frontal_r', frontalR, [0.9, 0.35, 0.85]),
    tracker.registerPart('brain_parietal_l', parietalL, [-0.9, 0.6, -0.2]),
    tracker.registerPart('brain_parietal_r', parietalR, [0.9, 0.6, -0.2]),
    tracker.registerPart('brain_temporal_l', temporalL, [-1.15, -0.15, 0.1]),
    tracker.registerPart('brain_temporal_r', temporalR, [1.15, -0.15, 0.1]),
    tracker.registerPart('brain_occipital', occipitalGroup, [0, 0.2, -1.15]),
    tracker.registerPart('brain_corpus_callosum', corpusGroup, [0, 0.45, 0.1]),
    tracker.registerPart('brain_thalamus', thalamusGroup, [0, 0.15, 0.1]),
    tracker.registerPart('brain_hypothalamus', hypoGroup, [0, -0.1, 0.55]),
    tracker.registerPart('brain_limbic', limbicGroup, [0, -0.2, 0.35]),
    tracker.registerPart('brain_midbrain', midbrainGroup, [0, -0.35, 0]),
    tracker.registerPart('brain_pons', ponsGroup, [0, -0.62, 0.1]),
    tracker.registerPart('brain_medulla', medullaGroup, [0, -0.92, -0.05]),
    tracker.registerPart('brain_cerebellum', cerebellumGroup, [0, -0.52, -1.05]),
  ];

  return {
    id: 'brain',
    root,
    parts,
    disposables: {
      geometries: tracker.geometries,
      materials: tracker.materials,
      textures: tracker.textures,
    },
  };
}
