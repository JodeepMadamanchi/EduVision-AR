import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Columns,
  Copy,
  Crosshair,
  Dna,
  FileUp,
  GitCompareArrows,
  Grid3X3,
  Info,
  Layers,
  Network,
  Pin,
  RotateCw,
  SlidersHorizontal,
  Upload,
  Zap,
} from 'lucide-react';

export type BrainRegionId =
  | 'frontal'
  | 'parietal'
  | 'temporal'
  | 'occipital'
  | 'cerebellum'
  | 'brainstem';

export type BrainVisualMode = 'tissue' | 'anatomical' | 'functional' | 'compare';
export type CompareLayout = 'overlay' | 'side';

export interface BrainRegionInfo {
  id: BrainRegionId;
  name: string;
  badge: string;
  hemisphere: string;
  colorHex: string;
  tissueHex: string;
  volume: string;
  brodmann: string;
  freq: string;
  explodeDir: THREE.Vector3;
  description: string;
  functions: string[];
  pathways: string[];
}

export const BRAIN_REGIONS: Record<BrainRegionId, BrainRegionInfo> = {
  frontal: {
    id: 'frontal',
    name: 'Frontal Lobe',
    badge: 'CORTICAL LOBE',
    hemisphere: 'Left & Right Hemispheres',
    colorHex: '#38bdf8',
    tissueHex: '#f09ca8',
    volume: '~41% Neocortex',
    brodmann: 'BA 4, 6, 8–11, 44–47',
    freq: '14–30 Hz (Beta)',
    explodeDir: new THREE.Vector3(0, 0.25, 0.75),
    description:
      'Situated anterior to the central sulcus and superior to the lateral fissure. Governs executive decision-making, working memory, voluntary motor execution, and Broca’s expressive speech center.',
    functions: [
      'Executive Planning',
      'Voluntary Motor Control',
      'Working Memory',
      'Broca’s Speech Production',
      'Impulse & Emotion Regulation',
    ],
    pathways: [
      'Corticospinal Tract (Primary motor output to spinal cord)',
      'Arcuate Fasciculus (Connects Broca’s & Wernicke’s language areas)',
      'Frontostriatal Circuits (Cognitive control & reward loops)',
    ],
  },
  parietal: {
    id: 'parietal',
    name: 'Parietal Lobe',
    badge: 'CORTICAL LOBE',
    hemisphere: 'Left & Right Hemispheres',
    colorHex: '#34d399',
    tissueHex: '#ed95a2',
    volume: '~19% Neocortex',
    brodmann: 'BA 1–3, 5, 7, 39, 40',
    freq: '8–12 Hz (Alpha)',
    explodeDir: new THREE.Vector3(0, 0.65, -0.35),
    description:
      'Positioned posterior to the central sulcus and superior to the occipital lobe. Integrates multimodal somatosensory feedback, spatial navigation, proprioception, and numerical cognition.',
    functions: [
      'Somatosensory Processing',
      'Spatial Awareness & Navigation',
      'Visuomotor Coordination',
      'Proprioception',
      'Mathematical Reasoning',
    ],
    pathways: [
      'Dorsal Column–Medial Lemniscus (Tactile & proprioceptive relay)',
      'Superior Longitudinal Fasciculus (Parieto-frontal spatial network)',
      'Dorsal Visual Stream ("Where/How" visuospatial pathway)',
    ],
  },
  temporal: {
    id: 'temporal',
    name: 'Temporal Lobe',
    badge: 'CORTICAL LOBE',
    hemisphere: 'Bilateral Lateral',
    colorHex: '#fbbf24',
    tissueHex: '#ea8f9c',
    volume: '~22% Neocortex',
    brodmann: 'BA 20–22, 37, 38, 41, 42',
    freq: '4–8 Hz (Theta)',
    explodeDir: new THREE.Vector3(0.65, -0.25, 0.05),
    description:
      'Located inferior to the lateral (Sylvian) sulcus. Houses the primary auditory cortex, Wernicke’s language comprehension area, and deep limbic structures including the hippocampus and amygdala.',
    functions: [
      'Auditory Perception',
      'Language Comprehension',
      'Declarative Memory Encoding',
      'Object & Facial Recognition',
      'Emotional Valence',
    ],
    pathways: [
      'Ventral Visual Stream ("What" object recognition pathway)',
      'Perforant Pathway (Entorhinal cortex to hippocampus memory loop)',
      'Uncinate Fasciculus (Limbic-orbitofrontal emotional tract)',
    ],
  },
  occipital: {
    id: 'occipital',
    name: 'Occipital Lobe',
    badge: 'CORTICAL LOBE',
    hemisphere: 'Posterior Pole',
    colorHex: '#c084fc',
    tissueHex: '#eb929f',
    volume: '~18% Neocortex',
    brodmann: 'BA 17, 18, 19',
    freq: '30–80 Hz (Gamma)',
    explodeDir: new THREE.Vector3(0, 0.05, -0.85),
    description:
      'The posterior-most cortical region centered around the calcarine sulcus. Dedicated to retinotopic visual processing, edge orientation, color discrimination, and motion synthesis.',
    functions: [
      'Primary Visual Reception (V1)',
      'Color & Contrast Processing',
      'Motion & Depth Perception',
      'Retinotopic Mapping',
    ],
    pathways: [
      'Optic Radiations (Lateral geniculate nucleus to V1 calcarine cortex)',
      'Inferior Longitudinal Fasciculus (Occipito-temporal visual relay)',
      'Splenium of Corpus Callosum (Interhemispheric visual fusion)',
    ],
  },
  cerebellum: {
    id: 'cerebellum',
    name: 'Cerebellum',
    badge: 'HINDBRAIN STRUCTURE',
    hemisphere: 'Posterior Fossa',
    colorHex: '#fb7185',
    tissueHex: '#e38492',
    volume: '~10% Mass / >50% Neurons',
    brodmann: 'Folia I–X (Arbor Vitae)',
    freq: '150–250 Hz (Purkinje)',
    explodeDir: new THREE.Vector3(0, -0.55, -0.65),
    description:
      'Tucked beneath the tentorium cerebelli posterior to the brainstem. Features densely folded folia containing over half the brain’s neurons to fine-tune motor precision, posture, and motor learning.',
    functions: [
      'Fine Motor Coordination',
      'Balance & Postural Tone',
      'Motor Error Correction',
      'Procedural Timing & Rhythm',
    ],
    pathways: [
      'Superior, Middle & Inferior Cerebellar Peduncles',
      'Dentato-Rubro-Thalamic Tract (Motor planning feedback)',
      'Spinocerebellar Tracts (Real-time proprioceptive telemetry)',
    ],
  },
  brainstem: {
    id: 'brainstem',
    name: 'Brainstem (Midbrain, Pons, Medulla)',
    badge: 'AUTONOMIC CORE',
    hemisphere: 'Midline Axial',
    colorHex: '#2dd4bf',
    tissueHex: '#ebb0b6',
    volume: '~2.6% Brain Mass',
    brodmann: 'Cranial Nerve Nuclei III–XII',
    freq: '0.5–4 Hz (Delta / Autonomic)',
    explodeDir: new THREE.Vector3(0, -0.85, 0.1),
    description:
      'Comprising the midbrain, pons, and medulla oblongata. Serves as the vital conduit between cerebrum, cerebellum, and spinal cord while regulating cardiorespiratory rhythms and arousal.',
    functions: [
      'Cardiorespiratory Homeostasis',
      'Sleep-Wake & Arousal (ARAS)',
      'Cranial Nerve Reflexes',
      'Sensorimotor Conduit',
    ],
    pathways: [
      'Ascending Reticular Activating System (Consciousness & arousal)',
      'Medial Longitudinal Fasciculus (Vestibulo-ocular gaze coordination)',
      'Pyramidal Decussation (Contralateral motor crossover)',
    ],
  },
};

