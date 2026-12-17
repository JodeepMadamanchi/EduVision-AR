import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Hand, RefreshCw, RotateCcw, X } from 'lucide-react';
import { useAROptions } from './ar/AROptionsContext';
import { AROptionsMenu } from './ar/AROptionsMenu';
import { CameraBackdropLayer } from './ar/CameraBackdropLayer';
import { useHandControl } from './hand/HandControlContext';
import { HARDWARE_MODELS, type HardwareModelId } from './hardware/catalog';
import { resolvePartMetadata } from './hardware/kinematics';
import { ArduinoUnoViewport } from './three/ArduinoUnoViewport';
import { BfsViewport } from './three/BfsViewport';
import { BrainViewport } from './three/BrainViewport';
import { DfsViewport } from './three/DfsViewport';
import {
  DRILLING_PART_INFO,
  DrillingViewport,
  type DrillingAssemblyId,
} from './three/DrillingViewport';
import { Esp32Viewport } from './three/Esp32Viewport';
import { HeartViewport } from './three/HeartViewport';
import {
  IcEngineViewport,
  type IcEngineTelemetry,
} from './three/IcEngineViewport';
import { LatheViewport } from './three/LatheViewport';
import { RaspberryPi4Viewport } from './three/RaspberryPi4Viewport';
import { SiEngineViewport } from './three/SiEngineViewport';
import { StudioViewport } from './three/StudioViewport';
import {
  TAPER_LT,
  TAPER_R0,
  TAPER_R1,
  TAPER_TH,
  TaperTurningViewport,
} from './three/TaperTurningViewport';

