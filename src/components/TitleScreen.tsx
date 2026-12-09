import React, { useEffect, useState } from 'react';
import { BookOpen, Download, Gamepad2, Globe, RotateCcw, Save, Users, X } from 'lucide-react';
import { Language } from '../game/types';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { getText } from '../i18n/translations';

interface TitleScreenProps {
  language: Language;
  hasSavedGame: boolean;
  savedMoney: number;
  savedMissions: number;
  totalMissions: number;
  storyCompleted: boolean;
  localPlayerNames: [string, string, string, string];
  onSetLanguage: (lang: Language) => void;
  onStart: () => void;
  onStartStory: () => void;
  onNewGame: () => void;
  onOpenMultiplayer: () => void;
  onStartLocalSplitScreen: (count: 2 | 3 | 4) => void;
  onSetLocalPlayerNames: (names: [string, string, string, string]) => void;
  onDownloadHtml: () => void;
  blockKeyboardStart?: boolean;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  language,
  hasSavedGame,
  savedMoney,
  savedMissions,
  totalMissions,
  storyCompleted,
  localPlayerNames,
  onSetLanguage,
  onStart,
  onStartStory,
  onNewGame,
  onOpenMultiplayer,
  onStartLocalSplitScreen,
  onSetLocalPlayerNames,
  onDownloadHtml,
  blockKeyboardStart = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showLocalMpPicker, setShowLocalMpPicker] = useState(false);
  const [nameDrafts, setNameDrafts] = useState<[string, string, string, string]>(localPlayerNames);
  const [confirmReset, setConfirmReset] = useState(false);
  const t = getText(language);

  useEffect(() => {
    setNameDrafts(localPlayerNames);
  }, [localPlayerNames]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (blockKeyboardStart || showLocalMpPicker || showIOSGuide) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart, blockKeyboardStart, showLocalMpPicker, showIOSGuide]);

  const launchSplit = (count: 2 | 3 | 4) => {
    onSetLocalPlayerNames(nameDrafts);
    setShowLocalMpPicker(false);
    onStartLocalSplitScreen(count);
  };

  return (
    <div
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-14 pointer-events-none bg-gradient-to-b from-slate-950/65 via-transparent to-slate-950/85"
    >
      {/* Top Row: Bespoke CityWorld SVG Lockup + Language Switcher */}
      <div className="flex items-start justify-between gap-4">
        <div className="max-w-xl pointer-events-auto">
          <svg
            viewBox="0 0 460 110"
            className="w-64 md:w-[420px] h-auto drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)]"
            aria-label="CityWorld"
          >
            <defs>
              <linearGradient id="cwTitleGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#f8fafc" />
                <stop offset="65%" stopColor="#bae6fd" />
                <stop offset="100%" stopColor="#f59e0b" />
              </linearGradient>
            </defs>
            <path
              d="M14 78 V44 H26 V26 H38 V48 H48 V18 H64 V54 H74 V34 H88 V78 Z"
              fill="#38bdf8"
              fillOpacity="0.9"
            />
            <rect x="10" y="78" width="84" height="4" rx="2" fill="#f59e0b" />
            <text
              x="108"
              y="62"
              fill="url(#cwTitleGrad)"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="900"
              fontSize="52"
              letterSpacing="-1.5"
            >
              CITYWORLD
            </text>
            <text
              x="110"
              y="84"
              fill="#cbd5e1"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="600"
              fontSize="13"
              letterSpacing="2.8"
            >
              {t.titleSubtitle}
            </text>
          </svg>
          <p className="mt-3 text-xs md:text-base text-slate-200/90 max-w-md leading-relaxed">
            {t.titleDesc}
          </p>
          <div className="mt-2 inline-flex items-center gap-2 px-2.5 py-1 rounded bg-slate-900/85 border border-cyan-400/40 text-[11px] font-bold text-cyan-300">
            <span>29v</span>
            <span className="text-slate-400">·</span>
            <span>
              {language === 'ar'
                ? 'طور شوتر جون (منظور أول) + تفادي السيارات + خارق الجودة + اللعب الجماعي (2–4)'
                : 'Shooter Gun FPS + Car Dodge + Hyper Quality + Split Screen (2–4P)'}
            </span>
          </div>
        </div>

        <button
          onClick={() => onSetLanguage(language === 'ar' ? 'en' : 'ar')}
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-600 text-slate-100 text-xs md:text-sm font-bold shadow-lg cursor-pointer shrink-0"
        >
          <Globe className="w-4 h-4 text-amber-400" />
          <span>{language === 'ar' ? 'English' : 'العربية'}</span>
        </button>
      </div>

      {/* Bottom CTA & Flat Control Hint Line */}
      <div className="flex flex-col items-start gap-3 pointer-events-auto">
        {hasSavedGame && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-slate-900/90 border border-emerald-400/50 text-xs font-bold text-emerald-300 shadow-lg">
            <Save className="w-3.5 h-3.5" />
            <span>
              {t.savedSummaryPrefix}: ${savedMoney.toLocaleString()} · {savedMissions}/{totalMissions} {t.missionsDone}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {/* Independent Single Player Entry */}
          <button
            onClick={onStart}
            className="px-7 py-3.5 md:px-8 md:py-4 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-[0.99] text-slate-950 font-extrabold text-base md:text-lg tracking-wide uppercase shadow-xl transition-transform cursor-pointer whitespace-nowrap"
          >
            {hasSavedGame ? t.continueWorld : t.enterWorld}
          </button>

          {/* Standalone Local Multiplayer Button */}
          <button
            onClick={() => setShowLocalMpPicker(true)}
            className="flex items-center gap-2 px-6 py-3.5 md:px-7 md:py-4 rounded-lg bg-sky-500 hover:bg-sky-400 active:scale-[0.99] text-slate-950 font-extrabold text-base md:text-lg tracking-wide shadow-xl border border-sky-200 transition-transform cursor-pointer whitespace-nowrap"
          >
            <Gamepad2 className="w-5 h-5" />
            <span>{t.localMpBtn}</span>
          </button>

          <button
            onClick={onStartStory}
            title={t.storyModeBtn}
            className="flex items-center gap-2 px-6 py-3.5 md:px-7 md:py-4 rounded-lg font-extrabold text-base md:text-lg tracking-wide shadow-xl border transition-transform bg-cyan-500 hover:bg-cyan-400 active:scale-[0.99] text-slate-950 border-cyan-200 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-5 h-5" />
            <span>{t.storyModeBtn}</span>
            {storyCompleted && (
              <span className="px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-black">1/2</span>
            )}
          </button>

          <button
            onClick={onOpenMultiplayer}
            className="flex items-center gap-2 px-6 py-3.5 md:px-7 md:py-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-slate-950 font-extrabold text-base md:text-lg tracking-wide shadow-xl border border-emerald-200 transition-transform cursor-pointer whitespace-nowrap"
          >
            <Users className="w-5 h-5" />
            <span>{t.multiplayerBtn}</span>
          </button>

          {hasSavedGame && !confirmReset && (
            <button
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1.5 px-4 py-3.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-600 text-slate-200 font-bold text-xs md:text-sm shadow-lg cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4 text-rose-400" />
              <span>{t.startNewGame}</span>
            </button>
          )}

          {hasSavedGame && confirmReset && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-950/90 border border-rose-500/70 shadow-lg">
              <span className="text-xs font-bold text-rose-200">{t.confirmResetLabel}</span>
              <button
                onClick={() => {
                  setConfirmReset(false);
                  onNewGame();
                }}
                className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
              >
                {t.startNewGame}
              </button>
              <button
                onClick={() => setConfirmReset(false)}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                {t.cancelLabel}
              </button>
            </div>
          )}

          <button
            onClick={onDownloadHtml}
            className="flex items-center gap-2 px-4 py-3.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-cyan-400/60 text-cyan-300 font-bold text-xs md:text-sm shadow-lg cursor-pointer whitespace-nowrap"
            title={t.downloadHtmlHint}
          >
            <Download className="w-4 h-4" />
            <span>{t.downloadHtmlBtn}</span>
          </button>

          {!isInstalled && isInstallable && (
            <button
              onClick={install}
              className="flex items-center gap-2 px-5 py-3.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-sky-400/70 text-sky-300 font-bold text-sm shadow-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{t.installApp}</span>
            </button>
          )}

          {!isInstalled && !isInstallable && isIOS && (
            <button
              onClick={() => setShowIOSGuide(true)}
              className="flex items-center gap-2 px-4 py-3.5 rounded-lg bg-slate-900/90 border border-sky-400/70 text-sky-300 font-bold text-sm shadow-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{t.addToHome}</span>
            </button>
          )}
        </div>

        <div className="text-[11px] md:text-sm font-medium text-slate-200/90 tracking-wide bg-slate-950/80 px-3.5 py-2 rounded-md border border-slate-700/70">
          {t.titleHint}
        </div>
      </div>

      {/* Local Multiplayer Split-Screen Picker Modal (Strictly separate from Single Player) */}
      {showLocalMpPicker && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4 pointer-events-auto">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base md:text-lg font-black text-white">{t.localMpTitle}</h3>
                <p className="text-xs text-slate-400 mt-0.5">{t.localMpSub}</p>
              </div>
              <button
                onClick={() => setShowLocalMpPicker(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                aria-label={t.cancelLabel}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* 3 Split Screen Player Count Options */}
              <div className="flex flex-col gap-2.5">
                <button
                  onClick={() => launchSplit(2)}
                  className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-950 hover:bg-slate-800 border border-amber-500/60 text-start cursor-pointer"
                >
                  <div>
                    <div className="text-sm md:text-base font-black text-amber-300">{t.player2Split}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{t.player2Desc}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-0.5 w-9 h-7 p-0.5 rounded border border-amber-400/60 bg-slate-900 shrink-0">
                    <div className="bg-amber-400/80 rounded-[2px]" />
                    <div className="bg-emerald-400/80 rounded-[2px]" />
                  </div>
                </button>

                <button
                  onClick={() => launchSplit(3)}
                  className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-950 hover:bg-slate-800 border border-sky-500/60 text-start cursor-pointer"
                >
                  <div>
                    <div className="text-sm md:text-base font-black text-sky-300">{t.player3Split}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{t.player3Desc}</div>
                  </div>
                  <div className="grid grid-cols-2 grid-rows-2 gap-0.5 w-9 h-7 p-0.5 rounded border border-sky-400/60 bg-slate-900 shrink-0">
                    <div className="bg-amber-400/80 rounded-[2px]" />
                    <div className="bg-emerald-400/80 rounded-[2px]" />
                    <div className="col-span-2 bg-sky-400/80 rounded-[2px]" />
                  </div>
                </button>

                <button
                  onClick={() => launchSplit(4)}
                  className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-950 hover:bg-slate-800 border border-emerald-500/60 text-start cursor-pointer"
                >
                  <div>
                    <div className="text-sm md:text-base font-black text-emerald-300">{t.player4Split}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{t.player4Desc}</div>
                  </div>
                  <div className="grid grid-cols-2 grid-rows-2 gap-0.5 w-9 h-7 p-0.5 rounded border border-emerald-400/60 bg-slate-900 shrink-0">
                    <div className="bg-amber-400/80 rounded-[2px]" />
                    <div className="bg-emerald-400/80 rounded-[2px]" />
                    <div className="bg-sky-400/80 rounded-[2px]" />
                    <div className="bg-rose-400/80 rounded-[2px]" />
                  </div>
                </button>
              </div>

              {/* Player Names Editor */}
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="text-xs font-bold text-slate-200">{t.localMpNamesTitle}</div>
                <div className="grid grid-cols-2 gap-2">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] font-black text-amber-400 shrink-0">P{idx + 1}</span>
                      <input
                        type="text"
                        maxLength={14}
                        value={nameDrafts[idx]}
                        onChange={(e) => {
                          const next = [...nameDrafts] as [string, string, string, string];
                          next[idx] = e.target.value;
                          setNameDrafts(next);
                        }}
                        className="w-full bg-transparent text-xs font-bold text-white focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-5 pointer-events-auto">
          <div className="max-w-sm w-full bg-slate-900 border border-slate-700 rounded-xl p-6 text-slate-100 shadow-2xl">
            <h3 className="text-base font-extrabold text-white">{t.iosTitle}</h3>
            <p className="mt-2 text-xs text-slate-300 leading-relaxed">
              {t.iosStep1}
              <br />
              {t.iosStep2}
              <br />
              {t.iosStep3}
            </p>
            <button
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full py-2.5 rounded-lg bg-amber-500 text-slate-950 font-extrabold text-xs uppercase cursor-pointer"
            >
              {t.gotIt}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

