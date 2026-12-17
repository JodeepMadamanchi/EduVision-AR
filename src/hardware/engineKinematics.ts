export type FourStrokePhase = 'Intake' | 'Compression' | 'Power' | 'Exhaust';

export interface SliderCrankResult {
  crankAngleDeg: number;
  crankAngleRad: number;
  camAngleRad: number;
  crankPinX: number;
  crankPinY: number;
  pistonPinY: number;
  rodAngleRad: number;
}

export interface FourStrokeState {
  strokeNumber: 1 | 2 | 3 | 4;
  strokeName: FourStrokePhase;
  angleDeg: number;
  intakeValveLift: number;
  exhaustValveLift: number;
  sparkActive: boolean;
  injectorSprayProgress: number;
  intakeFlowOpacity: number;
  combustionIntensity: number;
  exhaustFlowOpacity: number;
  chamberTemperature: number; // 0 = cool ambient intake, 1 = peak TDC compression/combustion heat
}

export function normalizeCycleAngle(angleDeg: number): number {
  const mod = angleDeg % 720;
  return mod < 0 ? mod + 720 : mod;
}

/**
 * Exact planar slider-crank kinematic solver with cylinder centerline along +Y.
 * 0 deg = Top Dead Center (TDC), 180 deg = Bottom Dead Center (BDC).
 * Connecting rod length L must exceed crank radius r so the mechanism never binds.
 */
export function solveSliderCrank(
  crankAngleDeg: number,
  crankRadius: number,
  rodLength: number,
): SliderCrankResult {
  const normalizedDeg = normalizeCycleAngle(crankAngleDeg);
  const theta = (normalizedDeg * Math.PI) / 180;
  const safeRod = Math.max(rodLength, crankRadius + 0.05);

  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  // Crankpin moves on circle of radius r around crank journal center (0, 0)
  // Using +X throw for clockwise/counterclockwise symmetry: at 0 deg, pin is at (0, +r) = TDC
  const crankPinX = crankRadius * sinT;
  const crankPinY = crankRadius * cosT;

  // Piston wrist pin is strictly constrained on X = 0 cylinder axis
  const verticalRodSpan = Math.sqrt(Math.max(0.0001, safeRod * safeRod - crankPinX * crankPinX));
  const pistonPinY = crankPinY + verticalRodSpan;

  // Connecting rod rotation around Z so local +Y aligns from big-end (crankPin) to small-end (pistonPin)
  const rodAngleRad = Math.atan2(-crankPinX, -verticalRodSpan) + Math.PI;
  // Normalize rodAngleRad cleanly: atan2(dx, dy) gives angle from +Y axis
  const dx = 0 - crankPinX;
  const dy = pistonPinY - crankPinY;
  const exactRodAngle = Math.atan2(-dx, dy);

  void rodAngleRad;

  return {
    crankAngleDeg: normalizedDeg,
    crankAngleRad: -theta, // clockwise crank rotation in XY view
    camAngleRad: -theta * 0.5, // camshaft rotates at exact 0.5x crankshaft RPM
    crankPinX,
    crankPinY,
    pistonPinY,
    rodAngleRad: exactRodAngle,
  };
}

/**
 * Smooth bell-shaped valve cam profile over an active angle window [startDeg, endDeg].
 */
function smoothValveLift(angleDeg: number, startDeg: number, endDeg: number): number {
  if (angleDeg <= startDeg || angleDeg >= endDeg) return 0;
  const u = (angleDeg - startDeg) / (endDeg - startDeg);
  return Math.sin(u * Math.PI);
}

/**
 * Evaluates thermodynamic state and cam-driven valve timing across the full 720-degree 4-stroke cycle.
 */
export function getFourStrokeState(crankAngleDeg: number): FourStrokeState {
  const angleDeg = normalizeCycleAngle(crankAngleDeg);

  let strokeNumber: 1 | 2 | 3 | 4 = 1;
  let strokeName: FourStrokePhase = 'Intake';
  if (angleDeg >= 540) {
    strokeNumber = 4;
    strokeName = 'Exhaust';
  } else if (angleDeg >= 360) {
    strokeNumber = 3;
    strokeName = 'Power';
  } else if (angleDeg >= 180) {
    strokeNumber = 2;
    strokeName = 'Compression';
  }

  // Intake valve opens 0..180 deg; Exhaust valve opens 540..720 deg
  const intakeValveLift = smoothValveLift(angleDeg, 0, 180);
  const exhaustValveLift = smoothValveLift(angleDeg, 540, 720);

  // Spark fires right around 360 deg TDC (354..395 deg window)
  const sparkActive = angleDeg >= 354 && angleDeg <= 398;

  // Diesel injector atomized spray occurs right at TDC into early Power stroke (356..415 deg)
  let injectorSprayProgress = 0;
  if (angleDeg >= 356 && angleDeg <= 415) {
    injectorSprayProgress = Math.sin(((angleDeg - 356) / (415 - 356)) * Math.PI);
  }

  // Flow & thermal cues per stroke
  const intakeFlowOpacity =
    strokeNumber === 1 ? Math.sin((angleDeg / 180) * Math.PI) * 0.9 : 0;

  let chamberTemperature = 0;
  let combustionIntensity = 0;

  if (strokeNumber === 1) {
    chamberTemperature = 0.08;
  } else if (strokeNumber === 2) {
    const t = (angleDeg - 180) / 180;
    chamberTemperature = 0.1 + t * t * 0.85;
  } else if (strokeNumber === 3) {
    const t = (angleDeg - 360) / 180;
    combustionIntensity = Math.max(0, 1 - t * 1.15);
    chamberTemperature = Math.max(0.42, 1.0 - t * 0.55);
  } else {
    const t = (angleDeg - 540) / 180;
    chamberTemperature = Math.max(0.15, 0.42 - t * 0.25);
  }

  const exhaustFlowOpacity =
    strokeNumber === 4 ? Math.sin(((angleDeg - 540) / 180) * Math.PI) * 0.9 : 0;

  return {
    strokeNumber,
    strokeName,
    angleDeg,
    intakeValveLift,
    exhaustValveLift,
    sparkActive,
    injectorSprayProgress,
    intakeFlowOpacity,
    combustionIntensity,
    exhaustFlowOpacity,
    chamberTemperature,
  };
}

export function formatStrokeBadge(state: FourStrokeState): string {
  const roundedAngle = Math.round(state.angleDeg) % 720;
  const padded = String(roundedAngle).padStart(3, '0');
  return `Stroke ${state.strokeNumber} · ${state.strokeName} · ${padded}°`;
}
