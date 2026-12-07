import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Car,
  ChevronUp,
  Crosshair,
  DoorOpen,
  Eye,
  Hand,
  Lightbulb,
  Map as MapIcon,
  Menu,
  Plane,
  Repeat,
  Star,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  HudSnapshot,
  Language,
  LocalPlayerHudSnapshot,
  LocalSplitCount,
  LocalSplitHudState,
  LocalSplitPaneInput,
} from '../game/types';
import { getText } from '../i18n/translations';

export type SplitActionName =
  | 'jump'
  | 'enter_exit'
  | 'interact'
  | 'punch'
  | 'fire'
  | 'cycle_weapon'
  | 'toggle_camera'
  | 'lights'
  | 'horn'
  | 'wings'
  | 'robot';

interface SplitScreenHUDProps {
  language: Language;
  localSplit: LocalSplitHudState;
  fps: number;
  buttonScale: number;
  buttonOpacity: number;
  banner?: HudSnapshot['missionBanner'];
  onVirtualInput: (slotIdx: number, patch: Partial<LocalSplitPaneInput>) => void;
  onRotateCamera: (slotIdx: number, dx: number, dy: number) => void;
  onZoomCamera: (slotIdx: number, deltaY: number) => void;
  onFiringChange: (slotIdx: number, active: boolean) => void;
  onAction: (slotIdx: number, action: SplitActionName) => void;
  onOpenMap: (slotIdx: number) => void;
  onOpenPause: () => void;
}

interface SplitPlayerPaneProps {
  player: LocalPlayerHudSnapshot;
  playerCount: LocalSplitCount;
  language: Language;
  buttonScale: number;
  buttonOpacity: number;
  className?: string;
  onVirtualInput: (slotIdx: number, patch: Partial<LocalSplitPaneInput>) => void;
  onRotateCamera: (slotIdx: number, dx: number, dy: number) => void;
  onZoomCamera: (slotIdx: number, deltaY: number) => void;
  onFiringChange: (slotIdx: number, active: boolean) => void;
  onAction: (slotIdx: number, action: SplitActionName) => void;
  onOpenMap: (slotIdx: number) => void;
}

