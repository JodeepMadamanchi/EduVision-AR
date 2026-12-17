import { useCallback, useEffect, useRef, useState } from 'react';
import { useAROptions } from '../ar/AROptionsContext';
import {
  useHandGestureListener,
  useHandResetListener,
} from '../hand/HandControlContext';

interface SiEngineViewportProps {
  topOffsetPx?: number;
}

interface StrokeSpec {
  id: string;
  num: string;
  label: string;
  title: string;
  description: string;
  activeParts: string;
}

const STROKES: readonly StrokeSpec[] = [
  {
    id: 'intake',
    num: '01',
    label: 'INTAKE',
    title: 'Intake',
    description:
      'The inlet valve opens. The piston moves down and draws the air–fuel mixture into the cylinder.',
    activeParts: 'Inlet valve',
  },
  {
    id: 'compression',
    num: '02',
    label: 'COMPRESSION',
    title: 'Compression',
    description:
      'Both valves close. The piston moves up and compresses the air–fuel mixture.',
    activeParts: 'Both valves closed',
  },
  {
    id: 'power',
    num: '03',
    label: 'POWER',
    title: 'Power',
    description:
      'The spark plug ignites the compressed mixture. Expanding gas pushes the piston down.',
    activeParts: 'Spark plug',
  },
  {
    id: 'exhaust',
    num: '04',
    label: 'EXHAUST',
    title: 'Exhaust',
    description:
      'The exhaust valve opens. The piston moves up and pushes burnt gas out.',
    activeParts: 'Exhaust valve',
  },
];

const PART_DESCRIPTIONS: Record<string, { title: string; text: string }> = {
  sparkPlug: {
    title: 'Spark plug',
    text: 'Creates the spark that ignites the compressed air–fuel mixture.',
  },
  inletValve: {
    title: 'Inlet valve',
    text: 'Opens to let fresh air–fuel mixture into the cylinder.',
  },
  exhaustValve: {
    title: 'Exhaust valve',
    text: 'Opens to let burnt gases leave the cylinder.',
  },
  piston: {
    title: 'Piston',
    text: 'Moves up and down as pressure changes inside the cylinder.',
  },
  crankshaft: {
    title: 'Crankshaft',
    text: 'Turns the piston’s up-and-down motion into rotation.',
  },
  cylinder: {
    title: 'Cylinder',
    text: 'Guides the piston and contains the air–fuel mixture.',
  },
  connectingRod: {
    title: 'Connecting rod',
    text: 'Transfers force from the piston to the crankshaft.',
  },
};

