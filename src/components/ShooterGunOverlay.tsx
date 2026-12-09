import React, { useEffect, useState } from 'react';
import {
  Award,
  Coins,
  Crosshair,
  MapPin,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  SHOOTER_MAP_ACCENTS,
  SHOOTER_MAPS_ORDER,
  SHOOTER_WEAPON_LADDER,
} from '../game/combat/shooterGunMode';
import { SPLIT_PLAYER_COLORS } from '../game/multiplayer/localSplitScreen';
import { HudSnapshot, ShooterMapId, WeaponId } from '../game/types';
import { getText } from '../i18n/translations';

interface ShooterGunOverlayProps {
  hud: HudSnapshot;
  onCloseLobby: () => void;
  onSetPlayerCount: (count: 2 | 3 | 4) => void;
  onSetPlayerNames: (names: [string, string, string, string]) => void;
  onStartWheel: () => void;
  onWheelComplete: () => void;
  onRematch: () => void;
  onNewMatchSpin: () => void;
  onBackToModes: () => void;
}

const WeaponSilhouetteSvg: React.FC<{ id: WeaponId }> = ({ id }) => {
  if (id === 'fists') {
    return (
      <svg viewBox="0 0 64 32" className="w-11 h-6 text-amber-300" fill="none" stroke="currentColor" strokeWidth="2.2">
        <rect x="14" y="10" width="16" height="14" rx="4" fill="currentColor" fillOpacity="0.22" />
        <rect x="34" y="8" width="16" height="14" rx="4" fill="currentColor" fillOpacity="0.22" />
        <path d="M18 10V7h8v3M38 8V5h8v3" />
      </svg>
    );
  }
  if (id === 'pistol') {
    return (
      <svg viewBox="0 0 64 32" className="w-11 h-6 text-sky-300" fill="currentColor">
        <rect x="12" y="8" width="38" height="7" rx="1.5" />
        <rect x="16" y="15" width="9" height="12" rx="1.5" transform="skewX(-8)" />
        <rect x="26" y="15" width="6" height="4" fillOpacity="0.45" />
      </svg>
    );
  }
  if (id === 'smg') {
    return (
      <svg viewBox="0 0 64 32" className="w-11 h-6 text-emerald-300" fill="currentColor">
        <rect x="10" y="9" width="32" height="8" rx="1.5" />
        <rect x="42" y="11" width="12" height="3.5" rx="1" />
        <rect x="24" y="17" width="5" height="11" rx="1" transform="skewX(-6)" />
        <rect x="14" y="17" width="6" height="9" rx="1" />
      </svg>
    );
  }
  if (id === 'shotgun') {
    return (
      <svg viewBox="0 0 64 32" className="w-11 h-6 text-orange-300" fill="currentColor">
        <rect x="6" y="10" width="50" height="4.5" rx="1" />
        <rect x="26" y="14.5" width="16" height="4" rx="1" fillOpacity="0.8" />
        <path d="M6 14 L18 14 L15 24 L4 22 Z" />
      </svg>
    );
  }
  if (id === 'rifle') {
    return (
      <svg viewBox="0 0 64 32" className="w-11 h-6 text-cyan-300" fill="currentColor">
        <rect x="8" y="11" width="38" height="6" rx="1" />
        <rect x="46" y="12.5" width="12" height="2.6" rx="1" />
        <rect x="22" y="7" width="10" height="3.5" rx="1" />
        <rect x="28" y="17" width="5" height="11" rx="1" transform="skewX(10)" />
        <rect x="12" y="17" width="6" height="9" rx="1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 32" className="w-11 h-6 text-rose-400" fill="currentColor">
      <rect x="10" y="11" width="38" height="8" rx="2" />
      <polygon points="48,7 60,15 48,23" />
      <rect x="6" y="9" width="4" height="12" rx="1" />
      <rect x="22" y="19" width="6" height="8" rx="1" />
    </svg>
  );
};

export const ShooterGunOverlay: React.FC<ShooterGunOverlayProps> = ({
  hud,
  onCloseLobby,
  onSetPlayerCount,
  onSetPlayerNames,
  onStartWheel,
  onWheelComplete,
  onRematch,
  onNewMatchSpin,
  onBackToModes,
}) => {
  const t = getText(hud.language);
  const isRtl = hud.language === 'ar';
  const shooter = hud.shooter;

  const [nameDrafts, setNameDrafts] = useState<[string, string, string, string]>(
    hud.localSplit.playerNames
  );
  const [wheelDeg, setWheelDeg] = useState(0);
  const [wheelDone, setWheelDone] = useState(false);

  useEffect(() => {
    setNameDrafts(hud.localSplit.playerNames);
  }, [hud.localSplit.playerNames]);

  // Animated spinning roulette wheel when wheelOpen turns true
  useEffect(() => {
    if (!shooter.wheelOpen) {
      setWheelDone(false);
      return;
    }
    setWheelDone(false);
    setWheelDeg(0);
    const targetIdx = Math.max(0, SHOOTER_MAPS_ORDER.indexOf(shooter.wheelSpinTarget));
    const sliceDeg = 360 / SHOOTER_MAPS_ORDER.length;
    // Align chosen slice top-center under pointer (0deg = top)
    const sliceCenterDeg = targetIdx * sliceDeg + sliceDeg * 0.5;
    const jitter = (Math.random() - 0.5) * 18;
    const finalAngle = 360 * 5 + (360 - sliceCenterDeg) + jitter;

    const rafId = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setWheelDeg(finalAngle);
      });
    });

    const revealTimer = window.setTimeout(() => {
      setWheelDone(true);
    }, 2850);

    const launchTimer = window.setTimeout(() => {
      onWheelComplete();
    }, 3950);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(revealTimer);
      window.clearTimeout(launchTimer);
    };
  }, [shooter.wheelOpen, shooter.wheelSpinTarget]);

  // 1. LOBBY MODAL
  if (shooter.lobbyOpen && !shooter.wheelOpen && !shooter.active) {
    const startWithNames = () => {
      onSetPlayerNames(nameDrafts);
      onStartWheel();
    };

    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="fixed inset-0 z-40 bg-slate-950/90 flex items-center justify-center p-3 sm:p-5 backdrop-blur-sm"
      >
        <div className="w-full max-w-3xl rounded-2xl bg-slate-900 border-2 border-rose-500/70 shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden flex flex-col max-h-[92vh]">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 bg-slate-950 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/60 flex items-center justify-center text-rose-400">
                <Crosshair className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-black text-white tracking-wide">
                  {t.shooterTitle}
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-400">{t.shooterSub}</p>
              </div>
            </div>
            <button
              onClick={onCloseLobby}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
            {/* Player Count & Editable Names + Separate Shooter Gun Points */}
            <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-white">
                  <Users className="w-4 h-4 text-rose-400" />
                  <span>{t.shooterPlayersLabel}</span>
                </div>
                <span className="text-[11px] font-bold text-amber-300 inline-flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5" />
                  {t.shooterPointsLabel}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {([2, 3, 4] as const).map((cnt) => (
                  <button
                    key={cnt}
                    onClick={() => onSetPlayerCount(cnt)}
                    className={`py-2.5 px-3 rounded-lg font-black text-xs sm:text-sm border cursor-pointer transition-colors ${
                      shooter.selectedCount === cnt
                        ? 'bg-rose-500 border-rose-300 text-white shadow-lg'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {cnt === 2
                      ? t.shooterPlayerCount2
                      : cnt === 3
                        ? t.shooterPlayerCount3
                        : t.shooterPlayerCount4}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {Array.from({ length: shooter.selectedCount }, (_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className="px-2 py-0.5 rounded text-[11px] font-black text-slate-950 shrink-0"
                        style={{ backgroundColor: SPLIT_PLAYER_COLORS[idx] }}
                      >
                        P{idx + 1}
                      </span>
                      <input
                        type="text"
                        maxLength={14}
                        value={nameDrafts[idx]}
                        onChange={(e) => {
                          const next = [...nameDrafts] as [string, string, string, string];
                          next[idx] = e.target.value;
                          setNameDrafts(next);
                        }}
                        onBlur={() => onSetPlayerNames(nameDrafts)}
                        className="w-full bg-transparent text-xs sm:text-sm font-bold text-white focus:outline-none"
                      />
                    </div>
                    <span className="text-[11px] font-black text-amber-300 tabular-nums shrink-0">
                      {(shooter.balances[idx] ?? 0).toLocaleString()} pts
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 6 Real Weapons Progression Showcase */}
            <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-white">
                  <Shield className="w-4 h-4 text-cyan-400" />
                  <span>{t.shooterWeaponsTitle}</span>
                </div>
                <span className="text-[11px] font-bold text-cyan-300">{t.shooterWeaponsSub}</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SHOOTER_WEAPON_LADDER.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-lg bg-slate-900/95 border border-slate-700/80 p-2.5 flex items-center gap-2.5"
                  >
                    <div className="shrink-0">
                      <WeaponSilhouetteSvg id={w.id} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-black text-amber-400 tabular-nums">
                        {t.shooterTierLabel} {w.tier + 1} / 6
                      </div>
                      <div className="text-xs font-extrabold text-white truncate">
                        {t.weaponNames[w.id]}
                      </div>
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        DMG {w.damage} · {w.magSize > 0 ? `MAG ${w.magSize}` : 'MELEE'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 5 Tactical Arenas Preview */}
            <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-white">
                <MapPin className="w-4 h-4 text-emerald-400" />
                <span>{t.shooterMapsTitle}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {SHOOTER_MAPS_ORDER.map((mId) => {
                  const mInfo = t.shooterMaps[mId];
                  const accent = SHOOTER_MAP_ACCENTS[mId].primary;
                  return (
                    <div
                      key={mId}
                      className="rounded-lg bg-slate-900 border border-slate-700/90 p-2.5"
                      style={{ borderTopWidth: 3, borderTopColor: accent }}
                    >
                      <div className="text-xs font-black text-white truncate">{mInfo.name}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2">{mInfo.tag}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer Start CTA */}
          <div className="px-5 py-3.5 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <button
              onClick={onCloseLobby}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs sm:text-sm cursor-pointer"
            >
              {t.shooterBackBtn}
            </button>
            <button
              onClick={startWithNames}
              className="flex-1 sm:flex-initial px-6 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 active:scale-[0.99] text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{t.shooterStartBtn}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. SPINNING RANDOM MAP WHEEL MODAL
  if (shooter.wheelOpen) {
    const selectedInfo = t.shooterMaps[shooter.wheelSpinTarget];
    const selectedAccent = SHOOTER_MAP_ACCENTS[shooter.wheelSpinTarget].primary;
    const sliceCount = SHOOTER_MAPS_ORDER.length;
    const sliceDeg = 360 / sliceCount;

    const polarToCartesian = (cx: number, cy: number, r: number, angleDeg: number) => {
      const rad = ((angleDeg - 90) * Math.PI) / 180;
      return {
        x: cx + r * Math.cos(rad),
        y: cy + r * Math.sin(rad),
      };
    };

    const describeArcSlice = (idx: number) => {
      const startAngle = idx * sliceDeg;
      const endAngle = (idx + 1) * sliceDeg;
      const start = polarToCartesian(150, 150, 140, endAngle);
      const end = polarToCartesian(150, 150, 140, startAngle);
      return `M 150 150 L ${start.x} ${start.y} A 140 140 0 0 0 ${end.x} ${end.y} Z`;
    };

    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="fixed inset-0 z-50 bg-slate-950/92 flex items-center justify-center p-4 backdrop-blur-sm"
      >
        <div className="w-full max-w-md rounded-2xl bg-slate-900 border-2 border-amber-400/70 p-5 sm:p-6 text-center shadow-[0_24px_80px_rgba(0,0,0,0.95)] space-y-4">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-white">{t.shooterWheelTitle}</h2>
            <p className="text-xs text-slate-400 mt-0.5">{t.shooterWheelSub}</p>
          </div>

          <div className="relative mx-auto w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
            {/* Stationary Pointer at Top */}
            <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 drop-shadow-lg">
              <div className="w-0 h-0 border-l-[12px] border-r-[12px] border-t-[20px] border-l-transparent border-r-transparent border-t-amber-400" />
            </div>

            <div
              className="w-full h-full rounded-full shadow-[0_0_40px_rgba(245,158,11,0.28)]"
              style={{
                transform: `rotate(${wheelDeg}deg)`,
                transition: 'transform 2.75s cubic-bezier(0.12, 0.85, 0.16, 1)',
              }}
            >
              <svg viewBox="0 0 300 300" className="w-full h-full">
                <circle cx="150" cy="150" r="146" fill="#0f172a" stroke="#f59e0b" strokeWidth="4" />
                {SHOOTER_MAPS_ORDER.map((mId: ShooterMapId, idx) => {
                  const midAngle = idx * sliceDeg + sliceDeg * 0.5;
                  const labelPt = polarToCartesian(150, 150, 88, midAngle);
                  const fill = SHOOTER_MAP_ACCENTS[mId].primary;
                  return (
                    <g key={mId}>
                      <path
                        d={describeArcSlice(idx)}
                        fill={fill}
                        fillOpacity={0.85}
                        stroke="#090d16"
                        strokeWidth="2.5"
                      />
                      <text
                        x={labelPt.x}
                        y={labelPt.y}
                        fill="#090d16"
                        fontSize="11.5"
                        fontWeight="900"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        transform={`rotate(${midAngle}, ${labelPt.x}, ${labelPt.y})`}
                      >
                        {t.shooterMaps[mId].name}
                      </text>
                    </g>
                  );
                })}
                <circle cx="150" cy="150" r="24" fill="#0f172a" stroke="#f8fafc" strokeWidth="3" />
              </svg>
            </div>
          </div>

          <div
            className="rounded-xl p-3 border transition-colors"
            style={{
              backgroundColor: wheelDone ? 'rgba(15, 23, 42, 0.95)' : 'rgba(15, 23, 42, 0.65)',
              borderColor: wheelDone ? selectedAccent : 'rgba(71, 85, 105, 0.5)',
            }}
          >
            {wheelDone ? (
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-400">
                  <Sparkles className="w-4 h-4" />
                  <span>{t.shooterWheelSelected}</span>
                </div>
                <div className="text-lg font-black text-white">{selectedInfo.name}</div>
                <div className="text-[11px] text-slate-300">{t.shooterWheelEntering}</div>
              </div>
            ) : (
              <div className="text-sm font-black text-amber-300">{t.shooterWheelSpinning}</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 3. POST-MATCH RESULTS MODAL
  if (shooter.active && shooter.finished) {
    const sorted = [...shooter.standings].sort(
      (a, b) => a.rank - b.rank || b.kills - a.kills || a.deaths - b.deaths
    );
    const winner = sorted[0];
    const mapName = t.shooterMaps[shooter.mapId]?.name ?? shooter.mapId;

    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="fixed inset-0 z-40 bg-slate-950/90 flex items-center justify-center p-3 sm:p-5 backdrop-blur-sm"
      >
        <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border-2 border-amber-400/75 shadow-[0_24px_80px_rgba(0,0,0,0.95)] overflow-hidden flex flex-col max-h-[92vh]">
          <div className="p-5 bg-slate-950 border-b border-slate-800 text-center space-y-2">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/60 flex items-center justify-center text-amber-400">
              <Trophy className="w-7 h-7" />
            </div>
            <h2 className="text-lg sm:text-2xl font-black text-white">{t.shooterResultsTitle}</h2>
            {winner && (
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-lg bg-slate-900 border border-amber-400/50 text-xs sm:text-sm font-black text-white">
                <Award className="w-4 h-4 text-amber-400" />
                <span>{t.shooterWinnerTag}:</span>
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-black text-slate-950"
                  style={{ backgroundColor: winner.accentColor }}
                >
                  {winner.tag}
                </span>
                <span>{winner.name}</span>
                <span className="text-rose-400 tabular-nums">({winner.kills}/15)</span>
              </div>
            )}
            <div className="text-xs font-bold text-slate-400">
              {t.shooterArenaPlayed}: <span className="text-cyan-300">{mapName}</span>
            </div>
          </div>

          <div className="p-4 sm:p-5 overflow-y-auto space-y-3">
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/80">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-black text-slate-400">
                    <th className="py-2.5 px-3 text-start">#</th>
                    <th className="py-2.5 px-3 text-start">{t.shooterColPlayer}</th>
                    <th className="py-2.5 px-2 text-center">{t.shooterColKills}</th>
                    <th className="py-2.5 px-2 text-center">{t.shooterColDeaths}</th>
                    <th className="py-2.5 px-2 text-start">{t.shooterColWeapon}</th>
                    <th className="py-2.5 px-2 text-end">{t.shooterColReward}</th>
                    <th className="py-2.5 px-3 text-end">{t.shooterColPoints}</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((s) => (
                    <tr
                      key={s.index}
                      className={`border-b border-slate-800/70 last:border-b-0 ${
                        s.rank === 1 ? 'bg-amber-500/10' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 font-black text-amber-400 tabular-nums">
                        #{s.rank}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-black text-slate-950 shrink-0"
                            style={{ backgroundColor: s.accentColor }}
                          >
                            {s.tag}
                          </span>
                          <span className="font-bold text-white truncate max-w-[110px]">
                            {s.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-center font-black text-rose-300 tabular-nums">
                        {s.kills}
                      </td>
                      <td className="py-2.5 px-2 text-center font-bold text-slate-300 tabular-nums">
                        {s.deaths}
                      </td>
                      <td className="py-2.5 px-2 text-xs font-bold text-cyan-300 whitespace-nowrap">
                        {s.weaponName} ({s.weaponTier + 1}/6)
                      </td>
                      <td className="py-2.5 px-2 text-end font-black text-emerald-400 tabular-nums">
                        +{s.rewardEarned}
                      </td>
                      <td className="py-2.5 px-3 text-end font-black text-amber-300 tabular-nums">
                        {s.shooterPoints.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="p-4 bg-slate-950 border-t border-slate-800 flex flex-col sm:flex-row gap-2.5">
            <button
              onClick={onRematch}
              className="flex-1 py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{t.shooterRematchBtn}</span>
            </button>
            <button
              onClick={onNewMatchSpin}
              className="flex-1 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{t.shooterNewMatchBtn}</span>
            </button>
            <button
              onClick={onBackToModes}
              className="flex-1 py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold text-xs sm:text-sm cursor-pointer"
            >
              {t.shooterBackModesBtn}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