const SplitPlayerPane: React.FC<SplitPlayerPaneProps> = ({
  player: p,
  playerCount,
  language,
  buttonScale,
  buttonOpacity,
  className = '',
  onVirtualInput,
  onRotateCamera,
  onZoomCamera,
  onFiringChange,
  onAction,
  onOpenMap,
}) => {
  const t = getText(language);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const joyRef = useRef<HTMLDivElement | null>(null);
  const joyPtrId = useRef<number | null>(null);
  const camPtrId = useRef<number | null>(null);
  const camLastPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [sprintLocked, setSprintLocked] = useState(false);
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 480, h: 360 });

  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setBox({ w: r.width, h: r.height });
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measure());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Auto-adapt scale so controls stay compact, responsive, and NEVER collide or overflow pane boundaries
  const userScale = Math.max(0.7, Math.min(1.4, buttonScale));
  const areaCap = playerCount >= 4 ? 0.88 : playerCount === 3 ? 0.94 : 1.0;
  const rawFit = Math.min(areaCap, box.w / 420, box.h / 260) * userScale;
  const maxWidthFit = Math.max(0.36, (box.w - 16) / 348);
  const maxHeightFit = Math.max(0.45, (box.h - 48) / 142);
  const effScale = Math.max(0.36, Math.min(1.12, rawFit, maxWidthFit, maxHeightFit));

  const sz = (px: number) => Math.max(16, Math.round(px * effScale));
  const fs = (px: number) => Math.max(8, Math.round(px * effScale));
  const iconSz = (px: number) => Math.max(11, Math.round(px * effScale));

  const joySize = sz(64);
  const joyInner = sz(24);
  const joyKnob = sz(26);
  const steerBtn = sz(42);
  const smallBtn = sz(28);
  const medBtn = sz(34);
  const priRound = sz(40);
  const gasW = sz(42);
  const gasH = sz(44);
  const brakeW = sz(36);
  const brakeH = sz(38);
  const gapPx = Math.max(3, Math.round(5 * effScale));

  const ctrlOpacity = Math.max(0.3, Math.min(1.0, buttonOpacity));
  const showDistrict = box.w >= 340;
  const hasPrompt = Boolean(p.interactionPrompt);
  const showVehiclePrompt = hasPrompt && p.interactionKind === 'vehicle';
  const showInteractPrompt = hasPrompt && p.interactionKind === 'interact';

  const updateJoystick = (clientX: number, clientY: number) => {
    const el = joyRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = Math.max(10, rect.width * 0.4);
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy });

    const nx = dx / maxR;
    const ny = -dy / maxR;
    const dead = 0.14;
    const moveX = Math.abs(nx) < dead ? 0 : nx;
    const moveY = Math.abs(ny) < dead ? 0 : ny;
    const autoSprint = dist > maxR * 0.88;
    onVirtualInput(p.index, { moveX, moveY, sprint: sprintLocked || autoSprint });
  };

  const resetJoystick = () => {
    joyPtrId.current = null;
    setKnob({ x: 0, y: 0 });
    onVirtualInput(p.index, { moveX: 0, moveY: 0, sprint: sprintLocked });
  };

  const hpPct = Math.max(0, Math.min(100, Math.round((p.health / Math.max(1, p.maxHealth)) * 100)));

  return (
    <div
      ref={paneRef}
      dir="ltr"
      className={`relative w-full h-full overflow-hidden select-none ${className}`}
      style={{ touchAction: 'none' }}
      onWheel={(e) => onZoomCamera(p.index, e.deltaY)}
    >
      {/* Independent Touch / Mouse Camera Drag Surface */}
      <div
        className="absolute inset-0 z-0"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          if (camPtrId.current !== null) return;
          camPtrId.current = e.pointerId;
          camLastPos.current = { x: e.clientX, y: e.clientY };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture errors on synthetic events
          }
        }}
        onPointerMove={(e) => {
          if (camPtrId.current !== e.pointerId) return;
          const dx = e.clientX - camLastPos.current.x;
          const dy = e.clientY - camLastPos.current.y;
          camLastPos.current = { x: e.clientX, y: e.clientY };
          onRotateCamera(p.index, dx, dy);
        }}
        onPointerUp={(e) => {
          if (camPtrId.current === e.pointerId) {
            camPtrId.current = null;
          }
        }}
        onPointerCancel={(e) => {
          if (camPtrId.current === e.pointerId) {
            camPtrId.current = null;
          }
        }}
      />

      {/* TOP PANE STATUS STRIP (Compact, independent per player, zero backdrop-blur) */}
      <div className="relative z-10 pointer-events-none flex items-center justify-between gap-2 px-2 pt-1.5">
        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-950/80 border border-white/15 min-w-0">
          <span
            className="px-1.5 py-0.2 rounded text-[10px] font-black text-slate-950 shrink-0"
            style={{ backgroundColor: p.accentColor }}
          >
            {p.tag}
          </span>
          <span className="text-[11px] font-bold text-white truncate max-w-[78px] sm:max-w-[110px]">
            {p.name}
          </span>
          <span className="text-slate-500 text-[10px]">·</span>
          <div className="w-10 sm:w-14 h-1.5 rounded-full bg-slate-800 overflow-hidden shrink-0">
            <div
              className={`h-full ${hpPct > 35 ? 'bg-emerald-400' : 'bg-rose-500'}`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
          <span className="text-[10px] font-bold text-emerald-300 tabular-nums shrink-0">
            ${p.money.toLocaleString()}
          </span>
        </div>

        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-950/80 border border-white/15 shrink-0">
          {p.inVehicle && (
            <span className="text-[10px] font-black text-amber-300 tabular-nums">
              {p.isPassenger
                ? `${t.passengerWithLabel} ${p.driverTag || ''}`
                : `${p.speedKmh} km/h`}
            </span>
          )}
          {!p.inVehicle && showDistrict && (
            <span className="text-[10px] font-semibold text-slate-300 truncate max-w-[95px]">
              {p.districtName}
            </span>
          )}
          {p.wantedStars > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-amber-400 tabular-nums">
              <Star className="w-2.5 h-2.5 fill-amber-400" />
              {p.wantedStars}
            </span>
          )}
        </div>
      </div>

      {/* CENTER CONTEXTUAL VEHICLE / INTERACT NOTICE */}
      {hasPrompt && !p.dead && (
        <div className="absolute top-9 inset-x-2 z-10 pointer-events-none flex justify-center">
          <div
            className={`px-2 py-0.5 rounded bg-slate-950/85 border text-[10px] font-bold truncate max-w-[85%] ${
              showInteractPrompt
                ? 'border-emerald-400/65 text-emerald-200'
                : 'border-amber-400/50 text-amber-200'
            }`}
          >
            {p.interactionPrompt}
          </div>
        </div>
      )}

      {/* PER-PANE NON-BLOCKING WASTED OVERLAY */}
      {p.dead && (
        <div className="absolute inset-0 z-20 bg-rose-950/80 flex flex-col items-center justify-center p-3 text-center">
          <div className="text-base sm:text-xl font-black tracking-wider text-rose-400 uppercase">
            {t.wastedTitle}
          </div>
          <div className="mt-1 text-xs font-bold text-slate-200 tabular-nums">
            {t.wastedRespawnShort.replace('{s}', String(p.respawnInSec))}
          </div>
        </div>
      )}

      {/* BOTTOM CONTROLS: ALWAYS LEFT = MOVEMENT, RIGHT = CAMERA & ACTIONS */}
      {!p.dead && (
        <div
          dir="ltr"
          className="absolute inset-x-0 bottom-0 z-10 pointer-events-none flex items-end justify-between px-2 pb-2"
          style={{ opacity: ctrlOpacity, touchAction: 'none' }}
        >
          {/* LEFT CLUSTER: MOVEMENT ONLY */}
          <div className="pointer-events-auto flex items-end shrink-0" style={{ gap: gapPx, touchAction: 'none' }}>
            {!p.inVehicle ? (
              <>
                <div
                  ref={joyRef}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    joyPtrId.current = e.pointerId;
                    updateJoystick(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (joyPtrId.current !== e.pointerId) return;
                    e.stopPropagation();
                    updateJoystick(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    if (joyPtrId.current !== e.pointerId) return;
                    e.stopPropagation();
                    resetJoystick();
                  }}
                  onPointerCancel={resetJoystick}
                  className="relative rounded-full bg-slate-950/75 border border-slate-400/70 flex items-center justify-center shadow-lg"
                  style={{ width: joySize, height: joySize, touchAction: 'none' }}
                  aria-label={`${p.tag} Move`}
                >
                  <div
                    className="rounded-full border border-slate-600/60 pointer-events-none"
                    style={{ width: joyInner, height: joyInner }}
                  />
                  <div
                    className="absolute rounded-full border-2 border-white shadow pointer-events-none"
                    style={{
                      width: joyKnob,
                      height: joyKnob,
                      backgroundColor: p.accentColor,
                      transform: `translate(${knob.x}px, ${knob.y}px)`,
                    }}
                  />
                </div>
                {!p.isSwimming && (
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const next = !sprintLocked;
                      setSprintLocked(next);
                      onVirtualInput(p.index, { sprint: next });
                    }}
                    style={{ width: smallBtn, height: smallBtn }}
                    className={`rounded-full border flex items-center justify-center shadow cursor-pointer ${
                      sprintLocked
                        ? 'bg-sky-400 border-white text-slate-950'
                        : 'bg-slate-950/80 border-slate-500 text-slate-200'
                    }`}
                    aria-label={`${p.tag} Sprint`}
                    title={language === 'ar' ? 'ركض سريع' : 'Sprint'}
                  >
                    <Zap style={{ width: iconSz(13), height: iconSz(13) }} />
                  </button>
                )}
              </>
            ) : p.isPassenger ? (
              <div className="px-2 py-1 rounded bg-slate-950/80 border border-slate-600 text-[9px] font-bold text-slate-300">
                {t.passengerWithLabel} {p.driverTag}
              </div>
            ) : (
              <div className="flex items-center" style={{ gap: gapPx }}>
                <button
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onVirtualInput(p.index, { steer: 1 });
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    onVirtualInput(p.index, { steer: 0 });
                  }}
                  onPointerCancel={() => onVirtualInput(p.index, { steer: 0 })}
                  style={{ width: steerBtn, height: steerBtn }}
                  className="rounded-xl bg-slate-950/85 active:bg-amber-400 active:text-slate-950 border border-slate-400/80 text-white flex items-center justify-center shadow"
                  aria-label={`${p.tag} Steer Left`}
                >
                  <ArrowLeft style={{ width: iconSz(18), height: iconSz(18) }} />
                </button>
                <button
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onVirtualInput(p.index, { steer: -1 });
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    onVirtualInput(p.index, { steer: 0 });
                  }}
                  onPointerCancel={() => onVirtualInput(p.index, { steer: 0 })}
                  style={{ width: steerBtn, height: steerBtn }}
                  className="rounded-xl bg-slate-950/85 active:bg-amber-400 active:text-slate-950 border border-slate-400/80 text-white flex items-center justify-center shadow"
                  aria-label={`${p.tag} Steer Right`}
                >
                  <ArrowRight style={{ width: iconSz(18), height: iconSz(18) }} />
                </button>
              </div>
            )}
          </div>

          {/* RIGHT CLUSTER: CAMERA & ACTIONS ONLY */}
          <div
            className="pointer-events-auto flex flex-col items-end shrink-0"
            style={{ gap: gapPx, touchAction: 'none' }}
          >
            {/* Top sub-row: Camera toggle + Contextual Secondary Actions */}
            <div className="flex items-center justify-end" style={{ gap: gapPx }}>
              {p.inVehicle ? (
                <>
                  {!p.isPassenger && (
                    <>
                      <button
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onAction(p.index, 'horn');
                        }}
                        style={{ width: smallBtn, height: smallBtn }}
                        className="rounded-full bg-slate-950/85 active:bg-slate-700 border border-slate-500 text-slate-200 flex items-center justify-center shadow"
                        aria-label={`${p.tag} Horn`}
                      >
                        <Volume2 style={{ width: iconSz(12), height: iconSz(12) }} />
                      </button>
                      <button
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onAction(p.index, 'lights');
                        }}
                        style={{ width: smallBtn, height: smallBtn }}
                        className={`rounded-full border flex items-center justify-center shadow ${
                          p.headlightsOn
                            ? 'bg-yellow-400 border-yellow-100 text-slate-950'
                            : 'bg-slate-950/85 border-slate-500 text-slate-300'
                        }`}
                        aria-label={`${p.tag} Lights`}
                      >
                        <Lightbulb style={{ width: iconSz(12), height: iconSz(12) }} />
                      </button>
                      {p.canDeployWings && (
                        <button
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onAction(p.index, 'wings');
                          }}
                          style={{ width: smallBtn, height: smallBtn }}
                          className={`rounded-full border flex items-center justify-center shadow ${
                            p.wingsDeployed
                              ? 'bg-yellow-400 border-yellow-100 text-slate-950'
                              : 'bg-slate-950/85 border-amber-400/70 text-amber-300'
                          }`}
                          aria-label={`${p.tag} Wings`}
                        >
                          <Plane style={{ width: iconSz(12), height: iconSz(12) }} />
                        </button>
                      )}
                      {p.canTransformRobot && (
                        <button
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onAction(p.index, 'robot');
                          }}
                          style={{ width: smallBtn, height: smallBtn }}
                          className={`rounded-full border flex items-center justify-center shadow ${
                            p.isRobotTransformed
                              ? 'bg-cyan-400 border-cyan-100 text-slate-950'
                              : 'bg-slate-950/85 border-cyan-400/70 text-cyan-300'
                          }`}
                          aria-label={`${p.tag} Robot`}
                        >
                          <Bot style={{ width: iconSz(12), height: iconSz(12) }} />
                        </button>
                      )}
                    </>
                  )}
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onOpenMap(p.index);
                    }}
                    style={{ width: smallBtn, height: smallBtn }}
                    className="rounded-full bg-slate-950/85 active:bg-sky-500 active:text-slate-950 border border-sky-400/75 text-sky-300 flex items-center justify-center shadow cursor-pointer"
                    aria-label={`${p.tag} Map`}
                    title={t.map}
                  >
                    <MapIcon style={{ width: iconSz(12), height: iconSz(12) }} />
                  </button>
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onAction(p.index, 'toggle_camera');
                    }}
                    style={{ width: smallBtn, height: smallBtn }}
                    className={`rounded-full border flex items-center justify-center shadow ${
                      p.firstPerson
                        ? 'bg-cyan-400 border-cyan-100 text-slate-950'
                        : 'bg-slate-950/85 border-slate-500 text-slate-200'
                    }`}
                    aria-label={`${p.tag} Camera`}
                    title={t.splitCamBtn}
                  >
                    <Eye style={{ width: iconSz(12), height: iconSz(12) }} />
                  </button>
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onAction(p.index, 'enter_exit');
                    }}
                    style={{
                      height: smallBtn,
                      paddingInline: Math.max(6, Math.round(8 * effScale)),
                      fontSize: fs(9),
                    }}
                    className="rounded-full bg-amber-500 active:bg-amber-400 text-slate-950 font-black flex items-center gap-1 shadow whitespace-nowrap"
                    aria-label={`${p.tag} Exit Vehicle`}
                  >
                    <Car style={{ width: iconSz(12), height: iconSz(12) }} />
                    <span>{t.exitCar}</span>
                  </button>
                </>
              ) : (
                <>
                  {showVehiclePrompt && (
                    <button
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onAction(p.index, 'enter_exit');
                      }}
                      style={{
                        height: smallBtn,
                        paddingInline: Math.max(6, Math.round(8 * effScale)),
                        fontSize: fs(9),
                      }}
                      className="rounded-full bg-amber-500 active:bg-amber-400 text-slate-950 font-black flex items-center gap-1 shadow whitespace-nowrap cursor-pointer"
                      aria-label={`${p.tag} Enter Vehicle`}
                    >
                      <Car style={{ width: iconSz(12), height: iconSz(12) }} />
                      <span>{t.drive}</span>
                    </button>
                  )}
                  {showInteractPrompt && (
                    <button
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onAction(p.index, 'interact');
                      }}
                      style={{
                        height: smallBtn,
                        paddingInline: Math.max(6, Math.round(8 * effScale)),
                        fontSize: fs(9),
                      }}
                      className="rounded-full bg-emerald-500 active:bg-emerald-400 text-slate-950 font-black flex items-center gap-1 shadow whitespace-nowrap cursor-pointer"
                      aria-label={`${p.tag} Interact`}
                    >
                      <DoorOpen style={{ width: iconSz(12), height: iconSz(12) }} />
                      <span>{t.interact}</span>
                    </button>
                  )}
                  {!p.isSwimming && !p.inInterior && (
                    <button
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onAction(p.index, 'cycle_weapon');
                      }}
                      style={{
                        height: smallBtn,
                        paddingInline: Math.max(6, Math.round(8 * effScale)),
                        fontSize: fs(9),
                        maxWidth: Math.round(92 * effScale),
                      }}
                      className="rounded-full bg-slate-950/85 active:bg-slate-800 border border-slate-500 text-slate-100 font-bold flex items-center gap-1 shadow whitespace-nowrap"
                      aria-label={`${p.tag} Switch Weapon`}
                    >
                      <Repeat
                        className="text-amber-400 shrink-0"
                        style={{ width: iconSz(10), height: iconSz(10) }}
                      />
                      <span className="truncate">{t.weaponNames[p.weaponId]}</span>
                    </button>
                  )}
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onOpenMap(p.index);
                    }}
                    style={{ width: smallBtn, height: smallBtn }}
                    className="rounded-full bg-slate-950/85 active:bg-sky-500 active:text-slate-950 border border-sky-400/75 text-sky-300 flex items-center justify-center shadow cursor-pointer"
                    aria-label={`${p.tag} Map`}
                    title={t.map}
                  >
                    <MapIcon style={{ width: iconSz(12), height: iconSz(12) }} />
                  </button>
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onAction(p.index, 'toggle_camera');
                    }}
                    style={{ width: smallBtn, height: smallBtn }}
                    className={`rounded-full border flex items-center justify-center shadow ${
                      p.firstPerson
                        ? 'bg-cyan-400 border-cyan-100 text-slate-950'
                        : 'bg-slate-950/85 border-slate-500 text-slate-200'
                    }`}
                    aria-label={`${p.tag} Camera`}
                    title={t.splitCamBtn}
                  >
                    <Eye style={{ width: iconSz(12), height: iconSz(12) }} />
                  </button>
                </>
              )}
            </div>

            {/* Bottom main action row */}
            {p.inVehicle ? (
              p.isPassenger ? null : (
                <div className="flex items-end" style={{ gap: gapPx }}>
                  {p.isAirplane || p.wingsDeployed ? (
                    <div className="flex flex-col" style={{ gap: 2 }}>
                      <button
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          onVirtualInput(p.index, { climb: 1 });
                        }}
                        onPointerUp={(e) => {
                          e.stopPropagation();
                          onVirtualInput(p.index, { climb: 0 });
                        }}
                        onPointerCancel={() => onVirtualInput(p.index, { climb: 0 })}
                        style={{ width: medBtn, height: Math.round(medBtn * 0.65), fontSize: fs(8) }}
                        className="rounded bg-sky-600/90 active:bg-sky-400 text-white font-black flex items-center justify-center"
                      >
                        ▲
                      </button>
                      <button
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          onVirtualInput(p.index, { climb: -1 });
                        }}
                        onPointerUp={(e) => {
                          e.stopPropagation();
                          onVirtualInput(p.index, { climb: 0 });
                        }}
                        onPointerCancel={() => onVirtualInput(p.index, { climb: 0 })}
                        style={{ width: medBtn, height: Math.round(medBtn * 0.65), fontSize: fs(8) }}
                        className="rounded bg-slate-950/85 border border-slate-500 text-amber-300 font-black flex items-center justify-center"
                      >
                        ▼
                      </button>
                    </div>
                  ) : (
                    <button
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        onVirtualInput(p.index, { handbrake: true });
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        onVirtualInput(p.index, { handbrake: false });
                      }}
                      onPointerCancel={() => onVirtualInput(p.index, { handbrake: false })}
                      style={{ width: medBtn, height: medBtn, fontSize: fs(8) }}
                      className="rounded-xl bg-slate-950/85 active:bg-amber-400 active:text-slate-950 border border-slate-500 text-amber-300 font-black flex items-center justify-center shadow"
                    >
                      {t.drift}
                    </button>
                  )}

                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onVirtualInput(p.index, { throttle: -1 });
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      onVirtualInput(p.index, { throttle: 0 });
                    }}
                    onPointerCancel={() => onVirtualInput(p.index, { throttle: 0 })}
                    style={{ width: brakeW, height: brakeH, fontSize: fs(9) }}
                    className="rounded-xl bg-rose-950/90 active:bg-rose-500 border border-rose-400/80 text-white font-black flex items-center justify-center shadow"
                  >
                    {t.brake}
                  </button>
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onVirtualInput(p.index, { throttle: 1 });
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      onVirtualInput(p.index, { throttle: 0 });
                    }}
                    onPointerCancel={() => onVirtualInput(p.index, { throttle: 0 })}
                    style={{ width: gasW, height: gasH, fontSize: fs(9) }}
                    className="rounded-xl bg-emerald-600/90 active:bg-emerald-400 active:text-slate-950 border border-emerald-300 text-white font-black flex flex-col items-center justify-center shadow"
                  >
                    <ChevronUp style={{ width: iconSz(14), height: iconSz(14) }} />
                    <span>{t.gas}</span>
                  </button>
                </div>
              )
            ) : (
              <div className="flex items-end" style={{ gap: gapPx }}>
                {!p.isSwimming && !p.inInterior && (
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onAction(p.index, 'punch');
                    }}
                    style={{ width: medBtn, height: medBtn, fontSize: fs(8) }}
                    className="rounded-full bg-orange-600/90 active:bg-orange-400 border border-orange-200 text-white font-black flex items-center justify-center shadow"
                    aria-label={`${p.tag} Punch`}
                    title={t.punch}
                  >
                    <Hand style={{ width: iconSz(13), height: iconSz(13) }} />
                  </button>
                )}
                {!p.isSwimming && !p.inInterior && p.weaponId !== 'fists' && (
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onFiringChange(p.index, true);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      onFiringChange(p.index, false);
                    }}
                    onPointerCancel={() => onFiringChange(p.index, false)}
                    style={{ width: priRound, height: priRound, fontSize: fs(8) }}
                    className="rounded-full bg-rose-600/90 active:bg-rose-400 active:text-slate-950 border border-rose-200 text-white font-black flex flex-col items-center justify-center shadow"
                    aria-label={`${p.tag} Fire`}
                  >
                    <Crosshair style={{ width: iconSz(13), height: iconSz(13) }} />
                    <span>{t.fire}</span>
                  </button>
                )}
                <button
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onAction(p.index, 'jump');
                  }}
                  style={{ width: priRound, height: priRound, fontSize: fs(8) }}
                  className="rounded-full bg-slate-950/85 active:bg-amber-400 active:text-slate-950 border border-slate-400 text-white font-black flex flex-col items-center justify-center shadow"
                  aria-label={`${p.tag} Jump`}
                >
                  <ChevronUp style={{ width: iconSz(13), height: iconSz(13) }} />
                  <span>{p.isSwimming ? t.swim : t.jump}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const SplitScreenHUD: React.FC<SplitScreenHUDProps> = ({
  language,
  localSplit,
  fps,
  buttonScale,
  buttonOpacity,
  banner,
  onVirtualInput,
  onRotateCamera,
  onZoomCamera,
  onFiringChange,
  onAction,
  onOpenMap,
  onOpenPause,
}) => {
  const count = localSplit.playerCount;
  const players = localSplit.players;

  if (!localSplit.active || players.length < 2) return null;

  return (
    <div dir="ltr" className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Split Grid Matching WebGL Scissor Viewports */}
      {count === 2 && (
        <div className="w-full h-full grid grid-cols-2 grid-rows-1">
          <SplitPlayerPane
            player={players[0]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="border-r border-white/25 pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
          <SplitPlayerPane
            player={players[1]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
        </div>
      )}

      {count === 3 && (
        <div className="w-full h-full grid grid-cols-2 grid-rows-2">
          <SplitPlayerPane
            player={players[0]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="border-r border-b border-white/25 pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
          <SplitPlayerPane
            player={players[1]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="border-b border-white/25 pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
          <SplitPlayerPane
            player={players[2]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="col-span-2 pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
        </div>
      )}

      {count === 4 && (
        <div className="w-full h-full grid grid-cols-2 grid-rows-2">
          <SplitPlayerPane
            player={players[0]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="border-r border-b border-white/25 pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
          <SplitPlayerPane
            player={players[1]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="border-b border-white/25 pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
          <SplitPlayerPane
            player={players[2]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="border-r border-white/25 pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
          <SplitPlayerPane
            player={players[3]}
            playerCount={count}
            language={language}
            buttonScale={buttonScale}
            buttonOpacity={buttonOpacity}
            className="pointer-events-auto"
            onVirtualInput={onVirtualInput}
            onRotateCamera={onRotateCamera}
            onZoomCamera={onZoomCamera}
            onFiringChange={onFiringChange}
            onAction={onAction}
            onOpenMap={onOpenMap}
          />
        </div>
      )}

      {/* Compact Top-Center Pause / Settings Trigger on Seam */}
      <button
        onClick={onOpenPause}
        className="pointer-events-auto absolute top-1 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-950/90 hover:bg-slate-800 border border-slate-600 text-[11px] font-extrabold text-white shadow-lg cursor-pointer whitespace-nowrap"
        aria-label="Pause and Settings"
      >
        <Menu className="w-3.5 h-3.5 text-amber-400" />
        <span className="tabular-nums text-emerald-300">{fps} FPS</span>
      </button>

      {/* Non-blocking Split Action Banner Toast */}
      {banner && (
        <div
          dir={language === 'ar' ? 'rtl' : 'ltr'}
          className="pointer-events-none absolute top-9 left-1/2 -translate-x-1/2 z-30 max-w-[90vw] px-3 py-1.5 rounded-lg bg-slate-950/92 border border-amber-400/70 shadow-xl text-center"
        >
          <div className="text-[11px] font-black text-amber-300">{banner.title}</div>
          {banner.subtitle && (
            <div className="text-[10px] font-semibold text-slate-200">{banner.subtitle}</div>
          )}
        </div>
      )}
    </div>
  );
};