export function SiEngineViewport({ topOffsetPx = 92 }: SiEngineViewportProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { cameraBackdrop, dropInAnimation, liveArActive } = useAROptions();

  const [playing, setPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1.0);
  const [hudAngle, setHudAngle] = useState<number>(0);
  const [selectedPartKey, setSelectedPartKey] = useState<string | null>(null);
  const [dropInEntered, setDropInEntered] = useState<boolean>(() => !dropInAnimation);

  const backdropActiveRef = useRef(cameraBackdrop !== 'off');
  backdropActiveRef.current = cameraBackdrop !== 'off';
  const liveArActiveRef = useRef(liveArActive);
  liveArActiveRef.current = liveArActive;

  const simRef = useRef({
    angle: 0,
    playing: true,
    speed: 1.0,
    viewRot: -0.55,
    viewTilt: 0.18,
    zoom: 1.0,
    drag: false,
    lastX: 0,
    dragMoved: false,
    downX: 0,
    downY: 0,
    W: 640,
    H: 570,
    resetActive: false,
    resetStartMs: 0,
    resetFromRot: -0.55,
    resetFromTilt: 0.18,
    resetFromZoom: 1.0,
  });

  useEffect(() => {
    if (!dropInAnimation) {
      setDropInEntered(true);
      return;
    }
    const raf = requestAnimationFrame(() => {
      setDropInEntered(true);
    });
    return () => cancelAnimationFrame(raf);
  }, [dropInAnimation]);

  useHandGestureListener((delta) => {
    const sim = simRef.current;
    sim.resetActive = false;
    if (delta.mode === 'ROTATE') {
      sim.viewRot -= delta.deltaX * 3.0;
      sim.viewTilt = Math.max(-0.1, Math.min(0.55, sim.viewTilt + delta.deltaY * 1.6));
    }
    if (delta.mode === 'ZOOM' && delta.zoomScale !== 1) {
      sim.zoom = Math.max(0.75, Math.min(1.6, sim.zoom / delta.zoomScale));
    }
  });

  useHandResetListener(() => {
    const sim = simRef.current;
    sim.resetFromRot = sim.viewRot;
    sim.resetFromTilt = sim.viewTilt;
    sim.resetFromZoom = sim.zoom;
    sim.resetStartMs = performance.now();
    sim.resetActive = true;
  });

  useEffect(() => {
    simRef.current.playing = playing;
  }, [playing]);

  useEffect(() => {
    simRef.current.speed = speed;
  }, [speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const D = Math.min(window.devicePixelRatio || 1, 2);
      const W = rect.width;
      const H = rect.height;
      canvas.width = Math.max(1, Math.floor(W * D));
      canvas.height = Math.max(1, Math.floor(H * D));
      ctx.setTransform(D, 0, 0, D, 0, 0);
      simRef.current.W = W;
      simRef.current.H = H;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudSync = 0;

    let liveBobPx = 0;
    const project = (x: number, y: number, z: number): [number, number] => {
      const { viewRot, viewTilt, W, H } = simRef.current;
      const c = Math.cos(viewRot);
      const s = Math.sin(viewRot);
      const xx = x * c - z * s;
      const zz = x * s + z * c;
      const ct = Math.cos(viewTilt);
      return [
        W * 0.51 + xx * 83,
        H * 0.55 + liveBobPx - y * 83 + zz * ct * 28 + Math.sin(viewTilt) * y * 8,
      ];
    };

    const drawPoly = (
      pts: Array<[number, number, number]>,
      fill: string,
      stroke?: string,
      lineWidth = 1.4,
    ) => {
      if (pts.length === 0) return;
      ctx.beginPath();
      const [sx, sy] = project(pts[0][0], pts[0][1], pts[0][2]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < pts.length; i++) {
        const [px, py] = project(pts[i][0], pts[i][1], pts[i][2]);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    };

    const drawSeg = (
      a: [number, number, number],
      b: [number, number, number],
      stroke: string,
      lineWidth: number,
      cap: CanvasLineCap = 'round',
    ) => {
      const [x1, y1] = project(a[0], a[1], a[2]);
      const [x2, y2] = project(b[0], b[1], b[2]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = cap;
      ctx.stroke();
    };

    const drawLeaderLabel = (
      anchor: [number, number, number],
      offsetX: number,
      offsetY: number,
      text: string,
      align: CanvasTextAlign = 'left',
    ) => {
      const [ax, ay] = project(anchor[0], anchor[1], anchor[2]);
      const lx = ax + offsetX;
      const ly = ay + offsetY;
      const elbowX = lx + (align === 'left' ? -8 : 8);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(elbowX, ly);
      ctx.lineTo(lx, ly);
      ctx.strokeStyle = '#8093a0';
      ctx.lineWidth = 1.15;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ax, ay, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = '#eff7fb';
      ctx.fill();

      ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = '#eff7fb';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx + (align === 'left' ? 4 : -4), ly);
      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      const sim = simRef.current;
      if (sim.resetActive) {
        const t = Math.min(1, (now - sim.resetStartMs) / 450);
        const easeOut = 1 - Math.pow(1 - t, 3);
        sim.viewRot = sim.resetFromRot + (-0.55 - sim.resetFromRot) * easeOut;
        sim.viewTilt = sim.resetFromTilt + (0.18 - sim.resetFromTilt) * easeOut;
        sim.zoom = sim.resetFromZoom + (1.0 - sim.resetFromZoom) * easeOut;
        if (t >= 1) {
          sim.viewRot = -0.55;
          sim.viewTilt = 0.18;
          sim.zoom = 1.0;
          sim.resetActive = false;
        }
      }
      if (sim.playing) {
        sim.angle = (sim.angle + dt * 115 * sim.speed) % 720;
      }

      const normAngle = ((sim.angle % 720) + 720) % 720;
      if (now - lastHudSync > 45 || !sim.playing) {
        lastHudSync = now;
        setHudAngle(Math.round(normAngle));
      }

      const { W, H } = sim;
      const ph = Math.floor(normAngle / 180);
      const theta = (normAngle * Math.PI) / 180;

      ctx.clearRect(0, 0, W, H);
      liveBobPx = liveArActiveRef.current ? Math.sin(now * 0.0022) * 4.5 : 0;

      // Subtle atmospheric canvas background gradient (skipped when Camera Backdrop is active)
      if (!backdropActiveRef.current) {
        const bgGrad = ctx.createRadialGradient(
          W * 0.51,
          H * 0.48,
          20,
          W * 0.51,
          H * 0.52,
          Math.max(W, H) * 0.68,
        );
        bgGrad.addColorStop(0, '#13202f');
        bgGrad.addColorStop(1, '#0a1018');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);
      }

      ctx.save();
      if (sim.zoom !== 1) {
        ctx.translate(W * 0.51, H * 0.55 + liveBobPx);
        ctx.scale(sim.zoom, sim.zoom);
        ctx.translate(-W * 0.51, -(H * 0.55 + liveBobPx));
      }

      // 1. Ground shadow ellipse
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(W * 0.51, H * 0.79, 160, 30, 0, 0, Math.PI * 2);
      ctx.fillStyle = backdropActiveRef.current ? 'rgba(8, 17, 26, 0.35)' : '#08111a';
      ctx.fill();
      ctx.restore();

      // 2. Engine block & cylinder head polygons
      // Crankcase back housing
      drawPoly(
        [
          [-1.35, -1.55, -0.82],
          [1.35, -1.55, -0.82],
          [1.22, -0.45, -0.78],
          [-1.22, -0.45, -0.78],
        ],
        '#344958',
        '#536b79',
      );
      // Crankcase side fins/walls
      drawPoly(
        [
          [-1.35, -1.55, -0.82],
          [-1.22, -0.45, -0.78],
          [-1.22, -0.45, 0.58],
          [-1.35, -1.55, 0.62],
        ],
        '#465b68',
        '#647a87',
      );
      drawPoly(
        [
          [1.35, -1.55, -0.82],
          [1.22, -0.45, -0.78],
          [1.22, -0.45, 0.58],
          [1.35, -1.55, 0.62],
        ],
        '#465b68',
        '#647a87',
      );

      // Cylinder block outer casing (cutaway back & side walls)
      drawPoly(
        [
          [-1.2, -0.58, -0.74],
          [1.2, -0.58, -0.74],
          [1.2, 1.38, -0.74],
          [-1.2, 1.38, -0.74],
        ],
        '#465b68',
        '#647a87',
      );
      // Cooling fins on left & right exterior
      for (let fy = -0.3; fy <= 1.2; fy += 0.3) {
        drawSeg([-1.28, fy, -0.4], [-1.05, fy, -0.4], '#82949d', 4, 'butt');
        drawSeg([1.05, fy, -0.4], [1.28, fy, -0.4], '#82949d', 4, 'butt');
      }

      // Cylinder head dome block
      drawPoly(
        [
          [-1.28, 1.38, -0.76],
          [1.28, 1.38, -0.76],
          [1.18, 2.08, -0.72],
          [-1.18, 2.08, -0.72],
        ],
        '#536b79',
        '#82949d',
      );
      drawPoly(
        [
          [-1.18, 2.08, -0.72],
          [1.18, 2.08, -0.72],
          [1.18, 2.08, 0.54],
          [-1.18, 2.08, 0.54],
        ],
        '#647a87',
        '#82949d',
      );

      // 3. Intake port (left, cyan) & Exhaust port (right, amber)
      drawSeg([-1.48, 1.72, -0.1], [-0.46, 1.56, -0.05], '#41c9c2', 18);
      drawSeg([-0.46, 1.56, -0.05], [-0.44, 1.38, 0], '#41c9c2', 12);

      drawSeg([1.48, 1.72, -0.1], [0.46, 1.56, -0.05], '#d99442', 18);
      drawSeg([0.46, 1.56, -0.05], [0.44, 1.38, 0], '#d99442', 12);

      // 4. Cutaway cylinder bore
      drawPoly(
        [
          [-0.86, -0.58, -0.22],
          [0.86, -0.58, -0.22],
          [0.86, 1.38, -0.22],
          [-0.86, 1.38, -0.22],
        ],
        '#17232d',
        '#95a9b5',
        2,
      );
      // Liner rails
      drawSeg([-0.86, -0.58, 0.12], [-0.86, 1.38, 0.12], '#a7b8c1', 4.5, 'butt');
      drawSeg([0.86, -0.58, 0.12], [0.86, 1.38, 0.12], '#a7b8c1', 4.5, 'butt');

      // Slider-crank kinematics
      const crankR = 0.63;
      const rodL = 1.23;
      const cx = crankR * Math.sin(theta);
      const cy = -1.05 + crankR * Math.cos(theta);
      const pistonY = cy + Math.sqrt(Math.max(0.01, rodL * rodL - cx * cx)) + 0.15;
      const pistonTopY = pistonY + 0.34;
      const pistonBottomY = pistonY - 0.24;

      // Chamber gas fill between piston crown and cylinder head deck
      let chamberFill: string | null = null;
      if (ph === 0) chamberFill = 'rgba(53, 198, 184, 0.30)';
      else if (ph === 1) chamberFill = 'rgba(70, 217, 208, 0.18)';
      else if (ph === 2) chamberFill = 'rgba(245, 103, 58, 0.30)';
      else if (ph === 3) chamberFill = 'rgba(241, 163, 62, 0.22)';

      if (chamberFill && pistonTopY < 1.38) {
        drawPoly(
          [
            [-0.82, pistonTopY, -0.15],
            [0.82, pistonTopY, -0.15],
            [0.82, 1.38, -0.15],
            [-0.82, 1.38, -0.15],
          ],
          chamberFill,
        );
      }

      // 5. Inlet valve & Exhaust valve
      const inletOpen = ph === 0;
      const exhaustOpen = ph === 3;
      const inletLift = inletOpen ? 0.22 : 0;
      const exhaustLift = exhaustOpen ? 0.22 : 0;

      // Inlet valve stem + flared head
      drawSeg(
        [-0.44, 2.02 - inletLift, 0],
        [-0.44, 1.36 - inletLift, 0],
        '#b8c7d1',
        4.5,
      );
      drawPoly(
        [
          [-0.63, 1.35 - inletLift, 0.05],
          [-0.25, 1.35 - inletLift, 0.05],
          [-0.36, 1.43 - inletLift, 0.05],
          [-0.52, 1.43 - inletLift, 0.05],
        ],
        '#43d4c9',
        '#113b3b',
        1.2,
      );

      // Exhaust valve stem + flared head
      drawSeg(
        [0.44, 2.02 - exhaustLift, 0],
        [0.44, 1.36 - exhaustLift, 0],
        '#b8c7d1',
        4.5,
      );
      drawPoly(
        [
          [0.25, 1.35 - exhaustLift, 0.05],
          [0.63, 1.35 - exhaustLift, 0.05],
          [0.52, 1.43 - exhaustLift, 0.05],
          [0.36, 1.43 - exhaustLift, 0.05],
        ],
        '#e6a247',
        '#4b2e0a',
        1.2,
      );

      // 6. Central spark plug + glowing ignition flash
      const firingSpark = ph === 2 && (normAngle % 180) < 18;
      // Ceramic insulator body
      drawPoly(
        [
          [-0.11, 1.65, 0.05],
          [0.11, 1.65, 0.05],
          [0.09, 2.34, 0.05],
          [-0.09, 2.34, 0.05],
        ],
        '#cdd9e0',
        '#536b79',
        1.3,
      );
      // Hex shell
      drawPoly(
        [
          [-0.14, 1.45, 0.06],
          [0.14, 1.45, 0.06],
          [0.14, 1.72, 0.06],
          [-0.14, 1.72, 0.06],
        ],
        '#82949d',
        '#344958',
        1.2,
      );
      // Electrode tip
      drawSeg(
        [0, 1.45, 0.05],
        [0, 1.31, 0.05],
        firingSpark ? '#ff593d' : '#ed734e',
        5,
      );

      if (firingSpark) {
        const [fx, fy] = project(0, 1.28, 0.05);
        ctx.save();
        ctx.shadowColor = '#ff5c38';
        ctx.shadowBlur = 24;
        const flashGrad = ctx.createRadialGradient(fx, fy, 1, fx, fy, 14);
        flashGrad.addColorStop(0, '#fff4d6');
        flashGrad.addColorStop(0.45, '#ff704b');
        flashGrad.addColorStop(1, 'rgba(255, 92, 56, 0)');
        ctx.fillStyle = flashGrad;
        ctx.beginPath();
        ctx.arc(fx, fy, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 7. Slider-crank linkage: Connecting rod, Piston, Crankshaft
      // Connecting rod (behind piston skirt & front crank web)
      drawSeg([0, pistonY, 0], [cx, cy, 0], '#d2a64e', 11, 'round');
      drawSeg([0, pistonY, 0.04], [cx, cy, 0.04], '#ecc976', 4, 'round');

      // Piston crown & skirt
      drawPoly(
        [
          [-0.81, pistonBottomY, 0.1],
          [0.81, pistonBottomY, 0.1],
          [0.81, pistonTopY, 0.1],
          [-0.81, pistonTopY, 0.1],
        ],
        '#c2ccd2',
        '#536b79',
        1.6,
      );
      // Piston compression rings
      drawSeg(
        [-0.8, pistonTopY - 0.08, 0.12],
        [0.8, pistonTopY - 0.08, 0.12],
        '#687b86',
        2.5,
        'butt',
      );
      drawSeg(
        [-0.8, pistonTopY - 0.16, 0.12],
        [0.8, pistonTopY - 0.16, 0.12],
        '#687b86',
        2.5,
        'butt',
      );
      // Wrist pin boss
      const [wpx, wpy] = project(0, pistonY, 0.12);
      ctx.beginPath();
      ctx.arc(wpx, wpy, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = '#687b86';
      ctx.fill();
      ctx.strokeStyle = '#c2ccd2';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Crankshaft main disc & counterweight web
      const [csx, csy] = project(0, -1.05, 0);
      ctx.beginPath();
      ctx.arc(csx, csy, 46, 0, Math.PI * 2);
      ctx.fillStyle = '#253541';
      ctx.fill();
      ctx.strokeStyle = '#7d909b';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Counterweight sector opposite crankpin
      const counterAngle = Math.atan2(
        project(0, -1.05, 0)[1] - project(-cx, -2.1 - cy, 0)[1],
        project(-cx, -2.1 - cy, 0)[0] - csx,
      );
      ctx.beginPath();
      ctx.moveTo(csx, csy);
      ctx.arc(csx, csy, 42, counterAngle - 0.9, counterAngle + 0.9);
      ctx.closePath();
      ctx.fillStyle = '#536b79';
      ctx.fill();

      // Crank throw & crankpin
      drawSeg([0, -1.05, 0.08], [cx, cy, 0.08], '#c89d51', 14, 'round');
      const [cpx, cpy] = project(cx, cy, 0.12);
      ctx.beginPath();
      ctx.arc(cpx, cpy, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#ecc976';
      ctx.fill();
      ctx.strokeStyle = '#8b6520';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Main crankshaft journal hub
      ctx.beginPath();
      ctx.arc(csx, csy, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#7d909b';
      ctx.fill();
      ctx.strokeStyle = '#c2ccd2';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // 8. Leader-line callout labels
      drawLeaderLabel([0, 2.24, 0.05], 45, -18, 'SPARK PLUG', 'left');
      drawLeaderLabel([-0.44, 1.58, 0.05], -62, -26, 'INLET VALVE', 'right');
      drawLeaderLabel([0.44, 1.58, 0.05], 62, -26, 'EXHAUST VALVE', 'left');
      drawLeaderLabel([-0.82, pistonY + 0.12, 0.1], -52, -4, 'PISTON', 'right');
      drawLeaderLabel([0.86, 0.72, 0.12], 54, -8, 'CYLINDER', 'left');
      drawLeaderLabel([cx * 0.5, (pistonY + cy) * 0.5, 0.05], 54, 12, 'CONNECTING ROD', 'left');
      drawLeaderLabel([0, -1.35, 0.08], -60, 26, 'CRANKSHAFT', 'right');

      ctx.restore();

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    sim.resetActive = false;
    sim.drag = true;
    sim.lastX = e.clientX;
    sim.downX = e.clientX;
    sim.downY = e.clientY;
    sim.dragMoved = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    if (!sim.drag) return;
    const dx = e.clientX - sim.lastX;
    sim.viewRot += dx * 0.009;
    sim.lastX = e.clientX;
    if (Math.hypot(e.clientX - sim.downX, e.clientY - sim.downY) > 5) {
      sim.dragMoved = true;
    }
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    const wasClick = !sim.dragMoved;
    sim.drag = false;

    if (wasClick) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const width = rect.width;
      const height = rect.height;

      if (y < height * 0.32) {
        setSelectedPartKey('sparkPlug');
      } else if (x < width * 0.39 && y < height * 0.53) {
        setSelectedPartKey('inletValve');
      } else if (x > width * 0.6 && y < height * 0.53) {
        setSelectedPartKey('exhaustValve');
      } else if (y > height * 0.38 && y < height * 0.72) {
        setSelectedPartKey('piston');
      } else if (y > height * 0.7) {
        setSelectedPartKey('crankshaft');
      } else {
        setSelectedPartKey('cylinder');
      }
    }
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const sim = simRef.current;
    sim.viewTilt = Math.max(-0.1, Math.min(0.55, sim.viewTilt + e.deltaY * 0.0005));
  }, []);

  const handleNextStroke = useCallback(() => {
    const nextAngle =
      (Math.floor(((simRef.current.angle % 720) + 720) % 720 / 180) * 180 + 180) % 720;
    simRef.current.angle = nextAngle;
    setHudAngle(Math.round(nextAngle));
  }, []);

  const handleResetView = useCallback(() => {
    simRef.current.angle = 0;
    simRef.current.viewRot = -0.55;
    simRef.current.viewTilt = 0.18;
    simRef.current.zoom = 1.0;
    setHudAngle(0);
    setSelectedPartKey(null);
  }, []);

  const handleScrubAngle = useCallback((nextVal: number) => {
    setPlaying(false);
    simRef.current.playing = false;
    simRef.current.angle = nextVal;
    setHudAngle(Math.round(nextVal));
  }, []);

  const ph = Math.floor((((hudAngle % 720) + 720) % 720) / 180);
  const currentStroke = STROKES[ph] ?? STROKES[0];
  const pistonPosition =
    Math.cos((hudAngle * Math.PI) / 180) > 0 ? 'Top' : 'Bottom';
  const selectedPartInfo = selectedPartKey ? PART_DESCRIPTIONS[selectedPartKey] : null;

  const backdropActive = cameraBackdrop !== 'off';

  return (
    <div
      data-testid="si-engine-viewport"
      style={{ paddingTop: `${Math.max(76, topOffsetPx + 8)}px` }}
      className={`relative z-10 flex h-full w-full flex-1 flex-col overflow-y-auto px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] text-slate-100 sm:px-6 ${
        backdropActive ? 'bg-transparent' : 'bg-[#0a1018]'
      }`}
    >
      {/* Header */}
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#25384c] pb-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-50 sm:text-xl">
            Spark Ignition Engine
          </h1>
          <p className="text-xs text-slate-400">
            Interactive 3D cutaway · single-cylinder, four-stroke petrol engine
          </p>
        </div>
        <span className="rounded-full border border-[#25384c] bg-[#111c29] px-3 py-1 font-mono text-[10.5px] font-semibold tracking-wider text-[#49d9d0]">
          DRAG TO ROTATE · SCROLL TO ZOOM
        </span>
      </header>

      {/* Responsive 2-column grid */}
      <div className="grid flex-1 grid-cols-1 gap-4 min-[850px]:grid-cols-[minmax(0,1fr)_300px]">
        {/* Left Stage */}
        <div
          style={{
            transform: dropInEntered ? 'scale(1)' : 'scale(0.88)',
            opacity: dropInEntered ? 1 : 0,
            transition: dropInAnimation
              ? 'transform 400ms cubic-bezier(0.22, 1, 0.36, 1), opacity 400ms ease-out'
              : undefined,
          }}
          className={`relative min-h-[570px] overflow-hidden rounded-2xl border border-[#25384c] shadow-2xl ${
            backdropActive ? 'bg-transparent' : 'bg-[#0a1018]'
          }`}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className="block h-full w-full min-h-[570px] cursor-grab active:cursor-grabbing touch-none"
          />
          <div className="pointer-events-none absolute bottom-3 left-3.5 rounded-lg border border-[#25384c]/80 bg-[#0a1018]/85 px-2.5 py-1 text-[11px] text-slate-400">
            Drag to orbit · pinch or scroll to zoom · tap a part to identify it
          </div>
        </div>

        {/* Right Sidebar */}
        <aside className="flex flex-col gap-3 rounded-2xl border border-[#25384c] bg-[#111c29] p-4 shadow-xl">
          <div className="border-b border-[#25384c] pb-2.5">
            <div className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
              Engine cycle
            </div>
            <div className="mt-1 text-[23px] leading-tight font-bold text-[#49d9d0]">
              {currentStroke.title}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              {currentStroke.description}
            </p>
          </div>

          {/* 4-step stroke grid */}
          <div className="grid grid-cols-2 gap-1.5">
            {STROKES.map((s, idx) => {
              const active = idx === ph;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleScrubAngle(idx * 180)}
                  className={`cursor-pointer rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'border-[#45d2c5] bg-[#123b40] text-slate-50'
                      : 'border-[#25384c] bg-[#0a1018]/60 text-slate-400 hover:border-[#49d9d0]/45 hover:text-slate-200'
                  }`}
                >
                  <div className="font-mono text-[10px] font-bold text-[#49d9d0]">
                    {s.num}
                  </div>
                  <div className="text-[11px] font-semibold tracking-wide">
                    {s.label}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Live telemetry */}
          <div className="flex flex-col gap-1.5 rounded-xl border border-[#25384c] bg-[#0a1018]/80 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Crank angle</span>
              <span className="font-mono font-semibold tabular-nums text-slate-100">
                {hudAngle}°
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Piston position</span>
              <span className="font-semibold text-[#ffb54a]">
                {pistonPosition}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Active parts</span>
              <span className="text-right font-medium text-[#49d9d0]">
                {currentStroke.activeParts}
              </span>
            </div>
          </div>

          {/* Control buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPlaying((prev) => !prev)}
              className={`col-span-2 min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                playing
                  ? 'border-[#45d2c5] bg-[#123b40] text-[#49d9d0]'
                  : 'border-[#25384c] bg-[#0a1018] text-slate-100 hover:border-[#49d9d0]'
              }`}
            >
              {playing ? '⏸ Pause cycle' : '▶️ Play cycle'}
            </button>
            <button
              type="button"
              onClick={handleNextStroke}
              className="min-h-[34px] cursor-pointer rounded-lg border border-[#25384c] bg-[#0a1018] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#49d9d0] hover:text-[#49d9d0]"
            >
              Next stroke
            </button>
            <button
              type="button"
              onClick={handleResetView}
              className="min-h-[34px] cursor-pointer rounded-lg border border-[#25384c] bg-[#0a1018] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#ffb54a] hover:text-[#ffb54a]"
            >
              Reset view
            </button>
          </div>

          {/* Animation speed slider */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11.5px]">
              <label htmlFor="si-speed-slider" className="font-medium text-slate-300">
                Animation speed
              </label>
              <span className="font-mono tabular-nums text-[#49d9d0]">
                {speed.toFixed(1)}×
              </span>
            </div>
            <input
              id="si-speed-slider"
              type="range"
              min={0.3}
              max={2.0}
              step={0.1}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer accent-[#49d9d0]"
            />
          </div>

          {/* Color legend */}
          <div className="flex flex-col gap-1.5 rounded-xl border border-[#25384c] bg-[#0a1018]/60 p-2.5 text-[11.5px] text-slate-300">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#46d9d0]" />
              <span>Fresh air–fuel mixture</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#f1a33e]" />
              <span>Exhaust gas</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#ff634f]" />
              <span>Combustion / spark</span>
            </div>
          </div>

          {/* Interactive part info readout */}
          <div className="rounded-xl border border-[#25384c] bg-[#0a1018]/90 p-3 text-xs">
            <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Part Inspector
            </div>
            {selectedPartInfo ? (
              <>
                <div className="mt-1 font-semibold text-[#ffb54a]">
                  {selectedPartInfo.title}
                </div>
                <p className="mt-1 leading-relaxed text-slate-300">
                  {selectedPartInfo.text}
                </p>
              </>
            ) : (
              <p className="mt-1 leading-relaxed text-slate-400">
                Click a highlighted engine part to learn its job.
              </p>
            )}
          </div>
        </aside>

        {/* Bottom Full-Width Timeline Card */}
        <div className="col-span-full flex flex-col gap-2 rounded-2xl border border-[#25384c] bg-[#111c29] px-4 py-3 shadow-xl">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="si-crank-slider" className="font-semibold text-slate-200">
              Rotate crankshaft
            </label>
            <span className="font-mono text-[11.5px] tabular-nums text-[#49d9d0]">
              {hudAngle}° · 0°–720°
            </span>
          </div>
          <input
            id="si-crank-slider"
            type="range"
            min={0}
            max={720}
            step={1}
            value={hudAngle}
            onChange={(e) => handleScrubAngle(Number(e.target.value))}
            className="h-2 w-full cursor-pointer accent-[#49d9d0]"
          />
        </div>
      </div>
    </div>
  );
}
