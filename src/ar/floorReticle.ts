import * as THREE from 'three';

export interface FloorReticleHandle {
  group: THREE.Group;
  setOpacityScale: (alpha: number) => void;
  positionBelowObject: (
    obj: THREE.Object3D,
    clearance?: number,
    fixedRadius?: number,
  ) => void;
  dispose: () => void;
}

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();

export function createFloorReticle(baseRadius = 2.4): FloorReticleHandle {
  const group = new THREE.Group();
  group.name = '__ar_floor_reticle__';
  group.userData.isFloorReticle = true;
  group.visible = false;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: Array<{ mat: THREE.Material; baseOpacity: number }> = [];

  const addRing = (
    innerRatio: number,
    outerRatio: number,
    segments: number,
    colorHex: number,
    baseOpacity: number,
  ) => {
    const geo = new THREE.RingGeometry(
      baseRadius * innerRatio,
      baseRadius * outerRatio,
      segments,
    );
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.isFloorReticle = true;
    mesh.renderOrder = -2;
    geometries.push(geo);
    materials.push({ mat, baseOpacity });
    group.add(mesh);
  };

  // Muted slate & cyan concentric grounding rings
  addRing(0.985, 1.0, 80, 0x7dd3fc, 0.22);
  addRing(0.68, 0.692, 64, 0x94a3b8, 0.17);
  addRing(0.34, 0.35, 48, 0x7dd3fc, 0.15);

  // Delicate radial ticks and cardinal center crosshairs
  const tickPts: number[] = [];
  const tickCount = 24;
  for (let i = 0; i < tickCount; i++) {
    const angle = (i / tickCount) * Math.PI * 2;
    const isCardinal = i % 6 === 0;
    const r0 = baseRadius * (isCardinal ? 0.86 : 0.93);
    const r1 = baseRadius * (isCardinal ? 1.03 : 0.985);
    tickPts.push(
      Math.cos(angle) * r0,
      0.002,
      Math.sin(angle) * r0,
      Math.cos(angle) * r1,
      0.002,
      Math.sin(angle) * r1,
    );
  }

  // Subtle center crosshair ticks
  const chIn = baseRadius * 0.08;
  const chOut = baseRadius * 0.2;
  tickPts.push(
    -chOut, 0.002, 0, -chIn, 0.002, 0,
    chIn, 0.002, 0, chOut, 0.002, 0,
    0, 0.002, -chOut, 0, 0.002, -chIn,
    0, 0.002, chIn, 0, 0.002, chOut,
  );

  const ticksGeo = new THREE.BufferGeometry();
  ticksGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
  const ticksMat = new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const ticks = new THREE.LineSegments(ticksGeo, ticksMat);
  ticks.userData.isFloorReticle = true;
  ticks.renderOrder = -2;
  geometries.push(ticksGeo);
  materials.push({ mat: ticksMat, baseOpacity: 0.22 });
  group.add(ticks);

  return {
    group,
    setOpacityScale: (alpha: number) => {
      const clamped = Math.max(0, Math.min(1, alpha));
      for (const entry of materials) {
        entry.mat.opacity = entry.baseOpacity * clamped;
      }
    },
    positionBelowObject: (obj, clearance = 0.035, fixedRadius) => {
      obj.updateMatrixWorld(true);
      _box.setFromObject(obj);
      if (_box.isEmpty()) return;
      _box.getCenter(_center);
      _box.getSize(_size);
      group.position.set(_center.x, _box.min.y - clearance, _center.z);
      if (fixedRadius !== undefined) {
        group.scale.setScalar(fixedRadius / baseRadius);
      } else {
        const horizSpan = Math.max(_size.x, _size.z);
        const targetRadius = Math.max(1.4, Math.min(6.5, horizSpan * 0.62));
        group.scale.setScalar(targetRadius / baseRadius);
      }
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const entry of materials) entry.mat.dispose();
    },
  };
}