export default function App() {
  const [activeModelId, setActiveModelId] = useState<HardwareModelId>('ddr4');
  const [isExploded, setIsExploded] = useState<boolean>(false);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [isSimulationPlaying, setIsSimulationPlaying] = useState<boolean>(false);
  const [icRunning, setIcRunning] = useState<boolean>(true);
  const [icSpeed, setIcSpeed] = useState<number>(1);
  const [icResetToken, setIcResetToken] = useState<number>(0);
  const [icTelemetry, setIcTelemetry] = useState<IcEngineTelemetry>({
    degrees: 0,
    phaseIndex: 0,
    phaseName: 'INTAKE STROKE',
  });
  const [rpiShowAllLabels, setRpiShowAllLabels] = useState<boolean>(false);
  const [rpiResetViewToken, setRpiResetViewToken] = useState<number>(0);
  const [esp32ShowAllLabels, setEsp32ShowAllLabels] = useState<boolean>(false);
  const [esp32ResetViewToken, setEsp32ResetViewToken] = useState<number>(0);
  const [arduinoShowAllLabels, setArduinoShowAllLabels] = useState<boolean>(false);
  const [arduinoResetViewToken, setArduinoResetViewToken] = useState<number>(0);
  const [latheSpinning, setLatheSpinning] = useState<boolean>(false);
  const [latheShowAllLabels, setLatheShowAllLabels] = useState<boolean>(false);
  const [latheResetViewToken, setLatheResetViewToken] = useState<number>(0);
  const [drillingRunning, setDrillingRunning] = useState<boolean>(false);
  const [drillingResetViewToken, setDrillingResetViewToken] = useState<number>(0);
  const [heartHeartbeat, setHeartHeartbeat] = useState<boolean>(true);
  const [heartShowLabels, setHeartShowLabels] = useState<boolean>(true);
  const [heartResetViewToken, setHeartResetViewToken] = useState<number>(0);
  const [taperPlaying, setTaperPlaying] = useState<boolean>(true);
  const [taperSpeed, setTaperSpeed] = useState<number>(1.0);
  const [taperShowLabels, setTaperShowLabels] = useState<boolean>(true);
  const [brainExplodePercent, setBrainExplodePercent] = useState<number>(0);
  const topHudRef = useRef<HTMLDivElement | null>(null);
  const [topHudHeight, setTopHudHeight] = useState<number>(96);
  const { cameraBackdrop } = useAROptions();
  const {
    status: handStatus,
    errorMessage: handError,
    toggle: toggleHandControl,
    turnOff: dismissHandError,
    liveArActive,
    liveArLoading,
    liveArError,
    toggleLiveAr,
    exitLiveAr,
    flipLiveArCamera,
    clearLiveArError,
    triggerReset,
  } = useHandControl();

  const isBfs = activeModelId === 'bfs';
  const isDfs = activeModelId === 'dfs';
  const isIcEngine = activeModelId === 'ic_engine';
  const isRaspberryPi4 = activeModelId === 'rpi4';
  const isEsp32 = activeModelId === 'esp32';
  const isArduino = activeModelId === 'arduino';
  const isDrilling = activeModelId === 'drilling';
  const isLathe = activeModelId === 'lathe';
  const isTaperTurning = activeModelId === 'taper_turning';
  const isBrain = activeModelId === 'brain';
  const isSiEngineModel = activeModelId === 'si_engine';
  const isHeartModel = activeModelId === 'heart';
  const isMachineModel = activeModelId === 'milling';

  useEffect(() => {
    const el = topHudRef.current;
    if (!el) return;
    const measure = () => {
      setTopHudHeight(el.getBoundingClientRect().height);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleSelectModel = useCallback((nextId: HardwareModelId) => {
    setActiveModelId(nextId);
    setSelectedPartId(null);
    setIsSimulationPlaying(false);
    setRpiShowAllLabels(false);
    setEsp32ShowAllLabels(false);
    setArduinoShowAllLabels(false);
    setDrillingRunning(false);
    setLatheSpinning(false);
    setLatheShowAllLabels(false);
    if (nextId === 'taper_turning') {
      setTaperPlaying(true);
      setTaperSpeed(1.0);
      setTaperShowLabels(true);
      setIsExploded(false);
    } else if (nextId === 'heart') {
      setHeartHeartbeat(true);
      setHeartShowLabels(true);
      setIsExploded(false);
    } else if (nextId === 'brain') {
      setBrainExplodePercent(0);
      setIsExploded(false);
    } else if (nextId === 'ic_engine') {
      setIcRunning(true);
      setIcSpeed(1);
      setIcTelemetry({
        degrees: 0,
        phaseIndex: 0,
        phaseName: 'INTAKE STROKE',
      });
      setIcResetToken((t) => t + 1);
    } else if (nextId === 'si_engine' || nextId === 'bfs' || nextId === 'dfs') {
      setIsExploded(false);
    }
  }, []);

  const handleSelectPart = useCallback((partId: string | null) => {
    setSelectedPartId(partId);
  }, []);

  const selectedPart = useMemo(() => {
    if (!selectedPartId) return null;
    return resolvePartMetadata(activeModelId, selectedPartId);
  }, [activeModelId, selectedPartId]);

  return (
    <main
      className={`relative flex w-screen h-screen overflow-hidden ${
        cameraBackdrop !== 'off' ? 'bg-transparent' : 'bg-[#0b0e14]'
      }`}
      data-model={activeModelId}
      data-exploded={isExploded ? 'true' : 'false'}
      data-selected-part={isBrain ? (selectedPartId ?? '') : (selectedPart?.id ?? '')}
    >
      {/* Optional Camera Backdrop Layer (z-0, pointer-events-none) */}
      <CameraBackdropLayer />

      {/* Full-Screen 3D Studio Viewport */}
      {isIcEngine ? (
        <IcEngineViewport
          running={icRunning}
          speed={icSpeed}
          resetToken={icResetToken}
          exploded={isExploded}
          selectedPartId={selectedPartId}
          onSelectPart={handleSelectPart}
          onTelemetryChange={setIcTelemetry}
        />
      ) : isRaspberryPi4 ? (
        <RaspberryPi4Viewport
          exploded={isExploded}
          showAllLabels={rpiShowAllLabels}
          resetViewToken={rpiResetViewToken}
          selectedPartId={selectedPartId}
          onSelectPart={handleSelectPart}
        />
      ) : isEsp32 ? (
        <Esp32Viewport
          exploded={isExploded}
          showAllLabels={esp32ShowAllLabels}
          resetViewToken={esp32ResetViewToken}
          selectedPartId={selectedPartId}
          onSelectPart={handleSelectPart}
        />
      ) : isArduino ? (
        <ArduinoUnoViewport
          exploded={isExploded}
          showAllLabels={arduinoShowAllLabels}
          resetViewToken={arduinoResetViewToken}
          selectedPartId={selectedPartId}
          onSelectPart={handleSelectPart}
        />
      ) : isDrilling ? (
        <DrillingViewport
          exploded={isExploded}
          running={drillingRunning}
          resetViewToken={drillingResetViewToken}
          selectedPartId={selectedPartId}
          onSelectPart={handleSelectPart}
        />
      ) : isLathe ? (
        <LatheViewport
          exploded={isExploded}
          spinning={latheSpinning}
          showAllLabels={latheShowAllLabels}
          resetViewToken={latheResetViewToken}
          selectedPartId={selectedPartId}
          onSelectPart={handleSelectPart}
        />
      ) : isTaperTurning ? (
        <TaperTurningViewport
          playing={taperPlaying}
          speed={taperSpeed}
          showLabels={taperShowLabels}
        />
      ) : isSiEngineModel ? (
        <SiEngineViewport topOffsetPx={topHudHeight} />
      ) : isHeartModel ? (
        <HeartViewport
          heartbeat={heartHeartbeat}
          showLabels={heartShowLabels}
          resetViewToken={heartResetViewToken}
        />
      ) : isBfs ? (
        <BfsViewport topOffsetPx={topHudHeight} />
      ) : isDfs ? (
        <DfsViewport topOffsetPx={topHudHeight} />
      ) : isBrain ? (
        <BrainViewport
          topOffsetPx={topHudHeight}
          explodePercent={brainExplodePercent}
          onExplodePercentChange={(pct) => {
            setBrainExplodePercent(pct);
            setIsExploded(pct > 0);
          }}
          onSelectedRegionChange={handleSelectPart}
        />
      ) : (
        <StudioViewport
          modelId={activeModelId}
          exploded={isExploded}
          selectedPartId={selectedPartId}
          onSelectPart={handleSelectPart}
          traversalState={null}
          animationPlaying={isSimulationPlaying}
        />
      )}

      {/* Minimalist HUD: Top Controls */}
      <div
        ref={topHudRef}
        style={{
          paddingTop: 'calc(1rem + env(safe-area-inset-top, 0px))',
          paddingLeft: 'calc(1rem + env(safe-area-inset-left, 0px))',
          paddingRight: 'calc(1rem + env(safe-area-inset-right, 0px))',
        }}
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 pb-2"
      >
        {/* Top-Left: Pill selector bar for all models */}
        <nav
          aria-label="Hardware and system models"
          className="pointer-events-auto flex min-w-0 max-w-full flex-wrap items-center gap-1 rounded-2xl border border-white/10 bg-[#11161f]/95 p-1 shadow-lg sm:rounded-[22px]"
        >
          {HARDWARE_MODELS.map((model) => {
            const active = model.id === activeModelId;
            return (
              <button
                key={model.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectModel(model.id)}
                className={`min-h-[34px] cursor-pointer whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium tracking-wide transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:text-[13px] ${
                  active
                    ? 'bg-sky-500 text-slate-950 font-semibold shadow-sm'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                {model.label}
              </button>
            );
          })}
        </nav>

        {/* Top-Right: Live AR + Hand Control + AR Options + Explode/Assemble */}
        <div className="pointer-events-none flex shrink-0 flex-col items-end gap-2">
          <div className="pointer-events-none flex flex-wrap items-center justify-end gap-1.5">
            <div className="pointer-events-auto relative flex flex-col items-end">
              <button
                type="button"
                aria-pressed={liveArActive}
                onClick={toggleLiveAr}
                className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:text-[13px] ${
                  liveArActive
                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-200 font-semibold'
                    : liveArLoading
                      ? 'border-amber-400/40 bg-[#11161f]/95 text-amber-200'
                      : 'border-white/10 bg-[#11161f]/95 text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {liveArLoading ? 'Live AR...' : 'Live AR'}
              </button>
              {liveArError && (
                <div
                  role="alert"
                  className="mt-1.5 flex max-w-[260px] items-center gap-2 rounded-lg border border-rose-400/35 bg-[#11161f]/95 px-2.5 py-1 text-[11px] text-rose-200 shadow-lg"
                >
                  <span>{liveArError}</span>
                  <button
                    type="button"
                    onClick={clearLiveArError}
                    aria-label="Dismiss Live AR error"
                    className="shrink-0 cursor-pointer text-rose-300 hover:text-white"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>

            <div className="pointer-events-auto relative flex flex-col items-end">
              <button
                type="button"
                aria-pressed={handStatus === 'active'}
                onClick={toggleHandControl}
                className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:text-[13px] ${
                  handStatus === 'active'
                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-200 font-semibold'
                    : handStatus === 'loading'
                      ? 'border-amber-400/40 bg-[#11161f]/95 text-amber-200'
                      : handStatus === 'error'
                        ? 'border-rose-400/50 bg-[#11161f]/95 text-rose-200'
                        : 'border-white/10 bg-[#11161f]/95 text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <Hand className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {handStatus === 'active'
                  ? 'Hand Control: Active'
                  : handStatus === 'loading'
                    ? 'Hand Control: Loading...'
                    : 'Hand Control: Off'}
              </button>
              {handStatus === 'error' && handError && (
                <div
                  role="alert"
                  className="mt-1.5 flex items-center gap-2 rounded-lg border border-rose-400/35 bg-[#11161f]/95 px-2.5 py-1 text-[11px] text-rose-200 shadow-lg"
                >
                  <span>{handError}</span>
                  <button
                    type="button"
                    onClick={dismissHandError}
                    aria-label="Dismiss camera error"
                    className="cursor-pointer text-rose-300 hover:text-white"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>

            <AROptionsMenu is2DMode={isSiEngineModel} />

            <div
              role="group"
              aria-label="Assembly controls"
              className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-[#11161f]/95 p-1 shadow-lg"
            >
              <button
                type="button"
                aria-pressed={isExploded}
                onClick={() => {
                  setIsExploded(true);
                  if (isDrilling) setDrillingRunning(false);
                  if (isBrain) setBrainExplodePercent(100);
                }}
                className={`min-h-[36px] cursor-pointer whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-medium tracking-wide transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:text-[13px] ${
                  isExploded
                    ? 'bg-sky-500 text-slate-950 font-semibold shadow-sm'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                Explode
              </button>
              <button
                type="button"
                aria-pressed={!isExploded}
                onClick={() => {
                  setIsExploded(false);
                  if (isBrain) setBrainExplodePercent(0);
                }}
                className={`min-h-[36px] cursor-pointer whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-medium tracking-wide transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:text-[13px] ${
                  !isExploded
                    ? 'bg-slate-200 text-slate-950 font-semibold shadow-sm'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                Assemble
              </button>
            </div>
          </div>

          {isHeartModel && (
            <div
              role="group"
              aria-label="Human Heart controls"
              className="pointer-events-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5 rounded-2xl border border-rose-200/15 bg-[#120b0d]/95 p-1.5 shadow-xl"
            >
              <button
                type="button"
                aria-pressed={heartHeartbeat}
                onClick={() => setHeartHeartbeat((prev) => !prev)}
                className={`min-h-[34px] cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400 ${
                  heartHeartbeat
                    ? 'bg-rose-500 text-slate-950 font-semibold shadow-sm'
                    : 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                }`}
              >
                {heartHeartbeat ? 'Heartbeat: On' : 'Heartbeat: Off'}
              </button>
              <span className="rounded-full border border-rose-300/20 bg-rose-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-rose-200 whitespace-nowrap">
                {heartHeartbeat ? '72 BPM' : 'Paused'}
              </span>
              <button
                type="button"
                aria-pressed={heartShowLabels}
                onClick={() => setHeartShowLabels((prev) => !prev)}
                className={`min-h-[34px] cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400 ${
                  heartShowLabels
                    ? 'bg-rose-200/20 text-rose-100 border border-rose-200/30'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {heartShowLabels ? 'Labels: On' : 'Labels: Off'}
              </button>
              <button
                type="button"
                onClick={() => setHeartResetViewToken((t) => t + 1)}
                className="min-h-[34px] cursor-pointer whitespace-nowrap rounded-full bg-white/8 px-3.5 py-1 text-xs font-medium text-slate-200 transition-colors duration-150 hover:bg-white/14 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400"
              >
                Reset View
              </button>
            </div>
          )}

          {isRaspberryPi4 && (
            <section
              aria-label="Raspberry Pi 4 inspector controls"
              className="pointer-events-auto flex w-[280px] flex-col gap-3 rounded-2xl border border-white/12 bg-[#10141a]/95 p-4 shadow-xl sm:w-[300px]"
            >
              <div className="flex flex-col gap-1">
                <span className="w-fit rounded-full bg-yellow-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-yellow-400 uppercase">
                  3D Hardware Explorer
                </span>
                <h2 className="text-sm font-semibold text-slate-100">
                  Raspberry Pi 4 Model B
                </h2>
                <p className="text-[11.5px] leading-relaxed text-slate-400">
                  Click any component on the board to display its 3D callout label and hardware details.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[10px] font-medium tracking-wider text-slate-400 uppercase">
                  Selected Component
                </div>
                <div
                  id="part-name"
                  className="mt-1 text-[13px] font-semibold text-yellow-400"
                >
                  {selectedPart ? selectedPart.name : 'Click any part to inspect'}
                </div>
                <div
                  id="part-info"
                  className="mt-1 text-[11.5px] leading-relaxed text-slate-400"
                >
                  {selectedPart
                    ? selectedPart.role
                    : 'Use Explode / Assemble to separate board layers and inspect individual connectors and ICs.'}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsExploded((prev) => !prev)}
                  className={`col-span-2 min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    isExploded
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {isExploded ? 'Assemble Board' : 'Explode Board'}
                </button>
                <button
                  type="button"
                  onClick={() => setRpiShowAllLabels((prev) => !prev)}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    rpiShowAllLabels
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {rpiShowAllLabels ? 'Hide All Labels' : 'Show All Labels'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPartId(null);
                    setRpiResetViewToken((t) => t + 1);
                  }}
                  className="min-h-[34px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-100 transition-colors duration-150 hover:border-yellow-500 hover:text-yellow-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400"
                >
                  Reset View
                </button>
              </div>

              <p className="text-[11px] text-slate-400">
                Left-drag: Rotate · Scroll: Zoom · Right-drag: Pan
              </p>
            </section>
          )}

          {isEsp32 && (
            <section
              aria-label="ESP32 DevKit V1 inspector controls"
              className="pointer-events-auto flex w-[280px] flex-col gap-3 rounded-2xl border border-white/12 bg-[#10141a]/95 p-4 shadow-xl sm:w-[300px]"
            >
              <div className="flex flex-col gap-1">
                <span className="w-fit rounded-full bg-yellow-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-yellow-400 uppercase">
                  3D Hardware Explorer
                </span>
                <h2 className="text-sm font-semibold text-slate-100">
                  ESP32 DevKit V1
                </h2>
                <p className="text-[11.5px] leading-relaxed text-slate-400">
                  Click any component on the DOIT 30-pin development board to pin its 3D callout label and hardware specs.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[10px] font-medium tracking-wider text-slate-400 uppercase">
                  Selected Component
                </div>
                <div
                  id="part-name"
                  className="mt-1 text-[13px] font-semibold text-yellow-400"
                >
                  {selectedPart ? selectedPart.name : 'Click any part to inspect'}
                </div>
                <div
                  id="part-info"
                  className="mt-1 text-[11.5px] leading-relaxed text-slate-400"
                >
                  {selectedPart
                    ? selectedPart.role
                    : 'Use Explode Board to separate the ESP-WROOM-32 module, regulators, switches, and GPIO headers.'}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsExploded((prev) => !prev)}
                  className={`col-span-2 min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    isExploded
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {isExploded ? 'Assemble Board' : 'Explode Board'}
                </button>
                <button
                  type="button"
                  onClick={() => setEsp32ShowAllLabels((prev) => !prev)}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    esp32ShowAllLabels
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {esp32ShowAllLabels ? 'Hide All Labels' : 'Show All Labels'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPartId(null);
                    setEsp32ResetViewToken((t) => t + 1);
                  }}
                  className="min-h-[34px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-100 transition-colors duration-150 hover:border-yellow-500 hover:text-yellow-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400"
                >
                  Reset View
                </button>
              </div>

              <p className="text-[11px] text-slate-400">
                Left-drag: Rotate · Scroll: Zoom · Right-drag: Pan · Click Part: Label &amp; Specs
              </p>
            </section>
          )}

          {isArduino && (
            <section
              aria-label="Arduino Uno R3 inspector controls"
              className="pointer-events-auto flex w-[280px] flex-col gap-3 rounded-2xl border border-white/12 bg-[#10141a]/95 p-4 shadow-xl sm:w-[300px]"
            >
              <div className="flex flex-col gap-1">
                <span className="w-fit rounded-full bg-yellow-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-yellow-400 uppercase">
                  3D Hardware Explorer
                </span>
                <h2 className="text-sm font-semibold text-slate-100">
                  Arduino Uno R3
                </h2>
                <p className="text-[11.5px] leading-relaxed text-slate-400">
                  Click any component on the microcontroller board to pin its 3D callout label and hardware details.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[10px] font-medium tracking-wider text-slate-400 uppercase">
                  Selected Component
                </div>
                <div
                  id="part-name"
                  className="mt-1 text-[13px] font-semibold text-yellow-400"
                >
                  {selectedPart ? selectedPart.name : 'Click any part to inspect'}
                </div>
                <div
                  id="part-info"
                  className="mt-1 text-[11.5px] leading-relaxed text-slate-400"
                >
                  {selectedPart
                    ? selectedPart.role
                    : 'Use Explode Board to separate headers, ICs, and connectors from the teal PCB.'}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsExploded((prev) => !prev)}
                  className={`col-span-2 min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    isExploded
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {isExploded ? 'Assemble Board' : 'Explode Board'}
                </button>
                <button
                  type="button"
                  onClick={() => setArduinoShowAllLabels((prev) => !prev)}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    arduinoShowAllLabels
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {arduinoShowAllLabels ? 'Hide All Labels' : 'Show All Labels'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPartId(null);
                    setArduinoResetViewToken((t) => t + 1);
                  }}
                  className="min-h-[34px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-100 transition-colors duration-150 hover:border-yellow-500 hover:text-yellow-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400"
                >
                  Reset View
                </button>
              </div>

              <p className="text-[11px] text-slate-400">
                Left-drag: Rotate · Scroll: Zoom · Right-drag: Pan · Click Part: Label &amp; Specs
              </p>
            </section>
          )}

          {isLathe && (
            <section
              aria-label="Engine Center Lathe inspector controls"
              className="pointer-events-auto flex w-[280px] flex-col gap-3 rounded-2xl border border-white/12 bg-[#10141a]/95 p-4 shadow-xl sm:w-[300px]"
            >
              <div className="flex flex-col gap-1">
                <span className="w-fit rounded-full bg-yellow-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-yellow-400 uppercase">
                  3D Machine Tool Studio
                </span>
                <h2 className="text-sm font-semibold text-slate-100">
                  Engine Center Lathe
                </h2>
                <p className="text-[11.5px] leading-relaxed text-slate-400">
                  Click any machine assembly to pin its 3D callout label and inspect its mechanical function.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[10px] font-medium tracking-wider text-slate-400 uppercase">
                  Selected Assembly
                </div>
                <div
                  id="part-name"
                  className="mt-1 text-[13px] font-semibold text-yellow-400"
                >
                  {selectedPart ? selectedPart.name : 'Click any part to inspect'}
                </div>
                <div
                  id="part-info"
                  className="mt-1 text-[11.5px] leading-relaxed text-slate-400"
                >
                  {selectedPart
                    ? selectedPart.role
                    : 'Use Explode Lathe to separate sub-assemblies or Run Spindle to animate turning and carriage feed.'}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsExploded((prev) => !prev)}
                  className={`col-span-2 min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    isExploded
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {isExploded ? 'Assemble Lathe' : 'Explode Lathe'}
                </button>
                <button
                  type="button"
                  onClick={() => setLatheSpinning((prev) => !prev)}
                  className={`col-span-2 min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    latheSpinning
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {latheSpinning ? 'Stop Spindle' : 'Run Spindle & Feed'}
                </button>
                <button
                  type="button"
                  onClick={() => setLatheShowAllLabels((prev) => !prev)}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 ${
                    latheShowAllLabels
                      ? 'border-yellow-500 bg-yellow-500/15 text-yellow-400'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-yellow-500 hover:text-yellow-400'
                  }`}
                >
                  {latheShowAllLabels ? 'Hide All Labels' : 'Show All Labels'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPartId(null);
                    setLatheResetViewToken((t) => t + 1);
                  }}
                  className="min-h-[34px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-100 transition-colors duration-150 hover:border-yellow-500 hover:text-yellow-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400"
                >
                  Reset View
                </button>
              </div>

              <p className="text-[11px] text-slate-400">
                Left-drag: Rotate · Scroll: Zoom · Right-drag: Pan · Click Part: Label &amp; Specs
              </p>
            </section>
          )}

          {isDrilling && (
            <section
              aria-label="Pillar Drilling Machine inspector controls"
              className="pointer-events-auto flex w-[290px] flex-col gap-3 rounded-2xl border border-white/12 bg-[#0b111c]/95 p-4 shadow-xl sm:w-[310px]"
            >
              <div className="flex flex-col gap-1">
                <span className="w-fit rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-sky-400 uppercase">
                  3D Machine Tool Studio
                </span>
                <h2 className="text-sm font-semibold text-slate-100">
                  Pillar Drilling Machine
                </h2>
                <p className="text-[11.5px] leading-relaxed text-slate-400">
                  Click any of the 9 sub-assemblies to highlight it and inspect its engineering specification.
                </p>
              </div>

              {(() => {
                const info =
                  selectedPartId && selectedPartId in DRILLING_PART_INFO
                    ? DRILLING_PART_INFO[selectedPartId as DrillingAssemblyId]
                    : null;
                return (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <div className="text-[10px] font-medium tracking-wider text-sky-400 uppercase">
                      {info ? info.category : 'Selected Assembly'}
                    </div>
                    <div
                      id="part-name"
                      className="mt-1 text-[13px] font-semibold text-slate-100"
                    >
                      {info ? info.title : 'Click any assembly to inspect'}
                    </div>
                    <div
                      id="part-info"
                      className="mt-1.5 font-mono text-[11.5px] leading-relaxed text-amber-300"
                    >
                      {info
                        ? info.formula
                        : 'Use Explode View to separate all 9 sub-assemblies or Run Drill to animate cutting & chip ejection.'}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsExploded((prev) => {
                      const next = !prev;
                      if (next) setDrillingRunning(false);
                      return next;
                    });
                  }}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                    isExploded
                      ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-sky-400 hover:text-sky-300'
                  }`}
                >
                  {isExploded ? 'Assemble View' : 'Explode View'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrillingRunning((prev) => {
                      const next = !prev;
                      if (next) setIsExploded(false);
                      return next;
                    });
                  }}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                    drillingRunning
                      ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-amber-400 hover:text-amber-300'
                  }`}
                >
                  {drillingRunning ? 'Stop Drill' : 'Run Drill'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsExploded(false);
                    setDrillingRunning(false);
                    setSelectedPartId(null);
                    setDrillingResetViewToken((t) => t + 1);
                  }}
                  className="col-span-2 min-h-[34px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-100 transition-colors duration-150 hover:border-sky-400 hover:text-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                >
                  Reset View
                </button>
              </div>

              <p className="text-[11px] text-slate-400">
                Left-drag: Rotate · Scroll: Zoom · Right-drag: Pan · Click Part: Inspect Formula
              </p>
            </section>
          )}

          {isIcEngine && (
            <section
              aria-label="IC Engine cycle controls"
              className="pointer-events-auto flex w-[268px] flex-col gap-2.5 rounded-2xl border border-white/10 bg-[#11161f]/95 p-3.5 shadow-xl sm:w-[284px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  data-testid="ic-stroke-stage"
                  className={`text-xs font-semibold tracking-wider ${
                    icTelemetry.phaseIndex === 0
                      ? 'text-sky-400'
                      : icTelemetry.phaseIndex === 1
                        ? 'text-amber-400'
                        : icTelemetry.phaseIndex === 2
                          ? 'text-orange-400'
                          : 'text-slate-300'
                  }`}
                >
                  {icTelemetry.phaseName}
                </span>
                <span className="font-mono text-[10px] font-medium tracking-wider text-slate-400">
                  CLOCKWISE
                </span>
              </div>

              <div className="flex items-baseline justify-between rounded-xl border border-white/8 bg-[#0b0e14]/80 px-3 py-2">
                <span className="text-[11px] font-medium text-slate-400">
                  Crankshaft Angle
                </span>
                <span
                  data-testid="ic-crank-angle"
                  className="font-mono text-sm font-semibold tabular-nums text-slate-100"
                >
                  {icTelemetry.degrees}° / 720°
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setIcRunning(true)}
                  disabled={icRunning}
                  className={`min-h-[32px] cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                    icRunning
                      ? 'bg-sky-500 text-slate-950 font-semibold cursor-default'
                      : 'bg-white/8 text-slate-200 hover:bg-white/14'
                  }`}
                >
                  Start
                </button>
                <button
                  type="button"
                  onClick={() => setIcRunning(false)}
                  disabled={!icRunning}
                  className={`min-h-[32px] cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                    !icRunning
                      ? 'bg-amber-400 text-slate-950 font-semibold cursor-default'
                      : 'bg-white/8 text-slate-200 hover:bg-white/14'
                  }`}
                >
                  Pause
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIcRunning(false);
                    setIcResetToken((t) => t + 1);
                  }}
                  className="min-h-[32px] cursor-pointer rounded-lg bg-white/8 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors duration-150 hover:bg-white/14 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                >
                  Reset
                </button>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="ic-speed-slider"
                    className="font-medium text-slate-300"
                  >
                    Engine Speed
                  </label>
                  <span className="font-mono tabular-nums text-slate-200">
                    {icSpeed.toFixed(1)}×
                  </span>
                </div>
                <input
                  id="ic-speed-slider"
                  type="range"
                  min={0.3}
                  max={3.0}
                  step={0.1}
                  value={icSpeed}
                  onChange={(e) => setIcSpeed(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-sky-400"
                />
              </div>

              <p className="text-[11px] text-slate-400">
                Drag to orbit · Scroll to zoom
              </p>
            </section>
          )}

          {isTaperTurning && (
            <section
              aria-label="Taper Turning Compound Rest controls"
              className="pointer-events-auto flex w-[290px] flex-col gap-3 rounded-2xl border border-white/12 bg-[#0d1520]/95 p-4 shadow-xl sm:w-[320px]"
            >
              <div className="flex flex-col gap-1">
                <span className="w-fit rounded-full bg-[#e0a82e]/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#e0a82e] uppercase">
                  Compound Rest Method
                </span>
                <h2 className="text-sm font-semibold text-slate-100">
                  3D Taper Turning
                </h2>
                <p className="text-[11.5px] leading-relaxed text-slate-300">
                  Swivel angle = half the included taper ={' '}
                  {((TAPER_TH * 180) / Math.PI).toFixed(1)}° (included{' '}
                  {((2 * TAPER_TH * 180) / Math.PI).toFixed(1)}°). Diameter{' '}
                  {(2 * TAPER_R0).toFixed(1)} to {(2 * TAPER_R1).toFixed(1)} over{' '}
                  {TAPER_LT.toFixed(1)} units.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={taperPlaying}
                  onClick={() => setTaperPlaying((prev) => !prev)}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                    taperPlaying
                      ? 'border-[#e0a82e] bg-[#e0a82e]/20 text-[#e0a82e]'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-[#e0a82e] hover:text-[#e0a82e]'
                  }`}
                >
                  {taperPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  aria-pressed={taperShowLabels}
                  onClick={() => setTaperShowLabels((prev) => !prev)}
                  className={`min-h-[34px] cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                    taperShowLabels
                      ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                      : 'border-white/12 bg-white/[0.04] text-slate-100 hover:border-sky-400 hover:text-sky-300'
                  }`}
                >
                  {taperShowLabels ? 'Hide Labels' : 'Show Labels'}
                </button>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="taper-speed-slider"
                    className="font-medium text-slate-300"
                  >
                    Speed
                  </label>
                  <span className="font-mono tabular-nums text-slate-200">
                    {taperSpeed.toFixed(1)}×
                  </span>
                </div>
                <input
                  id="taper-speed-slider"
                  type="range"
                  min={0.2}
                  max={3.0}
                  step={0.1}
                  value={taperSpeed}
                  onChange={(e) => setTaperSpeed(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-[#e0a82e]"
                />
              </div>

              <p className="text-[11px] text-slate-400">
                Left-drag: Orbit · Scroll: Zoom · Right-drag: Pan
              </p>
            </section>
          )}

          {isMachineModel && (
            <div
              role="group"
              aria-label="Machine tool controls"
              className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-[#11161f]/95 p-1 shadow-lg"
            >
              <button
                type="button"
                aria-pressed={isSimulationPlaying}
                onClick={() => setIsSimulationPlaying((prev) => !prev)}
                className={`min-h-[34px] cursor-pointer whitespace-nowrap rounded-full px-4 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                  isSimulationPlaying
                    ? 'bg-amber-400 text-slate-950 font-semibold shadow-sm'
                    : 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/30'
                }`}
              >
                {isSimulationPlaying ? 'Machine Pause' : 'Machine Run'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-Center: Compact inspection card ONLY visible when a 3D part is clicked */}
      {selectedPart && !isBrain && !isLathe && !isArduino && !isEsp32 && !isDrilling && (
        <section
          aria-live="polite"
          data-testid="part-inspection-card"
          style={{ bottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))' }}
          className="pointer-events-auto fixed left-1/2 z-10 w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-white/12 bg-[#11161f]/95 px-5 py-3.5 shadow-2xl"
        >
          <h2 className="font-display text-sm font-semibold tracking-tight text-slate-50 sm:text-[15px]">
            {selectedPart.name}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-300 sm:text-[13px]">
            {selectedPart.role}
          </p>
        </section>
      )}

      {/* Bottom-Center: Compact frosted-glass pill bar while Live AR is active (z-30) */}
      {liveArActive && (
        <div
          role="toolbar"
          aria-label="Live AR controls"
          style={{
            bottom:
              selectedPart && !isBrain && !isLathe && !isArduino && !isEsp32 && !isDrilling
                ? 'calc(6.25rem + env(safe-area-inset-bottom, 0px))'
                : isBfs || isDfs
                  ? 'calc(5rem + env(safe-area-inset-bottom, 0px))'
                  : isBrain
                    ? 'calc(3.5rem + env(safe-area-inset-bottom, 0px))'
                    : 'calc(1rem + env(safe-area-inset-bottom, 0px))',
          }}
          className="pointer-events-auto fixed left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/15 bg-[#11161f]/82 p-1 shadow-2xl backdrop-blur-md"
        >
          <button
            type="button"
            disabled={liveArLoading}
            onClick={flipLiveArCamera}
            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${liveArLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Flip
          </button>
          <button
            type="button"
            onClick={triggerReset}
            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Reset
          </button>
          <button
            type="button"
            onClick={exitLiveAr}
            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-white/10 px-3.5 py-1 text-xs font-semibold text-slate-100 transition-colors hover:bg-rose-500/25 hover:text-rose-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Exit AR
          </button>
        </div>
      )}
    </main>
  );
}