const REGION_LIST = Object.values(BRAIN_REGIONS);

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

function hash3(x: number, y: number, z: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function noise3D(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3.0 - 2.0 * fx);
  const uy = fy * fy * (3.0 - 2.0 * fy);
  const uz = fz * fz * (3.0 - 2.0 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

function corticalFoldNoise(x: number, y: number, z: number, scale = 5.4): number {
  const warp1X = noise3D(x * 2.6, y * 2.6, z * 2.6);
  const warp1Y = noise3D(y * 2.6 + 5.2, z * 2.6, x * 2.6);
  const warp1Z = noise3D(z * 2.6, x * 2.6 + 9.1, y * 2.6);

  const wx = x * scale + 1.15 * warp1X + 0.45 * noise3D(x * 5.2, y * 5.2, z * 5.2);
  const wy = y * scale + 1.15 * warp1Y + 0.45 * noise3D(y * 5.2 + 3.7, z * 5.2, x * 5.2);
  const wz = z * scale + 1.15 * warp1Z + 0.45 * noise3D(z * 5.2, x * 5.2 + 7.4, y * 5.2);

  const n1 = noise3D(wx, wy, wz);
  const n2 = noise3D(wx * 1.95 + 3.1, wy * 1.95, wz * 1.95);
  const n3 = noise3D(wx * 3.6 + 8.4, wy * 3.6 + 2.1, wz * 3.6);

  const ridge1 = 1.0 - Math.abs(n1 * 2.0 - 1.0);
  const ridge2 = 1.0 - Math.abs(n2 * 2.0 - 1.0);
  const ridge3 = 1.0 - Math.abs(n3 * 2.0 - 1.0);
  return (
    Math.pow(ridge1, 1.35) * 0.56 +
    Math.pow(ridge2, 1.55) * 0.30 +
    Math.pow(ridge3, 1.8) * 0.14
  );
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createNeuroShaderMaterial(regionData: BrainRegionInfo): THREE.ShaderMaterial {
  const baseColor = new THREE.Color(regionData.colorHex);
  const tissueColor = new THREE.Color(regionData.tissueHex);

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRegionColor: { value: baseColor },
      uTissueColor: { value: tissueColor },
      uMode: { value: 2.0 },
      uHover: { value: 0.0 },
      uSelected: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uPulseIntensity: { value: 0.65 },
      uLightDir: { value: new THREE.Vector3(0.6, 0.85, 0.75).normalize() },
      uComparisonTint: { value: new THREE.Color('#38bdf8') },
      uUseComparisonTint: { value: 0.0 },
    },
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      attribute float aSulcus;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying float vSulcus;
      uniform float uTime;
      uniform float uPulseIntensity;
      uniform float uMode;

      void main() {
        vSulcus = aSulcus;
        vLocalPos = position;
        vec3 pos = position;

        float wave = sin(uTime * 2.4 + position.z * 3.5 + position.y * 2.5) * 0.5 + 0.5;
        float amp = (uMode == 1.0 ? 0.016 : 0.005) * uPulseIntensity * aSulcus;
        pos += normal * (wave * amp);

        vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
        vWorldPos = worldPosition.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uRegionColor;
      uniform vec3 uTissueColor;
      uniform float uMode;
      uniform float uHover;
      uniform float uSelected;
      uniform float uOpacity;
      uniform float uPulseIntensity;
      uniform vec3 uLightDir;
      uniform vec3 uComparisonTint;
      uniform float uUseComparisonTint;

      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying float vSulcus;

      vec3 thermalPalette(float t) {
        t = clamp(t, 0.0, 1.0);
        vec3 c0 = vec3(0.06, 0.12, 0.35);
        vec3 c1 = vec3(0.05, 0.65, 0.85);
        vec3 c2 = vec3(0.98, 0.78, 0.15);
        vec3 c3 = vec3(0.98, 0.18, 0.28);
        if (t < 0.33) return mix(c0, c1, t / 0.33);
        if (t < 0.66) return mix(c1, c2, (t - 0.33) / 0.33);
        return mix(c2, c3, (t - 0.66) / 0.34);
      }

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uLightDir);
        vec3 H = normalize(L + V);

        float ao = mix(0.28, 1.08, smoothstep(0.08, 0.92, vSulcus));
        float diff = max(dot(N, L), 0.0);
        float fillLight = max(dot(N, normalize(vec3(-0.7, -0.4, -0.5))), 0.0) * 0.32;
        float spec = pow(max(dot(N, H), 0.0), 36.0) * mix(0.15, 0.55, vSulcus);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

        float synWave1 = sin(vLocalPos.z * 5.2 - uTime * 3.4 + vLocalPos.x * 2.8);
        float synWave2 = cos(vLocalPos.y * 6.0 - uTime * 2.6 + vLocalPos.z * 3.1);
        float neuralSpike = smoothstep(0.62, 0.98, (synWave1 * 0.5 + synWave2 * 0.5)) * uPulseIntensity;

        vec3 baseAlbedo = uRegionColor;

        if (uUseComparisonTint > 0.5) {
          baseAlbedo = uComparisonTint;
        } else if (uMode > 0.5 && uMode < 1.5) {
          float activation = clamp(0.25 + 0.45 * vSulcus + 0.55 * neuralSpike, 0.0, 1.0);
          baseAlbedo = thermalPalette(activation);
        } else if (uMode >= 1.5) {
          vec3 sulcusVascular = vec3(0.56, 0.20, 0.26);
          vec3 midFoldPink = mix(sulcusVascular, uTissueColor, 0.58);
          vec3 crownPink = mix(uTissueColor, vec3(0.98, 0.76, 0.80), 0.32);
          baseAlbedo = mix(sulcusVascular, midFoldPink, smoothstep(0.05, 0.42, vSulcus));
          baseAlbedo = mix(baseAlbedo, crownPink, smoothstep(0.42, 0.92, vSulcus));
        }

        vec3 litColor = baseAlbedo * ao * (0.34 + 0.72 * diff + fillLight) + vec3(0.95, 0.97, 1.0) * spec * 0.45;
        vec3 pulseGlowColor = (uMode > 0.5 && uMode < 1.5) ? vec3(1.0, 0.92, 0.65) : mix(uRegionColor, vec3(0.65, 0.85, 1.0), 0.6);
        litColor += pulseGlowColor * neuralSpike * vSulcus * (uMode > 0.5 && uMode < 1.5 ? 0.65 : 0.28);

        vec3 rimColor = mix(baseAlbedo, vec3(0.6, 0.88, 1.0), 0.55);
        litColor += rimColor * fresnel * 0.35;

        float highlight = max(uHover * 0.55, uSelected * 0.85);
        if (highlight > 0.01) {
          float pulseSelect = 0.85 + 0.15 * sin(uTime * 4.5);
          litColor = mix(litColor, litColor * 1.35 + vec3(0.18, 0.28, 0.42), highlight * pulseSelect);
          litColor += vec3(0.4, 0.78, 1.0) * fresnel * highlight * 0.75;
        }

        gl_FragColor = vec4(litColor, uOpacity);
      }
    `,
  });
}

type RegionMeshMap = Record<BrainRegionId, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]>;

function buildProceduralBrainAtlas(detailScale = 1): {
  atlasGroup: THREE.Group;
  regionMeshes: RegionMeshMap;
  tractGroup: THREE.Group;
  tractMeshes: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial>[];
} {
  const atlasGroup = new THREE.Group();
  const regionMeshes: RegionMeshMap = {
    frontal: [],
    parietal: [],
    temporal: [],
    occipital: [],
    cerebellum: [],
    brainstem: [],
  };

  function classifyCerebralLobe(
    nx: number,
    ny: number,
    nz: number,
  ): 'frontal' | 'parietal' | 'temporal' | 'occipital' {
    void nx;
    const sylvianY = -0.14 + 0.18 * nz;
    if (ny < sylvianY && nz < 0.28 && nz > -0.58) return 'temporal';
    const centralSulcusZ = 0.06 - 0.24 * ny;
    if (nz >= centralSulcusZ) return 'frontal';
    const parietoOccipitalZ = -0.46 + 0.22 * ny;
    if (nz >= parietoOccipitalZ) return 'parietal';
    return 'occipital';
  }

  const icoSubdiv = detailScale < 1 ? 5 : 6;

  for (const side of [-1, 1]) {
    const baseGeo = new THREE.IcosahedronGeometry(1.0, icoSubdiv);
    const posAttr = baseGeo.attributes.position;
    const vertexCount = posAttr.count;

    const sculptedPositions = new Float32Array(vertexCount * 3);
    const sulcusValues = new Float32Array(vertexCount);

    for (let i = 0; i < vertexCount; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);

      const len = Math.hypot(vx, vy, vz) || 1;
      const nx = vx / len;
      const ny = vy / len;
      const nz = vz / len;

      const hx = Math.pow(Math.abs(nx), 0.82);
      let px = side * (hx * 0.96 + 0.045);
      let py = ny * 1.08;
      let pz = nz * 1.38;

      if (py < -0.15) {
        const bottomFactor = Math.min(1, (-py - 0.15) / 0.85);
        const isTemporalBulge =
          Math.exp(-Math.pow((nz - 0.02) / 0.42, 2)) *
          Math.exp(-Math.pow((hx - 0.62) / 0.35, 2));
        py = py * (1.0 - 0.42 * bottomFactor) - isTemporalBulge * 0.24;
      }

      if (pz > 0) {
        px *= 1.0 - 0.14 * Math.pow(pz / 1.38, 1.5);
      }

      const sylvianDist = Math.abs(ny - (-0.14 + 0.18 * nz));
      const sylvianMask =
        Math.exp(-Math.pow(sylvianDist / 0.075, 2)) *
        smoothstepJS(-0.55, -0.1, nz) *
        smoothstepJS(0.38, 0.08, nz) *
        smoothstepJS(0.35, 0.75, hx);

      const centralDist = Math.abs(nz - (0.06 - 0.24 * ny));
      const centralMask =
        Math.exp(-Math.pow(centralDist / 0.045, 2)) * smoothstepJS(0.05, 0.45, ny);

      const gyrus = corticalFoldNoise(px * 1.25, py * 1.25, pz * 1.25, 5.4);
      const foldDepth =
        0.072 * (gyrus - 0.38) - 0.072 * sylvianMask - 0.032 * centralMask;

      const outLen = Math.hypot(px, py, pz) || 1;
      px += (px / outLen) * foldDepth;
      py += (py / outLen) * foldDepth;
      pz += (pz / outLen) * foldDepth;

      sculptedPositions[i * 3] = px;
      sculptedPositions[i * 3 + 1] = py + 0.18;
      sculptedPositions[i * 3 + 2] = pz;

      sulcusValues[i] = Math.max(0.0, Math.min(1.0, gyrus * (1.0 - 0.75 * sylvianMask)));
    }

    const regionBuckets: Record<
      'frontal' | 'parietal' | 'temporal' | 'occipital',
      { pos: number[]; sulcus: number[] }
    > = {
      frontal: { pos: [], sulcus: [] },
      parietal: { pos: [], sulcus: [] },
      temporal: { pos: [], sulcus: [] },
      occipital: { pos: [], sulcus: [] },
    };

    const indexAttr = baseGeo.index;
    const triCount = indexAttr ? indexAttr.count / 3 : vertexCount / 3;

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      const cx = (posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3;
      const cy = (posAttr.getY(i0) + posAttr.getY(i1) + posAttr.getY(i2)) / 3;
      const cz = (posAttr.getZ(i0) + posAttr.getZ(i1) + posAttr.getZ(i2)) / 3;
      const cLen = Math.hypot(cx, cy, cz) || 1;
      const lobe = classifyCerebralLobe(cx / cLen, cy / cLen, cz / cLen);

      const bucket = regionBuckets[lobe];
      for (const idx of [i0, i1, i2]) {
        bucket.pos.push(
          sculptedPositions[idx * 3],
          sculptedPositions[idx * 3 + 1],
          sculptedPositions[idx * 3 + 2],
        );
        bucket.sulcus.push(sulcusValues[idx]);
      }
    }

    baseGeo.dispose();

    for (const [lobeKey, data] of Object.entries(regionBuckets) as Array<
      ['frontal' | 'parietal' | 'temporal' | 'occipital', { pos: number[]; sulcus: number[] }]
    >) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(data.pos, 3));
      geo.setAttribute('aSulcus', new THREE.Float32BufferAttribute(data.sulcus, 1));
      geo.computeVertexNormals();

      const mat = createNeuroShaderMaterial(BRAIN_REGIONS[lobeKey]);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData = {
        regionId: lobeKey,
        side: side < 0 ? 'Left' : 'Right',
      };
      atlasGroup.add(mesh);
      regionMeshes[lobeKey].push(mesh);
    }
  }

  // Cerebellum
  {
    const cerebGeo = new THREE.IcosahedronGeometry(0.62, detailScale < 1 ? 4 : 5);
    const pos = cerebGeo.attributes.position;
    const sulcusArr = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);

      const vermisPinch = 1.0 - 0.22 * Math.exp(-Math.pow(x / 0.14, 2));
      let px = x * 1.28;
      let py = y * 0.64 * vermisPinch;
      let pz = z * 0.78;

      const folia = 0.5 + 0.5 * Math.cos(py * 62.0 + Math.sin(px * 8.0) * 1.8);
      const ridge = Math.pow(folia, 1.3);
      const outLen = Math.hypot(px, py, pz) || 1;
      px += (px / outLen) * (ridge - 0.4) * 0.032;
      py += (py / outLen) * (ridge - 0.4) * 0.032;
      pz += (pz / outLen) * (ridge - 0.4) * 0.032;

      pos.setXYZ(i, px, py - 0.54, pz - 0.62);
      sulcusArr[i] = ridge;
    }
    cerebGeo.setAttribute('aSulcus', new THREE.Float32BufferAttribute(sulcusArr, 1));
    cerebGeo.computeVertexNormals();

    const cerebMat = createNeuroShaderMaterial(BRAIN_REGIONS.cerebellum);
    const cerebMesh = new THREE.Mesh(cerebGeo, cerebMat);
    cerebMesh.userData = { regionId: 'cerebellum', side: 'Bilateral' };
    atlasGroup.add(cerebMesh);
    regionMeshes.cerebellum.push(cerebMesh);
  }

  // Brainstem
  {
    const stemGeo = new THREE.CylinderGeometry(0.22, 0.14, 1.25, 36, 36);
    const pos = stemGeo.attributes.position;
    const sulcusArr = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);

      const t = (y + 0.625) / 1.25;
      const ponsBulge = Math.exp(-Math.pow((t - 0.58) / 0.2, 2));
      const radScale = 0.85 + 0.45 * ponsBulge + 0.22 * t;

      const px = x * radScale * 1.15;
      let pz = z * radScale + (z > 0 ? ponsBulge * 0.14 : 0.0);
      pz += (t - 0.5) * 0.24 - 0.12;
      const py = y - 0.72;

      const fiber = 0.5 + 0.5 * Math.cos(Math.atan2(x, z) * 14.0);
      sulcusArr[i] = 0.45 + 0.45 * fiber;
      pos.setXYZ(i, px, py, pz);
    }
    stemGeo.setAttribute('aSulcus', new THREE.Float32BufferAttribute(sulcusArr, 1));
    stemGeo.computeVertexNormals();

    const stemMat = createNeuroShaderMaterial(BRAIN_REGIONS.brainstem);
    const stemMesh = new THREE.Mesh(stemGeo, stemMat);
    stemMesh.userData = { regionId: 'brainstem', side: 'Midline' };
    atlasGroup.add(stemMesh);
    regionMeshes.brainstem.push(stemMesh);
  }

  // DTI White-Matter Pathways
  const tractGroup = new THREE.Group();
  tractGroup.userData.skipXRay = true;
  const tractMeshes: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial>[] = [];
  const tractDefinitions: Array<{ pts: [number, number, number][]; color: string }> = [
    { pts: [[-0.55, 0.35, 0.55], [-0.22, 0.52, 0.48], [0, 0.56, 0.45], [0.22, 0.52, 0.48], [0.55, 0.35, 0.55]], color: '#38bdf8' },
    { pts: [[-0.65, 0.42, 0.05], [-0.25, 0.62, 0.05], [0, 0.65, 0.05], [0.25, 0.62, 0.05], [0.65, 0.42, 0.05]], color: '#34d399' },
    { pts: [[-0.58, 0.32, -0.55], [-0.22, 0.48, -0.52], [0, 0.51, -0.5], [0.22, 0.48, -0.52], [0.58, 0.32, -0.55]], color: '#c084fc' },
    { pts: [[-0.45, 0.85, 0.15], [-0.28, 0.35, 0.02], [-0.12, -0.25, -0.05], [-0.05, -1.15, -0.18]], color: '#60a5fa' },
    { pts: [[0.45, 0.85, 0.15], [0.28, 0.35, 0.02], [0.12, -0.25, -0.05], [0.05, -1.15, -0.18]], color: '#60a5fa' },
    { pts: [[-0.68, 0.25, 0.55], [-0.78, 0.42, 0.05], [-0.75, 0.12, -0.35], [-0.62, -0.18, 0.08]], color: '#fbbf24' },
    { pts: [[0.68, 0.25, 0.55], [0.78, 0.42, 0.05], [0.75, 0.12, -0.35], [0.62, -0.18, 0.08]], color: '#fbbf24' },
    { pts: [[-0.38, -0.55, -0.65], [-0.18, -0.52, -0.32], [-0.06, -0.45, -0.08]], color: '#fb7185' },
    { pts: [[0.38, -0.55, -0.65], [0.18, -0.52, -0.32], [0.06, -0.45, -0.08]], color: '#fb7185' },
  ];

  for (const def of tractDefinitions) {
    const curve = new THREE.CatmullRomCurve3(def.pts.map((p) => new THREE.Vector3(...p)));
    const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.014, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.userData.skipXRay = true;
    tractGroup.add(tubeMesh);
    tractMeshes.push(tubeMesh);
  }

  atlasGroup.add(tractGroup);
  return { atlasGroup, regionMeshes, tractGroup, tractMeshes };
}

function disposeObject3DResources(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if ('material' in mesh && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        m.dispose();
      }
    }
  });
}

const DEFAULT_CAM_POS = new THREE.Vector3(3.15, 1.35, 3.45);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0, -0.05, 0);
const _tempTargetPos = new THREE.Vector3();
const _ndc = new THREE.Vector2();

interface BrainViewportProps {
  topOffsetPx: number;
  explodePercent: number;
  onExplodePercentChange: (pct: number) => void;
  onSelectedRegionChange: (partId: string | null) => void;
}

export function BrainViewport({
  topOffsetPx,
  explodePercent,
  onExplodePercentChange,
  onSelectedRegionChange,
}: BrainViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const [mode, setMode] = useState<BrainVisualMode>('tissue');
  const [compLayout, setCompLayout] = useState<CompareLayout>('overlay');
  const [activeRegionId, setActiveRegionId] = useState<BrainRegionId>('frontal');
  const [isPinned, setIsPinned] = useState<boolean>(false);
  const [opacityPercent, setOpacityPercent] = useState<number>(100);
  const [pulsePercent, setPulsePercent] = useState<number>(65);
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showTracts, setShowTracts] = useState<boolean>(true);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [blendBPercent, setBlendBPercent] = useState<number>(50);
  const [fileNameA, setFileNameA] = useState<string>('Procedural Atlas');
  const [fileNameB, setFileNameB] = useState<string>('fMRI Activation');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);

  const [hoverTip, setHoverTip] = useState<{
    visible: boolean;
    x: number;
    y: number;
    text: string;
    colorHex: string;
  }>({ visible: false, x: 0, y: 0, text: '', colorHex: '#38bdf8' });

  const [toast, setToast] = useState<{
    visible: boolean;
    message: string;
    tone: 'info' | 'success' | 'error';
  }>({ visible: false, message: '', tone: 'info' });
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'error' = 'info') => {
      setToast({ visible: true, message, tone });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => ({ ...prev, visible: false }));
      }, 3200);
    },
    [],
  );

  // Synced refs for animation loop without remounting WebGL
  const explodeFactorRef = useRef(explodePercent / 100);
  explodeFactorRef.current = explodePercent / 100;

  const isPinnedRef = useRef(isPinned);
  isPinnedRef.current = isPinned;

  const selectedRegionRef = useRef<BrainRegionId>(activeRegionId);
  selectedRegionRef.current = activeRegionId;

  const hoveredRegionRef = useRef<BrainRegionId | null>(null);

  const pulseIntensityRef = useRef(pulsePercent / 100);
  pulseIntensityRef.current = pulsePercent / 100;

  const wireframeRef = useRef(wireframe);
  wireframeRef.current = wireframe;

  const blendBRef = useRef(blendBPercent / 100);
  blendBRef.current = blendBPercent / 100;

  const onSelectedRegionChangeRef = useRef(onSelectedRegionChange);
  onSelectedRegionChangeRef.current = onSelectedRegionChange;
  const { registerGestureListener } = useHandControl();
  const { cameraBackdrop, floorReticle, xRay, dropInAnimation, liveArActive } = useAROptions();

  const floorReticleRef = useRef(floorReticle);
  floorReticleRef.current = floorReticle;
  const xRayRef = useRef(xRay);
  xRayRef.current = xRay;
  const dropInRef = useRef(dropInAnimation);
  dropInRef.current = dropInAnimation;
  const liveArActiveRef = useRef(liveArActive);
  liveArActiveRef.current = liveArActive;

  const controllerRef = useRef<{
    applyMode: (m: BrainVisualMode) => void;
    applyCompareLayout: (l: CompareLayout) => void;
    applyOpacity: (op: number) => void;
    applyPulse: (p: number) => void;
    applyWireframe: (wf: boolean) => void;
    applyShowTracts: (show: boolean) => void;
    applyAutoRotate: (rot: boolean) => void;
    applyBlendB: (b: number) => void;
    resetCamera: () => void;
    smoothResetView: () => void;
    syncFloorReticle: (visible: boolean) => void;
    syncXRay: (enabled: boolean) => void;
    syncDropIn: (enabled: boolean) => void;
    syncLiveAr: (active: boolean) => void;
    loadCustomFile: (file: File, slot: 'A' | 'B') => Promise<void>;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const initialW = Math.max(1, container.clientWidth);
    const initialH = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(42, initialW / initialH, 0.1, 100);
    camera.position.copy(DEFAULT_CAM_POS);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(initialW, initialH);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.rotateSpeed = 0.78;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.75;
    controls.minDistance = 1.65;
    controls.maxDistance = 12.0;
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.update();

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.65));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-5, 2, -4);
    scene.add(rimLight);

    const bottomFill = new THREE.DirectionalLight(0x818cf8, 0.45);
    bottomFill.position.set(0, -5, 2);
    scene.add(bottomFill);

    const gridHelper = new THREE.GridHelper(9, 24, 0x1e3a8a, 0x0f172a);
    gridHelper.position.y = -1.65;
    (gridHelper.material as THREE.Material).transparent = true;
    (gridHelper.material as THREE.Material).opacity = 0.35;
    scene.add(gridHelper);

    const brainRoot = new THREE.Group();
    scene.add(brainRoot);

    const detailScale = isSoftwareGl ? 0.8 : 1;
    const { atlasGroup, regionMeshes, tractGroup, tractMeshes } =
      buildProceduralBrainAtlas(detailScale);
    brainRoot.add(atlasGroup);

    const datasetBWrapper = new THREE.Group();
    const {
      atlasGroup: defaultDatasetBGroup,
      regionMeshes: datasetBMeshes,
      tractMeshes: datasetBTractMeshes,
    } = buildProceduralBrainAtlas(detailScale);
    for (const mesh of Object.values(datasetBMeshes).flat()) {
      mesh.material.uniforms.uMode.value = 1.0;
      mesh.material.uniforms.uOpacity.value = 0.5;
      mesh.material.depthWrite = false;
    }
    datasetBWrapper.add(defaultDatasetBGroup);
    datasetBWrapper.visible = false;
    brainRoot.add(datasetBWrapper);

    const reticle = createFloorReticle(2.35);
    reticle.group.visible = floorReticleRef.current;
    reticle.positionBelowObject(atlasGroup, 0.12, 2.35);
    scene.add(reticle.group);

    const xraySavedMap = createXRayMaterialMap();
    if (xRayRef.current) {
      applyXRayToObject(brainRoot, true, xraySavedMap);
    }

    const smoothReset = createSmoothResetController();
    const dropIn = createDropInAnimator();
    if (dropInRef.current) {
      dropIn.trigger(brainRoot, reticle);
    }

    let customModelA: THREE.Group | null = null;
    let customModelB: THREE.Group | null = null;
    let currentMode: BrainVisualMode = 'tissue';
    let currentCompLayout: CompareLayout = 'overlay';
    let cameraAnimating = false;
    const targetCamPos = DEFAULT_CAM_POS.clone();
    const targetCamLook = DEFAULT_CAM_TARGET.clone();

    const updateComparisonTransforms = () => {
      const containerA: THREE.Object3D = customModelA || atlasGroup;
      const containerB: THREE.Object3D = datasetBWrapper;
      if (currentMode === 'compare' && currentCompLayout === 'side') {
        containerA.position.set(-1.55, 0, 0);
        containerB.position.set(1.55, 0, 0);
      } else {
        containerA.position.set(0, 0, 0);
        containerB.position.set(0, 0, 0);
      }
    };

    const normalizeImportedObject = (
      object3D: THREE.Object3D,
      tintHex: string,
      opacityVal: number,
    ): THREE.Group => {
      const box = new THREE.Box3().setFromObject(object3D);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      const scale = 2.5 / maxDim;

      const wrapper = new THREE.Group();
      object3D.position.sub(center);
      object3D.scale.multiplyScalar(scale);

      object3D.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.computeVertexNormals();
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(tintHex),
            roughness: 0.38,
            metalness: 0.08,
            clearcoat: 0.35,
            transparent: true,
            opacity: opacityVal,
            wireframe: wireframeRef.current,
          });
        }
      });

      wrapper.add(object3D);
      return wrapper;
    };

    const interactableMeshes = Object.values(regionMeshes).flat();

    controllerRef.current = {
      applyMode: (newMode: BrainVisualMode) => {
        currentMode = newMode;
        const modeVal =
          newMode === 'anatomical'
            ? 0.0
            : newMode === 'functional'
              ? 1.0
              : newMode === 'tissue'
                ? 2.0
                : 0.0;
        for (const mesh of interactableMeshes) {
          mesh.material.uniforms.uMode.value = modeVal;
        }
        datasetBWrapper.visible = newMode === 'compare';
        updateComparisonTransforms();
      },
      applyCompareLayout: (layout: CompareLayout) => {
        currentCompLayout = layout;
        updateComparisonTransforms();
      },
      applyOpacity: (op: number) => {
        for (const mesh of interactableMeshes) {
          mesh.material.uniforms.uOpacity.value = op;
        }
      },
      applyPulse: (p: number) => {
        for (const mesh of [
          ...interactableMeshes,
          ...Object.values(datasetBMeshes).flat(),
        ]) {
          mesh.material.uniforms.uPulseIntensity.value = p;
        }
      },
      applyWireframe: (wf: boolean) => {
        for (const mesh of [
          ...interactableMeshes,
          ...Object.values(datasetBMeshes).flat(),
        ]) {
          mesh.material.wireframe = wf;
        }
        for (const model of [customModelA, customModelB]) {
          if (!model) continue;
          model.traverse((c) => {
            const m = c as THREE.Mesh;
            if (m.isMesh && m.material) {
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              for (const mat of mats) {
                (mat as THREE.MeshPhysicalMaterial).wireframe = wf;
              }
            }
          });
        }
      },
      applyShowTracts: (show: boolean) => {
        tractGroup.visible = show;
      },
      applyAutoRotate: (rot: boolean) => {
        controls.autoRotate = rot;
        controls.autoRotateSpeed = 1.2;
      },
      applyBlendB: (b: number) => {
        for (const mesh of Object.values(datasetBMeshes).flat()) {
          mesh.material.uniforms.uOpacity.value = b;
        }
        if (customModelB) {
          customModelB.traverse((c) => {
            const m = c as THREE.Mesh;
            if (m.isMesh && m.material) {
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              for (const mat of mats) {
                mat.opacity = b;
              }
            }
          });
        }
      },
      resetCamera: () => {
        smoothReset.cancel();
        if (isSoftwareGl) {
          camera.position.copy(DEFAULT_CAM_POS);
          controls.target.copy(DEFAULT_CAM_TARGET);
          controls.update();
          cameraAnimating = false;
        } else {
          cameraAnimating = true;
          targetCamPos.copy(DEFAULT_CAM_POS);
          targetCamLook.copy(DEFAULT_CAM_TARGET);
        }
        controls.autoRotate = false;
        setAutoRotate(false);
        showToast('Camera reset to stereotaxic default', 'info');
      },
      smoothResetView: () => {
        cameraAnimating = false;
        controls.autoRotate = false;
        setAutoRotate(false);
        smoothReset.start(camera, controls, DEFAULT_CAM_POS, DEFAULT_CAM_TARGET, isSoftwareGl);
      },
      syncFloorReticle: (visible: boolean) => {
        reticle.group.visible = visible;
      },
      syncXRay: (enabled: boolean) => {
        applyXRayToObject(brainRoot, enabled, xraySavedMap);
        if (!enabled && wireframeRef.current) {
          controllerRef.current?.applyWireframe(true);
        }
      },
      syncDropIn: (enabled: boolean) => {
        if (!enabled) {
          dropIn.resetImmediate(brainRoot, reticle);
        }
      },
      syncLiveAr: (active: boolean) => {
        liveArActiveRef.current = active;
        if (!active) {
          stepLiveArBob(performance.now(), brainRoot, false, 0);
        }
      },
      loadCustomFile: async (file: File, slot: 'A' | 'B') => {
        const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
        const tintHex = slot === 'A' ? '#38bdf8' : '#fb7185';
        try {
          let loadedObject: THREE.Object3D | null = null;
          if (ext === 'obj') {
            loadedObject = new OBJLoader().parse(await file.text());
          } else if (ext === 'stl') {
            const geo = new STLLoader().parse(await file.arrayBuffer());
            loadedObject = new THREE.Mesh(geo);
          } else if (ext === 'glb' || ext === 'gltf') {
            const buffer = await file.arrayBuffer();
            loadedObject = await new Promise<THREE.Object3D>((resolve, reject) => {
              new GLTFLoader().parse(buffer, '', (gltf) => resolve(gltf.scene), reject);
            });
          } else if (ext === 'json') {
            const json = JSON.parse(await file.text()) as {
              metadata?: unknown;
              object?: unknown;
              vertices?: number[];
              nodes?: Array<{ x?: number; y?: number; z?: number }>;
            };
            if (json.metadata && json.object) {
              loadedObject = new THREE.ObjectLoader().parse(json);
            } else if (Array.isArray(json.vertices) || Array.isArray(json.nodes)) {
              const pts =
                json.vertices ??
                json.nodes!.flatMap((n) => [n.x || 0, n.y || 0, n.z || 0]);
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
              loadedObject = new THREE.Points(
                geo,
                new THREE.PointsMaterial({
                  color: tintHex,
                  size: 0.06,
                  transparent: true,
                  opacity: 0.9,
                }),
              );
            } else {
              throw new Error('Unsupported JSON structure');
            }
          } else {
            throw new Error('Unsupported format');
          }

          const normalized = normalizeImportedObject(
            loadedObject,
            tintHex,
            slot === 'B' ? blendBRef.current : 0.85,
          );
          if (slot === 'A') {
            if (customModelA) {
              brainRoot.remove(customModelA);
              disposeObject3DResources(customModelA);
            }
            atlasGroup.visible = false;
            customModelA = normalized;
            brainRoot.add(normalized);
            setFileNameA(file.name);
          } else {
            if (customModelB) {
              datasetBWrapper.remove(customModelB);
              disposeObject3DResources(customModelB);
            }
            defaultDatasetBGroup.visible = false;
            customModelB = normalized;
            datasetBWrapper.add(normalized);
            setFileNameB(file.name);
            setMode('compare');
            currentMode = 'compare';
            for (const mesh of interactableMeshes) {
              mesh.material.uniforms.uMode.value = 0.0;
            }
            datasetBWrapper.visible = true;
          }
          updateComparisonTransforms();
          showToast(`Loaded ${file.name} into Dataset ${slot}`, 'success');
        } catch (err) {
          console.error(err);
          showToast(
            `Could not parse ${file.name}. Ensure valid OBJ, STL, GLB, or JSON.`,
            'error',
          );
        }
      },
    };

    // Raycasting & Pointer Events
    const raycaster = new THREE.Raycaster();
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastHoverCheck = 0;

    const onPointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      cameraAnimating = false;
      smoothReset.cancel();
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 30) {
        if (hoveredRegionRef.current) {
          const rect = container.getBoundingClientRect();
          setHoverTip((prev) =>
            prev.visible
              ? {
                  ...prev,
                  x: e.clientX - rect.left + 14,
                  y: e.clientY - rect.top + 14,
                }
              : prev,
          );
        }
        return;
      }
      lastHoverCheck = now;

      const rect = renderer.domElement.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(_ndc, camera);
      const intersects = raycaster.intersectObjects(interactableMeshes, false);

      if (intersects.length > 0 && atlasGroup.visible) {
        const hitMesh = intersects[0].object;
        const regId = hitMesh.userData.regionId as BrainRegionId;
        const side = hitMesh.userData.side as string;
        hoveredRegionRef.current = regId;
        renderer.domElement.style.cursor = 'pointer';

        const reg = BRAIN_REGIONS[regId];
        setHoverTip({
          visible: true,
          x: e.clientX - rect.left + 14,
          y: e.clientY - rect.top + 14,
          text: `${reg.name} (${side})`,
          colorHex: reg.colorHex,
        });

        if (!isPinnedRef.current) {
          setActiveRegionId(regId);
        }
      } else {
        if (hoveredRegionRef.current !== null) {
          hoveredRegionRef.current = null;
          setHoverTip((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        }
        renderer.domElement.style.cursor = 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (dist < 5 && hoveredRegionRef.current) {
        const regId = hoveredRegionRef.current;
        setActiveRegionId(regId);
        setIsPinned(true);
        onSelectedRegionChangeRef.current(`brain_${regId}`);
        showToast(`Inspecting ${BRAIN_REGIONS[regId].name}`, 'info');
      }
    };

    const onPointerLeave = () => {
      hoveredRegionRef.current = null;
      setHoverTip((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        controllerRef.current?.resetCamera();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const handleResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    const onControlsStart = () => {
      cameraAnimating = false;
      smoothReset.cancel();
    };
    controls.addEventListener('start', onControlsStart);

    const unregisterHandGesture = registerGestureListener((delta) => {
      cameraAnimating = false;
      smoothReset.cancel();
      applyThreeOrbitGesture(camera, controls, delta);
    });

    // Animation loop with software-WebGL afterDraw pacing
    let disposed = false;
    let frameId = 0;
    const startTime = performance.now();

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

    function tick() {
      if (disposed) return;
      const elapsed = (performance.now() - startTime) / 1000;

      for (const [regId, meshes] of Object.entries(regionMeshes) as Array<
        [BrainRegionId, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]]
      >) {
        const reg = BRAIN_REGIONS[regId];
        const targetHover = hoveredRegionRef.current === regId ? 1.0 : 0.0;
        const targetSelect =
          isPinnedRef.current && selectedRegionRef.current === regId ? 1.0 : 0.0;
        _tempTargetPos.copy(reg.explodeDir).multiplyScalar(explodeFactorRef.current);

        for (const mesh of meshes) {
          mesh.material.uniforms.uTime.value = elapsed;
          mesh.material.uniforms.uHover.value +=
            (targetHover - mesh.material.uniforms.uHover.value) * 0.15;
          mesh.material.uniforms.uSelected.value +=
            (targetSelect - mesh.material.uniforms.uSelected.value) * 0.15;
          mesh.position.lerp(_tempTargetPos, 0.12);
        }
      }

      for (const [regId, meshes] of Object.entries(datasetBMeshes) as Array<
        [BrainRegionId, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]]
      >) {
        const reg = BRAIN_REGIONS[regId];
        _tempTargetPos.copy(reg.explodeDir).multiplyScalar(explodeFactorRef.current);
        for (const mesh of meshes) {
          mesh.material.uniforms.uTime.value = elapsed;
          mesh.position.lerp(_tempTargetPos, 0.12);
        }
      }

      for (let idx = 0; idx < tractMeshes.length; idx++) {
        const tube = tractMeshes[idx];
        tube.material.opacity =
          (0.35 + 0.3 * Math.sin(elapsed * 3.0 + idx)) *
          (0.4 + 0.6 * pulseIntensityRef.current);
      }

      if (cameraAnimating) {
        camera.position.lerp(targetCamPos, 0.08);
        controls.target.lerp(targetCamLook, 0.08);
        if (camera.position.distanceTo(targetCamPos) < 0.01) {
          camera.position.copy(targetCamPos);
          controls.target.copy(targetCamLook);
          cameraAnimating = false;
        }
      }

      const nowMs = performance.now();
      smoothReset.step(nowMs, camera, controls);
      dropIn.step(nowMs, brainRoot, reticle);
      stepLiveArBob(nowMs, brainRoot, liveArActiveRef.current && !isSoftwareGl, 0);

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }

      unregisterHandGesture();
      controls.removeEventListener('start', onControlsStart);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', onKeyDown);

      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      controls.dispose();
      reticle.dispose();
      gridHelper.dispose();

      for (const mesh of Object.values(regionMeshes).flat()) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      for (const mesh of tractMeshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      for (const mesh of Object.values(datasetBMeshes).flat()) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      for (const mesh of datasetBTractMeshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      if (customModelA) disposeObject3DResources(customModelA);
      if (customModelB) disposeObject3DResources(customModelB);

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, [showToast]);

  const handleSelectMode = (nextMode: BrainVisualMode) => {
    setMode(nextMode);
    controllerRef.current?.applyMode(nextMode);
    const modeLabels: Record<BrainVisualMode, string> = {
      anatomical: 'Anatomical Lobe Parcellation Mode',
      functional: 'Functional Connectivity & BOLD Neural Activity',
      tissue: 'Realistic Cortical Gray/White Matter Shader',
      compare: 'Multi-Dataset 3D Comparison Mode Active',
    };
    showToast(modeLabels[nextMode], 'info');
  };

  const handleSelectRegion = (regId: BrainRegionId, pin = true) => {
    setActiveRegionId(regId);
    setIsPinned(pin);
    onSelectedRegionChange(pin ? `brain_${regId}` : null);
  };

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

  const activeRegion = BRAIN_REGIONS[activeRegionId];
  const overlayTopPx = Math.max(76, topOffsetPx + 8);
  const backdropActive = cameraBackdrop !== 'off';

  return (
    <div
      className={`relative z-10 w-full h-full overflow-hidden text-slate-200 select-none ${
        backdropActive
          ? 'bg-transparent'
          : 'bg-[radial-gradient(circle_at_50%_45%,#101935_0%,#060913_72%,#03050a_100%)]'
      }`}
    >
      {/* 3D WebGL Viewport Container */}
      <div
        ref={containerRef}
        data-testid="brain-viewport"
        className="relative w-full h-full"
      />

      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#060913]/95 text-slate-200 text-sm">
          3D graphics context interrupted. Restoring studio viewport...
        </div>
      )}

      {/* Top Mode & Camera Bar positioned below main site navigation */}
      <div
        style={{ top: `${overlayTopPx}px` }}
        className="pointer-events-none absolute inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-400/15 bg-[#0b1120]/95 px-3 py-1.5 shadow-xl">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/30 bg-sky-500/20 text-sky-400">
            <Brain className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <span>NeuroVista</span>
              <span className="rounded border border-sky-400/20 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] text-sky-400">
                3D ATLAS
              </span>
            </div>
            <p className="hidden text-[10px] text-slate-400 sm:block">
              MNI-152 Cortical Parcellation &amp; Comparison
            </p>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border border-slate-400/15 bg-[#0b1120]/95 p-1 shadow-xl">
          <button
            type="button"
            onClick={() => handleSelectMode('tissue')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'tissue'
                ? 'border-sky-400/35 bg-sky-500/20 text-sky-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Dna className="h-3.5 w-3.5" />
            <span>Cortical Tissue</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectMode('anatomical')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'anatomical'
                ? 'border-sky-400/35 bg-sky-500/20 text-sky-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Anatomical Lobes</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectMode('functional')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'functional'
                ? 'border-sky-400/35 bg-sky-500/20 text-sky-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Neural Activity</span>
          </button>
          <div className="mx-0.5 h-4 w-px bg-slate-700/70" />
          <button
            type="button"
            onClick={() => handleSelectMode('compare')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'compare'
                ? 'border-indigo-400/35 bg-indigo-500/20 text-indigo-300'
                : 'border-transparent text-slate-400 hover:text-indigo-300'
            }`}
          >
            <GitCompareArrows className="h-3.5 w-3.5" />
            <span>Compare Datasets</span>
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-slate-400/15 bg-[#0b1120]/95 p-1 shadow-xl">
          <button
            type="button"
            title="Reset Camera View (R)"
            onClick={() => controllerRef.current?.resetCamera()}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800/80 hover:text-white"
          >
            <Crosshair className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">Reset View</span>
          </button>
          <button
            type="button"
            title="Toggle Turntable Orbit"
            aria-pressed={autoRotate}
            onClick={() => {
              const next = !autoRotate;
              setAutoRotate(next);
              controllerRef.current?.applyAutoRotate(next);
            }}
            className={`cursor-pointer rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors ${
              autoRotate
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-white'
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Toggle Studio Controls"
            onClick={() => setSidebarOpen((prev) => !prev)}
            className="cursor-pointer rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800/80 hover:text-white lg:hidden"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Toast Notification */}
      <div
        className={`pointer-events-none absolute left-1/2 z-40 -translate-x-1/2 transition-all duration-300 ${
          toast.visible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
        }`}
        style={{ top: `${overlayTopPx + 54}px` }}
      >
        <div className="flex items-center gap-2 rounded-xl border border-sky-400/30 bg-[#0b1120]/95 px-4 py-2 text-xs font-medium text-slate-100 shadow-2xl">
          {toast.tone === 'success' ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          ) : toast.tone === 'error' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
          ) : (
            <Info className="h-3.5 w-3.5 text-sky-400" />
          )}
          <span>{toast.message}</span>
        </div>
      </div>

      {/* Left Studio Controls Sidebar */}
      <aside
        style={{ top: `${overlayTopPx + 56}px` }}
        className={`pointer-events-none absolute bottom-12 left-3 z-10 flex w-72 flex-col gap-3 transition-transform duration-300 sm:w-80 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-[120%] lg:translate-x-0'
        }`}
      >
        <div className="pointer-events-auto flex max-h-full flex-col gap-3.5 overflow-y-auto rounded-2xl border border-slate-400/15 bg-[#0b1120]/95 p-4 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
            <span className="flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-300 uppercase">
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
              Visualization Controls
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-300">
                Anatomical Dissection (Explode)
              </span>
              <span className="font-mono text-sky-400">{explodePercent}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={explodePercent}
              onChange={(e) => onExplodePercentChange(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer accent-sky-400"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-300">
                Cortical Tissue Opacity
              </span>
              <span className="font-mono text-sky-400">{opacityPercent}%</span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              value={opacityPercent}
              onChange={(e) => {
                const v = Number(e.target.value);
                setOpacityPercent(v);
                controllerRef.current?.applyOpacity(v / 100);
              }}
              className="h-1.5 w-full cursor-pointer accent-sky-400"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-300">
                Synaptic Activity Pulse
              </span>
              <span className="font-mono text-indigo-400">{pulsePercent}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={pulsePercent}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPulsePercent(v);
                controllerRef.current?.applyPulse(v / 100);
              }}
              className="h-1.5 w-full cursor-pointer accent-indigo-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const next = !wireframe;
                setWireframe(next);
                controllerRef.current?.applyWireframe(next);
              }}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                wireframe
                  ? 'border-sky-400/35 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700/60 bg-slate-900/70 text-slate-300 hover:bg-slate-800/90'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5 text-sky-400" />
              <span>Wireframe</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !showTracts;
                setShowTracts(next);
                controllerRef.current?.applyShowTracts(next);
              }}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                showTracts
                  ? 'border-sky-400/35 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700/60 bg-slate-900/70 text-slate-300 hover:bg-slate-800/90'
              }`}
            >
              <Network className="h-3.5 w-3.5 text-sky-400" />
              <span>Pathways</span>
            </button>
          </div>

          <div className="border-t border-slate-800/80 pt-2">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Cortical &amp; Subcortical Regions
              </span>
              {isPinned && (
                <button
                  type="button"
                  onClick={() => handleSelectRegion('frontal', false)}
                  className="cursor-pointer text-[11px] text-sky-400 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {REGION_LIST.map((reg) => {
                const isActive = reg.id === activeRegionId;
                return (
                  <button
                    key={reg.id}
                    type="button"
                    onClick={() => handleSelectRegion(reg.id, true)}
                    onMouseEnter={() => {
                      if (!isPinned) setActiveRegionId(reg.id);
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                      isActive
                        ? 'border-sky-400/30 bg-sky-500/15 text-white'
                        : 'border-transparent text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: reg.colorHex,
                          boxShadow: `0 0 8px ${reg.colorHex}80`,
                        }}
                      />
                      <span className="truncate">{reg.name}</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {reg.brodmann.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-800/80 pt-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                <FileUp className="h-3.5 w-3.5 text-indigo-400" />
                Dataset / Mesh Comparison
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                .OBJ .STL .GLB .JSON
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800/80 bg-slate-950/70 p-1">
              <button
                type="button"
                onClick={() => {
                  setCompLayout('overlay');
                  controllerRef.current?.applyCompareLayout('overlay');
                }}
                className={`flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  compLayout === 'overlay'
                    ? 'border-indigo-400/30 bg-indigo-500/25 text-indigo-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Copy className="h-3 w-3" />
                <span>Overlay Align</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCompLayout('side');
                  controllerRef.current?.applyCompareLayout('side');
                }}
                className={`flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  compLayout === 'side'
                    ? 'border-indigo-400/30 bg-indigo-500/25 text-indigo-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Columns className="h-3 w-3" />
                <span>Side-by-Side</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="group flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-sky-500/40 bg-slate-900/70 p-2 text-center transition-colors hover:border-sky-400 hover:bg-slate-800/90">
                <Upload className="h-3.5 w-3.5 text-sky-400" />
                <span className="text-[11px] font-semibold text-slate-200">
                  Dataset A
                </span>
                <span className="w-full truncate text-[10px] text-slate-400">
                  {fileNameA}
                </span>
                <input
                  type="file"
                  accept=".obj,.stl,.glb,.gltf,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.currentTarget.value = '';
                    if (f) void controllerRef.current?.loadCustomFile(f, 'A');
                  }}
                />
              </label>

              <label className="group flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-rose-500/40 bg-slate-900/70 p-2 text-center transition-colors hover:border-rose-400 hover:bg-slate-800/90">
                <Upload className="h-3.5 w-3.5 text-rose-400" />
                <span className="text-[11px] font-semibold text-slate-200">
                  Dataset B
                </span>
                <span className="w-full truncate text-[10px] text-slate-400">
                  {fileNameB}
                </span>
                <input
                  type="file"
                  accept=".obj,.stl,.glb,.gltf,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.currentTarget.value = '';
                    if (f) void controllerRef.current?.loadCustomFile(f, 'B');
                  }}
                />
              </label>
            </div>

            <div className="space-y-1 pt-0.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">
                  Dataset B Opacity / Balance
                </span>
                <span className="font-mono text-rose-400">{blendBPercent}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={blendBPercent}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setBlendBPercent(v);
                  controllerRef.current?.applyBlendB(v / 100);
                }}
                className="h-1.5 w-full cursor-pointer accent-rose-400"
              />
            </div>
          </div>
        </div>
      </aside>

      {/* Right Region Inspector HUD */}
      <aside
        style={{ top: `${overlayTopPx + 56}px` }}
        className="pointer-events-none absolute right-3 z-20 hidden w-80 sm:block lg:w-96"
      >
        <div className="pointer-events-auto rounded-2xl border border-sky-400/25 bg-[#0b1120]/95 p-5 shadow-2xl">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-3">
              <span
                className="h-10 w-3.5 rounded-full"
                style={{
                  backgroundColor: activeRegion.colorHex,
                  boxShadow: `0 0 14px ${activeRegion.colorHex}`,
                }}
              />
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded border border-sky-400/25 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] tracking-wider text-sky-300 uppercase">
                    {activeRegion.badge}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {activeRegion.hemisphere}
                  </span>
                </div>
                <h2 className="mt-0.5 text-lg font-bold tracking-tight text-white">
                  {activeRegion.name}
                </h2>
              </div>
            </div>
            <button
              type="button"
              title="Pin / Unpin Region"
              onClick={() => handleSelectRegion(activeRegionId, !isPinned)}
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border transition-colors ${
                isPinned
                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-400'
                  : 'border-slate-700/70 bg-slate-900/80 text-slate-400 hover:text-sky-400'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="my-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2">
              <div className="text-[10px] text-slate-400 uppercase">Cortical Vol</div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-slate-100">
                {activeRegion.volume}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2">
              <div className="text-[10px] text-slate-400 uppercase">Brodmann</div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-sky-300">
                {activeRegion.brodmann}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2">
              <div className="text-[10px] text-slate-400 uppercase">Activity Hz</div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-emerald-400">
                {activeRegion.freq}
              </div>
            </div>
          </div>

          <p className="mb-3.5 text-xs leading-relaxed text-slate-300">
            {activeRegion.description}
          </p>

          <div className="mb-3.5 space-y-2">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              Primary Cognitive &amp; Physiological Functions
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {activeRegion.functions.map((fn) => (
                <span
                  key={fn}
                  className="rounded-lg border border-slate-700/70 bg-slate-900/90 px-2 py-1 text-[11px] font-medium text-slate-200"
                >
                  {fn}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-indigo-300 uppercase">
              <Network className="h-3.5 w-3.5 text-indigo-400" />
              Key Neural Pathways &amp; Tracts
            </h3>
            <ul className="list-inside list-disc space-y-1 text-xs text-slate-300 marker:text-indigo-400">
              {activeRegion.pathways.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        </div>
      </aside>

      {/* Hover Tooltip */}
      {hoverTip.visible && (
        <div
          style={{ left: `${hoverTip.x}px`, top: `${hoverTip.y}px` }}
          className="pointer-events-none absolute z-30 flex items-center gap-2 rounded-lg border border-sky-400/40 bg-[#0b1120]/95 px-3 py-1.5 text-xs font-medium text-white shadow-lg"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: hoverTip.colorHex }}
          />
          <span>{hoverTip.text}</span>
        </div>
      )}

      {/* Bottom Controls Hint Bar */}
      <footer className="pointer-events-none absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-10 flex items-center justify-between">
        <div className="pointer-events-auto mx-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-slate-400/15 bg-[#0b1120]/95 px-3.5 py-1.5 text-[11px] text-slate-400 sm:mx-0">
          <span className="flex items-center gap-1.5">
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
              LMB Drag
            </kbd>{' '}
            Orbit
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
              Scroll
            </kbd>{' '}
            Zoom
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
              RMB Drag
            </kbd>{' '}
            Pan
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
              Click Lobe
            </kbd>{' '}
            Inspect
          </span>
        </div>
      </footer>
    </div>
  );
}
