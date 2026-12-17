import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { useHandControl } from '../hand/HandControlContext';
import {
  useAROptions,
  type CameraBackdropMode,
} from './AROptionsContext';

interface AROptionsMenuProps {
  is2DMode: boolean;
}

interface ToggleRowProps {
  label: string;
  helper?: string;
  badgeText?: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

function ToggleRow({
  label,
  helper,
  badgeText,
  checked,
  disabled = false,
  onToggle,
}: ToggleRowProps) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <label
            htmlFor={id}
            className={`text-xs font-medium ${
              disabled ? 'text-slate-500' : 'text-slate-200 cursor-pointer'
            }`}
          >
            {label}
          </label>
          {badgeText && (
            <span className="text-[10.5px] font-medium text-slate-500">
              {badgeText}
            </span>
          )}
        </div>
        {helper && (
          <p className="mt-0.5 text-[11px] leading-tight text-slate-400">
            {helper}
          </p>
        )}
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
          disabled
            ? 'cursor-not-allowed border-white/10 bg-white/[0.03] opacity-50'
            : checked
              ? 'cursor-pointer border-sky-400/60 bg-sky-500/35'
              : 'cursor-pointer border-white/15 bg-white/[0.06] hover:border-white/25'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full transition-transform duration-150 ${
            checked && !disabled
              ? 'translate-x-5 bg-sky-300'
              : 'translate-x-1 bg-slate-400'
          }`}
        />
      </button>
    </div>
  );
}

const BACKDROP_MODES: ReadonlyArray<{ id: CameraBackdropMode; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'front', label: 'Front' },
  { id: 'rear', label: 'Rear' },
];

export function AROptionsMenu({ is2DMode }: AROptionsMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { status: handStatus } = useHandControl();
  const {
    cameraBackdrop,
    floorReticle,
    xRay,
    openPalmReset,
    dropInAnimation,
    backdropLoading,
    backdropError,
    hasAnyActive,
    setCameraBackdrop,
    setFloorReticle,
    setXRay,
    setOpenPalmReset,
    setDropInAnimation,
    clearBackdropError,
    turnAllOff,
  } = useAROptions();

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handActive = handStatus === 'active';

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:text-[13px] ${
          hasAnyActive || open
            ? 'border-sky-400/55 bg-sky-500/20 text-sky-200'
            : 'border-white/10 bg-[#11161f]/95 text-slate-300 hover:bg-white/8 hover:text-white'
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>AR Options</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="AR Options"
          className="absolute right-0 top-full z-40 mt-2 w-[310px] rounded-2xl border border-white/14 bg-[#11161f]/88 p-4 text-slate-200 shadow-2xl backdrop-blur-md"
        >
          {/* 1. Camera Backdrop segmented selector */}
          <div className="pb-3 border-b border-white/10">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-medium text-slate-200">
                Camera Backdrop
              </span>
              {backdropLoading && (
                <span className="text-[11px] text-sky-300">Starting...</span>
              )}
            </div>
            <div
              role="radiogroup"
              aria-label="Camera Backdrop"
              className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#0b0e14]/75 p-1"
            >
              {BACKDROP_MODES.map((opt) => {
                const selected = cameraBackdrop === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setCameraBackdrop(opt.id)}
                    className={`min-h-[32px] cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400 ${
                      selected
                        ? 'bg-slate-200 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {backdropError && (
              <div
                role="alert"
                className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200"
              >
                <span>{backdropError}</span>
                <button
                  type="button"
                  onClick={clearBackdropError}
                  aria-label="Dismiss camera backdrop error"
                  className="cursor-pointer text-rose-300 hover:text-white"
                >
                  ×
                </button>
              </div>
            )}
          </div>

          {/* 2-5. Optional Feature Switches */}
          <div className="divide-y divide-white/[0.07] py-1.5">
            <ToggleRow
              label="Floor Reticle"
              badgeText={is2DMode ? '3D only' : undefined}
              checked={floorReticle}
              disabled={is2DMode}
              onToggle={() => setFloorReticle(!floorReticle)}
            />
            <ToggleRow
              label="X-Ray Scan"
              badgeText={is2DMode ? '3D only' : undefined}
              checked={xRay}
              disabled={is2DMode}
              onToggle={() => setXRay(!xRay)}
            />
            <ToggleRow
              label="Open Palm Reset"
              helper={
                handActive
                  ? 'Hold open palm for 1s to reset camera'
                  : 'Requires Hand Control active'
              }
              checked={openPalmReset}
              onToggle={() => setOpenPalmReset(!openPalmReset)}
            />
            <ToggleRow
              label="Drop-In Animation"
              helper="Scale-in transition on module switch"
              checked={dropInAnimation}
              onToggle={() => setDropInAnimation(!dropInAnimation)}
            />
          </div>

          {/* 6. Turn All Off */}
          <div className="pt-2.5 border-t border-white/10">
            <button
              type="button"
              onClick={turnAllOff}
              className="w-full min-h-[38px] cursor-pointer whitespace-nowrap rounded-xl border border-white/20 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors duration-150 hover:border-white/35 hover:bg-white/[0.1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              Turn All Off
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
