import React, { useState } from 'react';
import { X, ZoomIn, ZoomOut, Navigation, Car, Crosshair, Sparkles, ShoppingBag, Home, Plane, Crown, Gamepad2 } from 'lucide-react';
import { HudSnapshot } from '../game/types';
import { DISTRICTS, INTERIOR_PORTALS, ROAD_SEGMENTS } from '../game/world/worldLayout';
import { getText } from '../i18n/translations';

interface WorldMapModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onSetWaypoint: (pt: { x: number; z: number } | null) => void;
  onSelectSplitPlayer?: (slotIdx: number) => void;
}

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  hud,
  onClose,
  onSetWaypoint,
  onSelectSplitPlayer,
}) => {
  const [zoom, setZoom] = useState(1);
  const t = getText(hud.language);
  const isRtl = hud.language === 'ar';
  const splitActive = hud.localSplit.active && hud.localSplit.players.length > 0;
  const activeSplitPlayer = splitActive
    ? hud.localSplit.players[hud.localSplit.activeSlotIndex] ?? hud.localSplit.players[0]
    : null;
  const activeWaypoint = activeSplitPlayer ? activeSplitPlayer.customWaypoint : hud.customWaypoint;

  // World coordinate space covering Mainland + southern Palm Cove Island + eastern Auroria Rich Country:
  // x: [-680..1300] (span 1980), z: [-640..1340] (span 1980) -> SVG [0..800]
  const toSvg = (wx: number, wz: number) => ({
    x: ((wx + 680) / 1980) * 800,
    y: ((wz + 640) / 1980) * 800,
  });

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const wx = Math.round(nx * 1980 - 680);
    const wz = Math.round(ny * 1980 - 640);
    onSetWaypoint({ x: wx, z: wz });
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 z-30 bg-slate-950/92 flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 bg-slate-950">
          <div>
            <h2 className="text-lg font-extrabold tracking-wide text-white">{t.atlasTitle}</h2>
            <p className="text-xs text-slate-400">
              {t.atlasSub} ·{' '}
              {activeSplitPlayer
                ? `${activeSplitPlayer.tag} (${activeSplitPlayer.name}) · ${activeSplitPlayer.districtName}`
                : isRtl
                  ? hud.district.nameAr
                  : hud.district.name}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setZoom((z) => Math.max(0.8, +(z - 0.25).toFixed(2)))}
              className="p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold tabular-nums text-slate-300 w-12 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.25).toFixed(2)))}
              className="p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {activeWaypoint && (
              <button
                onClick={() => onSetWaypoint(null)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-xs font-bold text-white cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5" /> {t.clearWaypoint}
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded bg-slate-800 hover:bg-rose-600 text-slate-200 cursor-pointer"
              title="Close Map (M)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Split-Screen Player GPS Selector Strip */}
        {splitActive && (
          <div className="px-4 py-2 bg-slate-950 border-b border-slate-800 flex items-center gap-2 overflow-x-auto">
            <span className="text-[11px] font-bold text-slate-400 shrink-0">
              {isRtl ? 'وجهة اللاعب:' : 'Player GPS:'}
            </span>
            {hud.localSplit.players.map((sp) => {
              const selected = sp.index === hud.localSplit.activeSlotIndex;
              return (
                <button
                  key={sp.tag}
                  onClick={() => onSelectSplitPlayer?.(sp.index)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold border shrink-0 cursor-pointer transition ${
                    selected
                      ? 'bg-slate-800 border-white text-white shadow'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span
                    className="px-1.5 py-0.2 rounded text-[10px] font-black text-slate-950"
                    style={{ backgroundColor: sp.accentColor }}
                  >
                    {sp.tag}
                  </span>
                  <span>{sp.name}</span>
                  {sp.inInterior && (
                    <span className="text-[10px] text-emerald-300">
                      ({isRtl ? 'بالداخل' : 'Inside'})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Quick GPS Destinations Strip */}
        <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center gap-2 overflow-x-auto">
          <span className="text-[11px] font-bold text-slate-400 shrink-0">{t.quickGps}</span>
          <button
            onClick={() => onSetWaypoint({ x: 805, z: -120 })}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-black shrink-0 cursor-pointer border bg-yellow-500/25 border-yellow-400 text-yellow-200 hover:bg-yellow-500/40"
          >
            <Crown className="w-3.5 h-3.5" />
            <span>{isRtl ? 'بلد الأثرياء (أوروريا)' : 'Auroria Rich Country'}</span>
          </button>
          <button
            onClick={() => onSetWaypoint({ x: 355, z: -310 })}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-extrabold shrink-0 cursor-pointer border bg-cyan-500/20 border-cyan-400/70 text-cyan-200 hover:bg-cyan-500/35"
          >
            <Plane className="w-3.5 h-3.5" />
            <span>{isRtl ? 'المطار الدولي' : 'Skyline Airport'}</span>
          </button>
          {INTERIOR_PORTALS.filter(
            (p) =>
              p.kind === 'ps5_lounge' ||
              p.kind === 'dealership' ||
              p.kind === 'garage' ||
              p.kind === 'house' ||
              p.kind === 'gunshop' ||
              p.kind === 'skins' ||
              p.id === 'market_downtown'
          ).map((p) => {
            const isDealer = p.kind === 'dealership' || p.kind === 'garage';
            const isHouse = p.kind === 'house';
            return (
              <button
                key={p.id}
                onClick={() => onSetWaypoint({ x: p.exteriorPos.x, z: p.exteriorPos.z })}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-extrabold shrink-0 cursor-pointer border ${
                  p.kind === 'ps5_lounge'
                    ? 'bg-blue-500/25 border-blue-400 text-blue-200 hover:bg-blue-500/40'
                    : p.kind === 'dealership'
                      ? 'bg-sky-500/20 border-sky-400/70 text-sky-200 hover:bg-sky-500/35'
                      : p.kind === 'garage'
                        ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 hover:bg-amber-500/35'
                        : isHouse
                          ? 'bg-orange-500/20 border-orange-400/70 text-orange-200 hover:bg-orange-500/35'
                          : p.kind === 'gunshop'
                            ? 'bg-rose-500/20 border-rose-400/70 text-rose-200 hover:bg-rose-500/35'
                            : p.kind === 'skins'
                              ? 'bg-yellow-500/20 border-yellow-400/70 text-yellow-200 hover:bg-yellow-500/35'
                              : 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200 hover:bg-emerald-500/35'
                }`}
              >
                {p.kind === 'ps5_lounge' ? (
                  <Gamepad2 className="w-3.5 h-3.5" />
                ) : isDealer ? (
                  <Car className="w-3.5 h-3.5" />
                ) : isHouse ? (
                  <Home className="w-3.5 h-3.5" />
                ) : p.kind === 'gunshop' ? (
                  <Crosshair className="w-3.5 h-3.5" />
                ) : p.kind === 'skins' ? (
                  <Sparkles className="w-3.5 h-3.5" />
                ) : (
                  <ShoppingBag className="w-3.5 h-3.5" />
                )}
                <span>{isRtl ? p.nameAr : p.name}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Map Canvas */}
        <div className="flex-1 overflow-auto bg-[#1b2b1e] flex items-center justify-center p-4">
          <div
            style={{ width: `${zoom * 640}px`, height: `${zoom * 640}px` }}
            className="relative shrink-0 transition-[width,height] duration-150 border border-slate-700 rounded-lg overflow-hidden shadow-inner"
          >
            <svg
              viewBox="0 0 800 800"
              onClick={handleSvgClick}
              className="w-full h-full cursor-crosshair bg-[#29432d]"
            >
              {/* Ocean South + Eastern Strait Ocean */}
              <rect x={0} y={toSvg(0, 345).y} width={800} height={800} fill="#0c4a6e" opacity={0.94} />
              <rect x={toSvg(536, 0).x} y={0} width={800} height={800} fill="#0c4a6e" opacity={0.94} />

              {/* Districts (Mainland) */}
              {DISTRICTS.filter((d) => d.id !== 'highway' && d.id !== 'island' && d.id !== 'rich_country').map((d) => {
                const tl = toSvg(d.bounds.minX, d.bounds.minZ);
                const br = toSvg(d.bounds.maxX, d.bounds.maxZ);
                return (
                  <g key={d.id}>
                    <rect
                      x={tl.x}
                      y={tl.y}
                      width={br.x - tl.x}
                      height={br.y - tl.y}
                      fill={d.mapColor}
                      opacity={0.78}
                      stroke="#1e293b"
                      strokeWidth={1}
                    />
                  </g>
                );
              })}

              {/* Auroria Royal Country (24K Gold Wealthy Country across the Eastern Sea) */}
              {(() => {
                const atl = toSvg(730, -350);
                const abr = toSvg(1190, 110);
                const arw1 = toSvg(782, -225);
                const arw2 = toSvg(808, -15);
                const flightHighlighted = hud.isAirplane || hud.canDeployWings;
                return (
                  <g>
                    <rect
                      x={atl.x}
                      y={atl.y}
                      width={abr.x - atl.x}
                      height={abr.y - atl.y}
                      rx={14}
                      fill="#15803d"
                      opacity={0.9}
                      stroke="#facc15"
                      strokeWidth={flightHighlighted ? 4 : 2.5}
                    />
                    <rect
                      x={atl.x + 6}
                      y={atl.y + 6}
                      width={abr.x - atl.x - 12}
                      height={abr.y - atl.y - 12}
                      rx={10}
                      fill="none"
                      stroke="#fde047"
                      strokeWidth={1.2}
                      strokeDasharray={flightHighlighted ? '6 3' : undefined}
                      opacity={0.85}
                    />
                    <rect
                      x={arw1.x}
                      y={arw1.y}
                      width={Math.max(8, arw2.x - arw1.x)}
                      height={arw2.y - arw1.y}
                      fill="#1e293b"
                      stroke="#facc15"
                      strokeWidth={1.6}
                    />
                  </g>
                );
              })()}

              {/* Palm Cove Island sandy landmass & Airstrip */}
              <ellipse
                cx={toSvg(-180, 760).x}
                cy={toSvg(-180, 760).y}
                rx={48}
                ry={39}
                fill="#eab308"
                opacity={0.85}
                stroke="#fde047"
                strokeWidth={2}
              />
              <ellipse
                cx={toSvg(-180, 760).x}
                cy={toSvg(-180, 760).y}
                rx={34}
                ry={27}
                fill="#22c55e"
                opacity={0.45}
              />
              <rect
                x={toSvg(-180, 686).x - 6}
                y={toSvg(-180, 686).y}
                width={12}
                height={toSvg(-180, 822).y - toSvg(-180, 686).y}
                fill="#1e293b"
                stroke="#38bdf8"
                strokeWidth={1.5}
              />

              {/* Mainland World Border Perimeter */}
              <rect
                x={toSvg(-532, -532).x}
                y={toSvg(-532, -532).y}
                width={toSvg(532, 532).x - toSvg(-532, -532).x}
                height={toSvg(532, 532).y - toSvg(-532, -532).y}
                fill="none"
                stroke="#f87171"
                strokeWidth={2}
                strokeDasharray="8 6"
                opacity={0.85}
              />

              {/* Airport Runway */}
              <rect
                x={toSvg(235, -330).x}
                y={toSvg(235, -330).y}
                width={toSvg(475, -330).x - toSvg(235, -330).x}
                height={16}
                fill="#1e293b"
                stroke="#e2e8f0"
                strokeDasharray="6 4"
              />

              {/* Roads & Highways */}
              {ROAD_SEGMENTS.map((seg) => {
                const p1 = toSvg(seg.x1, seg.z1);
                const p2 = toSvg(seg.x2, seg.z2);
                const isAur = seg.id.startsWith('aur_');
                return (
                  <line
                    key={seg.id}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={isAur ? '#fde047' : seg.isHighway ? '#f59e0b' : '#64748b'}
                    strokeWidth={seg.isHighway ? 5 : 3.4}
                    strokeLinecap="round"
                  />
                );
              })}

              {/* Road-Only GPS Navigation Route */}
              {hud.gpsPath.length >= 2 && (
                <polyline
                  points={hud.gpsPath
                    .map((pt) => {
                      const p = toSvg(pt.x, pt.z);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="10 6"
                />
              )}

              {/* District Labels */}
              {DISTRICTS.filter((d) => d.id !== 'highway').map((d) => {
                const c = toSvg(d.center.x, d.center.z);
                return (
                  <text
                    key={`lbl_${d.id}`}
                    x={c.x}
                    y={c.y}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fillOpacity={0.75}
                    fontSize="13"
                    fontWeight="800"
                    letterSpacing="0.8"
                  >
                    {isRtl ? d.nameAr : d.name.toUpperCase()}
                  </text>
                );
              })}

              {/* World Markers */}
              {hud.markers.map((m) => {
                const pt = toSvg(m.x, m.z);
                if (m.type === 'player') {
                  return (
                    <g
                      key="player"
                      transform={`translate(${pt.x}, ${pt.y}) rotate(${(-hud.playerPos.heading * 180) / Math.PI + 180})`}
                    >
                      <polygon points="0,-10 7,8 0,4 -7,8" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
                    </g>
                  );
                }
                const isDealer =
                  m.type === 'interior' &&
                  (m.interiorKind === 'dealership' ||
                    m.interiorKind === 'garage' ||
                    m.interiorKind === 'ps5_lounge');
                const isRemotePlayer = m.type === 'remote_player';
                const color = isRemotePlayer
                  ? '#34d399'
                  : m.type === 'police'
                    ? '#ef4444'
                    : m.type === 'objective'
                      ? '#38bdf8'
                      : m.type === 'mission'
                        ? '#facc15'
                        : m.type === 'interior'
                          ? m.interiorKind === 'ps5_lounge'
                            ? '#3b82f6'
                            : m.interiorKind === 'dealership'
                              ? '#38bdf8'
                              : m.interiorKind === 'garage'
                                ? '#f59e0b'
                                : m.interiorKind === 'house'
                                  ? '#fb923c'
                                  : m.interiorKind === 'gunshop'
                                    ? '#ef4444'
                                    : m.interiorKind === 'skins'
                                      ? '#facc15'
                                      : '#34d399'
                          : m.type === 'waypoint'
                            ? '#c084fc'
                            : '#94a3b8';
                return (
                  <g key={m.id}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isRemotePlayer ? 8 : m.type === 'vehicle' ? 4 : isDealer ? 9 : 6}
                      fill={color}
                      stroke={isDealer || isRemotePlayer ? '#ffffff' : '#0f172a'}
                      strokeWidth={isDealer || isRemotePlayer ? 2.2 : 1.2}
                    />
                    {m.label && m.type !== 'vehicle' && (
                      <text
                        x={pt.x}
                        y={pt.y - (isDealer || isRemotePlayer ? 12 : 9)}
                        textAnchor="middle"
                        fill={isRemotePlayer ? '#6ee7b7' : isDealer ? '#7dd3fc' : '#f8fafc'}
                        fontSize={isDealer || isRemotePlayer ? '11' : '10'}
                        fontWeight={isDealer || isRemotePlayer ? '900' : '700'}
                      >
                        {m.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Local Split-Screen Players (P1..P4) */}
              {splitActive &&
                hud.localSplit.players.map((sp) => {
                  const pt = toSvg(sp.playerPos.x, sp.playerPos.z);
                  const isActive = sp.index === hud.localSplit.activeSlotIndex;
                  return (
                    <g key={`split_map_${sp.tag}`}>
                      {isActive && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={14}
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth={2}
                          strokeDasharray="4 2"
                        />
                      )}
                      <g
                        transform={`translate(${pt.x}, ${pt.y}) rotate(${(-sp.playerPos.heading * 180) / Math.PI + 180})`}
                      >
                        <polygon
                          points="0,-11 7.5,8 0,4 -7.5,8"
                          fill={sp.accentColor}
                          stroke="#0f172a"
                          strokeWidth="1.6"
                        />
                      </g>
                      <text
                        x={pt.x}
                        y={pt.y - 14}
                        textAnchor="middle"
                        fill={sp.accentColor}
                        stroke="#0f172a"
                        strokeWidth={2.4}
                        paintOrder="stroke"
                        fontSize="11"
                        fontWeight="900"
                      >
                        {sp.tag}
                      </text>
                    </g>
                  );
                })}
            </svg>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center justify-center gap-4 px-4 py-2.5 bg-slate-950 border-t border-slate-800 text-xs text-slate-300">
          {splitActive ? (
            hud.localSplit.players.map((sp) => (
              <span key={`leg_${sp.tag}`} className="flex items-center gap-1.5 font-bold">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block border border-white"
                  style={{ backgroundColor: sp.accentColor }}
                />
                {sp.tag} ({sp.name})
              </span>
            ))
          ) : (
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-white inline-block" /> {t.legend.player}</span>
          )}
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-sky-400 border border-white inline-block" /> {t.legend.dealer}</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-orange-400 inline-block" /> {t.legend.house}</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" /> {t.legend.interior}</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-yellow-400 inline-block" /> {t.legend.mission}</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" /> {t.legend.objective}</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> {t.legend.police}</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-purple-400 inline-block" /> {t.legend.waypoint}</span>
          <span className="flex items-center gap-1.5"><span className="w-4 h-1 rounded bg-cyan-400 inline-block" /> {t.legend.gpsRoute}</span>
        </div>
      </div>
    </div>
  );
};
