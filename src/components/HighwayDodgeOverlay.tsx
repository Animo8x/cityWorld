import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CarFront,
  Clock,
  Coins,
  Gauge,
  Pause,
  RotateCcw,
  Trophy,
  Zap,
} from 'lucide-react';
import { HudSnapshot } from '../game/types';
import { getText } from '../i18n/translations';

export function formatDodgeSeconds(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSec = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSec) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${tenths}`;
}

interface HighwayDodgeOverlayProps {
  hud: HudSnapshot;
  buttonScale: number;
  buttonOpacity: number;
  onSteer: (dir: -1 | 0 | 1) => void;
  onPause: () => void;
  onRetry: () => void;
  onBackToModes: () => void;
}

export const HighwayDodgeOverlay: React.FC<HighwayDodgeOverlayProps> = ({
  hud,
  buttonScale,
  buttonOpacity,
  onSteer,
  onPause,
  onRetry,
  onBackToModes,
}) => {
  const [pressedDir, setPressedDir] = useState<-1 | 0 | 1>(0);

  if (!hud.dodge.active || hud.phase !== 'playing') return null;

  const t = getText(hud.language);
  const isRtl = hud.language === 'ar';
  const d = hud.dodge;
  const effectiveScale = Math.min(1.18, Math.max(0.75, buttonScale));

  const pressDir = (dir: -1 | 1) => {
    setPressedDir(dir);
    onSteer(dir);
  };

  const releaseDir = (dir: -1 | 1) => {
    setPressedDir((prev) => {
      if (prev === dir) {
        onSteer(0);
        return 0;
      }
      return prev;
    });
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Compact Top Telemetry Bar */}
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="px-3 pt-3 sm:px-5 sm:pt-4 flex items-start justify-between gap-2"
      >
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 sm:gap-2.5 bg-slate-950/82 border border-slate-700/80 rounded-xl px-3 py-2 shadow-xl backdrop-blur-md">
          {/* Speed */}
          <div className="flex items-center gap-1.5 pe-2 border-e border-slate-800">
            <Gauge className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="text-[10px] font-bold text-slate-400 leading-none">{t.dodgeSpeedLabel}</div>
              <div className="text-sm sm:text-base font-black text-white tabular-nums leading-tight">
                {d.speedKmh} <span className="text-[10px] font-bold text-amber-300">km/h</span>
              </div>
            </div>
          </div>

          {/* Survival Time */}
          <div className="flex items-center gap-1.5 pe-2 border-e border-slate-800">
            <Clock className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <div className="text-[10px] font-bold text-slate-400 leading-none">{t.dodgeTimeLabel}</div>
              <div className="text-sm sm:text-base font-black text-sky-300 tabular-nums leading-tight">
                {formatDodgeSeconds(d.elapsedSec)}
              </div>
            </div>
          </div>

          {/* Countdown to Next $90 */}
          <div className="min-w-[105px] sm:min-w-[125px] pe-2 border-e border-slate-800">
            <div className="flex items-center justify-between gap-1.5 text-[10px] font-bold leading-none">
              <span className="text-slate-300 truncate">{t.dodgeNextRewardLabel}</span>
              <span className="text-emerald-300 font-black tabular-nums">{d.rewardCountdownSec}s</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-100"
                style={{ width: `${Math.round(d.rewardProgress * 100)}%` }}
              />
            </div>
          </div>

          {/* Earned Run Cash & Main Balance */}
          <div className="flex items-center gap-1.5">
            <Coins className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-[10px] font-bold text-slate-400 leading-none">{t.dodgeEarnedLabel}</div>
              <div className="text-xs sm:text-sm font-black text-emerald-400 tabular-nums leading-tight">
                +${d.earnedMoney.toLocaleString()}
                <span className="text-[10px] text-slate-400 font-bold ms-1.5">
                  (${hud.money.toLocaleString()})
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Best Record + Pause Button */}
        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          {d.bestTimeSec > 0 && (
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950/82 border border-amber-500/40 text-xs font-black text-amber-300 shadow-lg backdrop-blur-md tabular-nums">
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              <span>{formatDodgeSeconds(d.bestTimeSec)}</span>
            </div>
          )}
          <button
            onClick={onPause}
            className="p-2.5 rounded-xl bg-slate-950/85 hover:bg-slate-800 border border-slate-700 text-white shadow-lg cursor-pointer"
            aria-label="Pause"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Reward & Speed-Up Pop Alerts */}
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="mt-3 flex flex-col items-center gap-1.5 px-4"
      >
        {d.rewardAlertTimer > 0 && (
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-emerald-500/95 text-slate-950 font-black text-xs sm:text-sm shadow-xl border border-emerald-200 animate-bounce">
            <Coins className="w-4 h-4" />
            <span>{t.dodgeRewardPop}</span>
          </div>
        )}
        {d.speedAlertTimer > 0 && (
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-amber-500/95 text-slate-950 font-black text-xs sm:text-sm shadow-xl border border-amber-200">
            <Zap className="w-4 h-4" />
            <span>
              {t.dodgeSpeedPop} ({d.speedKmh} km/h)
            </span>
          </div>
        )}
      </div>

      {/* Compact Mobile Left & Right Steering Controls (always physical left/right) */}
      {!d.crashed && (
        <div
          dir="ltr"
          className="fixed inset-x-0 bottom-0 p-4 sm:p-6 flex items-end justify-between pointer-events-none"
          style={{ opacity: buttonOpacity }}
        >
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              pressDir(-1);
            }}
            onPointerUp={() => releaseDir(-1)}
            onPointerCancel={() => releaseDir(-1)}
            onPointerLeave={() => releaseDir(-1)}
            style={{ transform: `scale(${effectiveScale})`, transformOrigin: 'bottom left' }}
            className={`pointer-events-auto touch-none select-none w-20 h-16 sm:w-24 sm:h-18 rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 shadow-2xl backdrop-blur-md transition-colors cursor-pointer ${
              pressedDir === -1
                ? 'bg-amber-500 text-slate-950 border-amber-200'
                : 'bg-slate-950/78 hover:bg-slate-900/90 text-white border-cyan-400/60'
            }`}
            aria-label={t.dodgeLeftBtn}
          >
            <ArrowLeft className="w-6 h-6 sm:w-7 sm:h-7" />
            <span className="text-[11px] font-black tracking-wide">{t.dodgeLeftBtn}</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              pressDir(1);
            }}
            onPointerUp={() => releaseDir(1)}
            onPointerCancel={() => releaseDir(1)}
            onPointerLeave={() => releaseDir(1)}
            style={{ transform: `scale(${effectiveScale})`, transformOrigin: 'bottom right' }}
            className={`pointer-events-auto touch-none select-none w-20 h-16 sm:w-24 sm:h-18 rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 shadow-2xl backdrop-blur-md transition-colors cursor-pointer ${
              pressedDir === 1
                ? 'bg-amber-500 text-slate-950 border-amber-200'
                : 'bg-slate-950/78 hover:bg-slate-900/90 text-white border-cyan-400/60'
            }`}
            aria-label={t.dodgeRightBtn}
          >
            <ArrowRight className="w-6 h-6 sm:w-7 sm:h-7" />
            <span className="text-[11px] font-black tracking-wide">{t.dodgeRightBtn}</span>
          </button>
        </div>
      )}

      {/* Crash / End-of-Round Results Modal */}
      {d.crashed && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-40 pointer-events-auto bg-slate-950/86 flex items-center justify-center p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border-2 border-amber-400/75 p-5 sm:p-6 shadow-[0_24px_75px_rgba(0,0,0,0.92)]">
            <div className="flex flex-col items-center text-center">
              <div className="w-13 h-13 rounded-2xl bg-rose-500/20 border border-rose-400/60 flex items-center justify-center text-rose-400 mb-3">
                <CarFront className="w-7 h-7" />
              </div>

              {d.isNewRecord && (
                <div className="mb-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-500/20 border border-amber-400/60 text-amber-300 text-xs font-black">
                  <Award className="w-4 h-4" />
                  <span>{t.dodgeNewRecord}</span>
                </div>
              )}

              <h2 className="text-xl sm:text-2xl font-black text-white">{t.dodgeCrashTitle}</h2>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{t.dodgeCrashSub}</p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-950/85 border border-slate-800">
                <div className="text-[11px] font-bold text-slate-400">{t.dodgeResultTime}</div>
                <div className="mt-1 text-lg sm:text-xl font-black text-sky-300 tabular-nums">
                  {formatDodgeSeconds(d.elapsedSec)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/85 border border-slate-800">
                <div className="text-[11px] font-bold text-slate-400">{t.dodgeResultTopSpeed}</div>
                <div className="mt-1 text-lg sm:text-xl font-black text-amber-300 tabular-nums">
                  {d.topSpeedKmh} km/h
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/85 border border-emerald-500/40">
                <div className="text-[11px] font-bold text-slate-400">{t.dodgeResultEarned}</div>
                <div className="mt-1 text-lg sm:text-xl font-black text-emerald-400 tabular-nums">
                  +${d.earnedMoney.toLocaleString()}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/85 border border-slate-800">
                <div className="text-[11px] font-bold text-slate-400">{t.dodgeResultPrevBest}</div>
                <div className="mt-1 text-lg sm:text-xl font-black text-slate-200 tabular-nums">
                  {d.prevBestTimeSec > 0 ? formatDodgeSeconds(d.prevBestTimeSec) : '00:00.0'}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
              <button
                onClick={onRetry}
                className="flex-1 py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t.dodgeRetryBtn}</span>
              </button>
              <button
                onClick={onBackToModes}
                className="flex-1 py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs sm:text-sm border border-slate-700 cursor-pointer"
              >
                {t.dodgeBackToModesBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
