import * as THREE from 'three';

function configureColorTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function configureDataTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface PcbTextureOptions {
  baseColor: string;
  traceColor: string;
  silkscreenText?: string;
  silkscreenSubtext?: string;
  width?: number;
  height?: number;
  seed?: number;
}

/**
 * Generates an authentic PCB solder-mask texture with fiberglass weave,
 * copper trace routing under solder mask, gold micro-vias, and silkscreen markings.
 */
export function createPcbTexture(
  opts: PcbTextureOptions,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = opts.width ?? 1024;
  const h = opts.height ?? 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = opts.baseColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle FR-4 fiberglass micro-weave
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Deterministic pseudo-random helper
  let s = opts.seed ?? 42;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };

  // Copper trace buses (45-degree chamfered PCB routing)
  ctx.strokeStyle = opts.traceColor;
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 42; i++) {
    const startX = Math.floor(rand() * (w / 16)) * 16;
    const startY = Math.floor(rand() * (h / 16)) * 16;
    const busCount = 2 + Math.floor(rand() * 4);
    const dir = rand() > 0.5 ? 1 : -1;
    const len1 = 30 + rand() * 140;
    const diag = 24 + rand() * 48;
    const len2 = 30 + rand() * 140;

    for (let b = 0; b < busCount; b++) {
      const off = b * 6;
      ctx.beginPath();
      ctx.moveTo(startX, startY + off);
      ctx.lineTo(startX + len1, startY + off);
      ctx.lineTo(startX + len1 + diag, startY + off + diag * dir);
      ctx.lineTo(startX + len1 + diag + len2, startY + off + diag * dir);
      ctx.stroke();
    }
  }

  // Soldered copper/gold micro-vias
  for (let i = 0; i < 70; i++) {
    const vx = 24 + rand() * (w - 48);
    const vy = 24 + rand() * (h - 48);
    ctx.fillStyle = '#d4af37';
    ctx.beginPath();
    ctx.arc(vx, vy, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#090b0f';
    ctx.beginPath();
    ctx.arc(vx, vy, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp silkscreen markings
  if (opts.silkscreenText) {
    ctx.fillStyle = 'rgba(242, 246, 250, 0.85)';
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(opts.silkscreenText, 38, h - 44);
  }
  if (opts.silkscreenSubtext) {
    ctx.fillStyle = 'rgba(242, 246, 250, 0.6)';
    ctx.font = '500 16px monospace';
    ctx.fillText(opts.silkscreenSubtext, 38, h - 20);
  }

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates brushed metal albedo + bump map for aluminum heat spreaders & RF shield cans.
 */
export function createBrushedMetalTextures(
  baseHex: string,
  maxAnisotropy: number,
  label?: string,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;

  cctx.fillStyle = baseHex;
  cctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  let s = 1337;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };

  for (let y = 0; y < h; y += 1) {
    const shade = Math.floor(rand() * 24 - 12);
    cctx.fillStyle =
      shade > 0
        ? `rgba(255,255,255,${shade / 260})`
        : `rgba(0,0,0,${-shade / 240})`;
    cctx.fillRect(0, y, w, 1);

    const bVal = 128 + shade * 3;
    bctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bctx.fillRect(0, y, w, 1);
  }

  if (label) {
    cctx.fillStyle = 'rgba(20, 24, 30, 0.55)';
    cctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    cctx.fillText(label, w / 2, h / 2);
  }

  return {
    map: configureColorTexture(colorCanvas, maxAnisotropy),
    bumpMap: configureDataTexture(bumpCanvas, maxAnisotropy),
  };
}

/**
 * Generates an IC epoxy top surface with crisp laser-etched part markings.
 */
export function createChipLabelTexture(
  title: string,
  subtitle: string,
  maxAnisotropy: number,
  bgColor = '#1c1f24',
  textColor = '#aeb7c4',
  width = 512,
  height = 256,
): THREE.CanvasTexture {
  const w = width;
  const h = height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle matte epoxy grain
  for (let i = 0; i < 600; i++) {
    const x = (i * 73) % w;
    const y = (i * 139) % h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Pin 1 index dot
  ctx.fillStyle = 'rgba(220,225,232,0.45)';
  ctx.beginPath();
  ctx.arc(28, h / 2, Math.max(6, Math.round(h * 0.05)), 0, Math.PI * 2);
  ctx.fill();

  const titleSize = Math.round(Math.min(38, h * 0.25));
  const subSize = Math.round(Math.min(22, h * 0.14));

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${titleSize}px monospace`;
  ctx.fillText(title, w / 2, h / 2 - subSize * 0.65);

  ctx.font = `500 ${subSize}px monospace`;
  ctx.fillStyle = 'rgba(174, 183, 196, 0.78)';
  ctx.fillText(subtitle, w / 2, h / 2 + titleSize * 0.65);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates a soft radial contact-shadow alpha texture for studio floor grounding.
 */
export function createContactShadowTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates an ESP-WROOM-32 brushed RF shield texture with etched module text.
 */
export function createEspRfShieldTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b94a2';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, y, w, 1);
  }

  ctx.strokeStyle = 'rgba(20,25,32,0.42)';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  ctx.fillStyle = '#181d24';
  ctx.textAlign = 'center';
  ctx.font = '700 38px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('ESP-WROOM-32', w / 2, h / 2 - 22);

  ctx.font = '600 22px monospace';
  ctx.fillStyle = '#2b323d';
  ctx.fillText('240MHz · Wi-Fi + BLE', w / 2, h / 2 + 24);
  ctx.fillText('FCC ID: 2AC7Z', w / 2, h / 2 + 58);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates a subtle radial studio floor glow that fades smoothly to transparent,
 * eliminating any hard horizon line against the #0b0e14 studio backdrop.
 */
export function createStudioFloorVignetteTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.04,
    size / 2,
    size / 2,
    size * 0.49,
  );
  grad.addColorStop(0, 'rgba(30, 39, 54, 0.55)');
  grad.addColorStop(0.45, 'rgba(20, 26, 37, 0.25)');
  grad.addColorStop(1, 'rgba(11, 14, 20, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates a high-contrast brushed-steel degree protractor dial texture for
 * the Taper Turning compound rest swivel base.
 */
export function createProtractorScaleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#363e4a';
  ctx.fillRect(0, 0, size, size);

  // Outer machined bezel ring
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.45, 0, Math.PI * 2);
  ctx.stroke();

  // Graduated degree tick marks (every 5 deg, major every 15 deg)
  for (let deg = -90; deg <= 90; deg += 5) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const isMajor = deg % 15 === 0;
    const rOuter = size * 0.44;
    const rInner = isMajor ? size * 0.35 : size * 0.39;
    ctx.strokeStyle = isMajor ? '#f8fafc' : '#cbd5e1';
    ctx.lineWidth = isMajor ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * rInner, cy + Math.sin(rad) * rInner);
    ctx.lineTo(cx + Math.cos(rad) * rOuter, cy + Math.sin(rad) * rOuter);
    ctx.stroke();
  }

  // Highlighted half-taper angle marker at 14 deg
  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('α = 14°', cx, cy + 40);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px monospace';
  ctx.fillText('0°  ±45°', cx, cy - 36);

  return configureColorTexture(canvas, maxAnisotropy);
}

