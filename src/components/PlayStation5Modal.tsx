import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Crosshair,
  Flag,
  Gamepad2,
  Grid3X3,
  Layers,
  LogOut,
  Rocket,
  RotateCcw,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import { Language } from '../game/types';

interface PlayStation5ModalProps {
  language: Language;
  money: number;
  onAwardMoney: (amount: number) => void;
  onExit: () => void;
}

type Ps5ScreenMode = 'hub' | 'xo' | 'alien' | 'race' | 'snake' | 'pong' | 'bricks' | 'jet' | 'memory';
type Ps4ButtonId =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'triangle'
  | 'circle'
  | 'cross'
  | 'square'
  | 'l1'
  | 'l2'
  | 'r1'
  | 'r2'
  | 'share'
  | 'options'
  | 'touchpad'
  | 'ps';

// ==================== XO Helpers ====================
const XO_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkXoWinner(board: Array<'X' | 'O' | null>): { winner: 'X' | 'O' | 'draw' | null; line: number[] | null } {
  for (const line of XO_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line };
    }
  }
  if (board.every((cell) => cell !== null)) {
    return { winner: 'draw', line: null };
  }
  return { winner: null, line: null };
}

function pickXoAiMove(board: Array<'X' | 'O' | null>): number {
  const empty = board.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  if (empty.length === 0) return -1;

  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'O';
    if (checkXoWinner(copy).winner === 'O') return idx;
  }
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'X';
    if (checkXoWinner(copy).winner === 'X') return idx;
  }
  if (Math.random() < 0.22) {
    return empty[Math.floor(Math.random() * empty.length)];
  }
  if (board[4] === null) return 4;
  const corners = [0, 2, 6, 8].filter((c) => board[c] === null);
  if (corners.length > 0) return corners[Math.floor(Math.random() * corners.length)];
  return empty[Math.floor(Math.random() * empty.length)];
}

// ==================== 3D Alien War Types ====================
interface AlienEntity {
  id: number;
  x: number;
  y: number; // height above ground (0 for ground stalkers, >1.4 for flying drones)
  z: number;
  isFlyer: boolean;
  hp: number;
  maxHp: number;
  speed: number;
  hitFlash: number;
  hue: number;
  wobble: number;
}

interface TracerBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
}

// ==================== 6-Car Racing Types ====================
interface RivalCar {
  id: number;
  name: string;
  z: number;
  laneOffset: number;
  targetLane: number;
  speed: number;
  maxSpeed: number;
  color: string;
  accent: string;
}

const RIVAL_COLORS = [
  { color: '#ef4444', accent: '#fca5a5', name: 'Viper Red' },
  { color: '#f59e0b', accent: '#fde68a', name: 'Solar GT' },
  { color: '#10b981', accent: '#6ee7b7', name: 'Emerald R' },
  { color: '#a855f7', accent: '#d8b4fe', name: 'Phantom V' },
  { color: '#ec4899', accent: '#f9a8d4', name: 'Neon RS' },
  { color: '#06b6d4', accent: '#a5f3fc', name: 'Cyber X' },
];

const RACE_TRACK_LENGTH = 2600;

export const PlayStation5Modal: React.FC<PlayStation5ModalProps> = ({
  language,
  money,
  onAwardMoney,
  onExit,
}) => {
  const isRtl = language === 'ar';
  const [screen, setScreen] = useState<Ps5ScreenMode>('hub');
  const [hubIdx, setHubIdx] = useState<number>(0);
  const [activeButtons, setActiveButtons] = useState<Record<string, boolean>>({});
  const heldButtonsRef = useRef<Set<Ps4ButtonId>>(new Set());
  const leftStickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const rightStickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [leftStickUi, setLeftStickUi] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [rightStickUi, setRightStickUi] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastStickNavRef = useRef<number>(0);

  // ==================== XO Game State ====================
  const [xoBoard, setXoBoard] = useState<Array<'X' | 'O' | null>>(Array(9).fill(null));
  const [xoCursor, setXoCursor] = useState<number>(4);
  const [xoAiThinking, setXoAiThinking] = useState<boolean>(false);
  const [xoResult, setXoResult] = useState<{ winner: 'X' | 'O' | 'draw' | null; line: number[] | null }>({
    winner: null,
    line: null,
  });
  const [xoStats, setXoStats] = useState({ wins: 0, losses: 0, draws: 0 });
  const xoAwardedRoundRef = useRef<boolean>(false);

  // ==================== 3D Alien War Refs & HUD ====================
  const alienCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const alienLookDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const alienStateRef = useRef({
    px: 0,
    pz: 4,
    yaw: 0,
    pitch: 0, // vertical camera angle (-0.65..+0.65 rad)
    hp: 100,
    ammo: 12,
    reloadTimer: 0,
    fireCooldown: 0,
    recoil: 0,
    muzzleFlash: 0,
    damageFlash: 0,
    hitMarker: 0,
    kills: 0,
    nextSpawnTimer: 0.7,
    nextId: 1,
    aliens: [] as AlienEntity[],
    tracers: [] as TracerBeam[],
    status: 'playing' as 'playing' | 'extracted' | 'dead',
    rewardedCash: 0,
  });
  const [alienHud, setAlienHud] = useState({
    hp: 100,
    ammo: 12,
    reloading: false,
    kills: 0,
    lootCash: 0,
    behindDanger: false,
    status: 'playing' as 'playing' | 'extracted' | 'dead',
    rewardedCash: 0,
  });

  // ==================== 6-Car Racing Refs & HUD ====================
  const raceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const raceStateRef = useRef({
    pz: 0,
    px: 0,
    speed: 0,
    nitro: 100,
    nitroActive: false,
    countdown: 2.2,
    rivals: [] as RivalCar[],
    status: 'playing' as 'playing' | 'finished',
    finalRank: 7,
    rewarded: false,
  });
  const [raceHud, setRaceHud] = useState({
    speedKmh: 0,
    rank: 7,
    progress: 0,
    nitro: 100,
    countdown: 2.2,
    status: 'playing' as 'playing' | 'finished',
    finalRank: 7,
  });

  // ==================== Game 4: Neon Snake Refs & HUD ====================
  const snakeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const snakeStateRef = useRef({
    segments: [
      { x: 10, y: 7 },
      { x: 9, y: 7 },
      { x: 8, y: 7 },
      { x: 7, y: 7 },
    ],
    dir: { x: 1, y: 0 },
    nextDir: { x: 1, y: 0 },
    food: { x: 20, y: 7 },
    eaten: 0,
    cashEarned: 0,
    stepAcc: 0,
    status: 'playing' as 'playing' | 'over',
  });
  const [snakeHud, setSnakeHud] = useState({
    eaten: 0,
    cashEarned: 0,
    status: 'playing' as 'playing' | 'over',
  });

  // ==================== Game 5: Cyber Pong 1v1 Refs & HUD ====================
  const pongCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pongStateRef = useRef({
    pY: 140,
    aiY: 140,
    bx: 280,
    by: 140,
    vx: 220,
    vy: 120,
    serveWait: 0.6,
    pScore: 0,
    aiScore: 0,
    status: 'playing' as 'playing' | 'win' | 'lose',
    rewarded: false,
  });
  const [pongHud, setPongHud] = useState({
    pScore: 0,
    aiScore: 0,
    status: 'playing' as 'playing' | 'win' | 'lose',
  });

  // ==================== Game 6: Brick Breaker Refs & HUD ====================
  const bricksCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bricksStateRef = useRef({
    paddleX: 280,
    bx: 280,
    by: 244,
    vx: 195,
    vy: -225,
    launched: false,
    lives: 3,
    destroyed: 0,
    bricks: [] as Array<{ x: number; y: number; w: number; h: number; color: string; alive: boolean }>,
    status: 'playing' as 'playing' | 'win' | 'lose',
    rewarded: false,
  });
  const [bricksHud, setBricksHud] = useState({
    lives: 3,
    destroyed: 0,
    total: 32,
    launched: false,
    status: 'playing' as 'playing' | 'win' | 'lose',
  });

  // ==================== Game 7: Space Jet Shooter Refs & HUD ====================
  const jetCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const jetStateRef = useRef({
    px: 64,
    py: 140,
    hp: 3,
    invuln: 0,
    fireCd: 0,
    spawnCd: 0.5,
    kills: 0,
    cashEarned: 0,
    nextId: 1,
    bullets: [] as Array<{ x: number; y: number; vx: number }>,
    enemies: [] as Array<{
      id: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
      hp: number;
      kind: 'ufo' | 'meteor';
      phase: number;
      shootCd: number;
    }>,
    enemyShots: [] as Array<{ x: number; y: number; vx: number; vy: number }>,
    stars: Array.from({ length: 36 }, (_, i) => ({ x: (i * 53) % 560, y: (i * 37) % 280, s: 40 + (i % 3) * 35 })),
    status: 'playing' as 'playing' | 'over',
  });
  const [jetHud, setJetHud] = useState({
    hp: 3,
    kills: 0,
    cashEarned: 0,
    status: 'playing' as 'playing' | 'over',
  });

  // ==================== Game 8: PS4 Simon Memory State ====================
  type SimonBtn = 'triangle' | 'circle' | 'cross' | 'square';
  const [memoryState, setMemoryState] = useState<{
    sequence: SimonBtn[];
    stepIdx: number;
    phase: 'showing' | 'input' | 'over';
    litPad: SimonBtn | null;
    round: number;
    cashEarned: number;
  }>({
    sequence: [],
    stepIdx: 0,
    phase: 'showing',
    litPad: null,
    round: 1,
    cashEarned: 0,
  });
  const memoryTimersRef = useRef<number[]>([]);
  const memoryStateRef = useRef(memoryState);
  const xoRoundIdRef = useRef<number>(0);

  // ==================== Init / Reset Helpers ====================
  const resetXo = useCallback(() => {
    xoRoundIdRef.current += 1;
    xoAwardedRoundRef.current = false;
    setXoBoard(Array(9).fill(null));
    setXoCursor(4);
    setXoAiThinking(false);
    setXoResult({ winner: null, line: null });
  }, []);

  const resetAlienGame = useCallback(() => {
    const initialAliens: AlienEntity[] = [];
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + 0.35;
      const dist = 15 + (i % 2) * 4;
      const isFlyer = i % 2 === 1;
      initialAliens.push({
        id: i + 1,
        x: Math.sin(angle) * dist,
        y: isFlyer ? 2.4 : 0,
        z: -Math.cos(angle) * dist,
        isFlyer,
        hp: 30,
        maxHp: 30,
        speed: 2.1 + i * 0.2,
        hitFlash: 0,
        hue: (i * 65 + 110) % 360,
        wobble: i * 1.4,
      });
    }
    alienStateRef.current = {
      px: 0,
      pz: 4,
      yaw: 0,
      pitch: 0,
      hp: 100,
      ammo: 12,
      reloadTimer: 0,
      fireCooldown: 0,
      recoil: 0,
      muzzleFlash: 0,
      damageFlash: 0,
      hitMarker: 0,
      kills: 0,
      nextSpawnTimer: 1.1,
      nextId: 10,
      aliens: initialAliens,
      tracers: [],
      status: 'playing',
      rewardedCash: 0,
    };
    setAlienHud({
      hp: 100,
      ammo: 12,
      reloading: false,
      kills: 0,
      lootCash: 0,
      behindDanger: false,
      status: 'playing',
      rewardedCash: 0,
    });
  }, []);

  const extractAlienRun = useCallback(() => {
    const st = alienStateRef.current;
    if (st.status !== 'playing') return;
    const earned = Math.floor(st.kills / 3);
    st.status = 'extracted';
    st.rewardedCash = earned;
    if (earned > 0) {
      onAwardMoney(earned);
    }
    setAlienHud((prev) => ({
      ...prev,
      hp: Math.ceil(st.hp),
      ammo: st.ammo,
      reloading: st.reloadTimer > 0,
      kills: st.kills,
      lootCash: earned,
      status: 'extracted',
      rewardedCash: earned,
    }));
  }, [onAwardMoney]);

  const resetRaceGame = useCallback(() => {
    const rivals: RivalCar[] = RIVAL_COLORS.map((rc, i) => ({
      id: i + 1,
      name: rc.name,
      z: 18 + i * 14,
      laneOffset: i % 2 === 0 ? -0.45 + i * 0.08 : 0.45 - i * 0.07,
      targetLane: i % 2 === 0 ? -0.35 : 0.35,
      speed: 0,
      maxSpeed: 104 + i * 3.4,
      color: rc.color,
      accent: rc.accent,
    }));
    raceStateRef.current = {
      pz: 0,
      px: 0,
      speed: 0,
      nitro: 100,
      nitroActive: false,
      countdown: 2.0,
      rivals,
      status: 'playing',
      finalRank: 7,
      rewarded: false,
    };
    setRaceHud({
      speedKmh: 0,
      rank: 7,
      progress: 0,
      nitro: 100,
      countdown: 2.0,
      status: 'playing',
      finalRank: 7,
    });
  }, []);

  const resetSnakeGame = useCallback(() => {
    const startSegs = [
      { x: 10, y: 7 },
      { x: 9, y: 7 },
      { x: 8, y: 7 },
      { x: 7, y: 7 },
    ];
    snakeStateRef.current = {
      segments: startSegs,
      dir: { x: 1, y: 0 },
      nextDir: { x: 1, y: 0 },
      food: { x: 20, y: 7 },
      eaten: 0,
      cashEarned: 0,
      stepAcc: 0,
      status: 'playing',
    };
    setSnakeHud({ eaten: 0, cashEarned: 0, status: 'playing' });
  }, []);

  const resetPongGame = useCallback(() => {
    pongStateRef.current = {
      pY: 140,
      aiY: 140,
      bx: 280,
      by: 140,
      vx: Math.random() < 0.5 ? 235 : -235,
      vy: (Math.random() - 0.5) * 200,
      serveWait: 0.65,
      pScore: 0,
      aiScore: 0,
      status: 'playing',
      rewarded: false,
    };
    setPongHud({ pScore: 0, aiScore: 0, status: 'playing' });
  }, []);

  const resetBricksGame = useCallback(() => {
    const rowColors = ['#f43f5e', '#f59e0b', '#10b981', '#38bdf8'];
    const bricks: Array<{ x: number; y: number; w: number; h: number; color: string; alive: boolean }> = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 8; c++) {
        bricks.push({
          x: 20 + c * 66,
          y: 38 + r * 24,
          w: 60,
          h: 16,
          color: rowColors[r],
          alive: true,
        });
      }
    }
    bricksStateRef.current = {
      paddleX: 280,
      bx: 280,
      by: 244,
      vx: 195,
      vy: -235,
      launched: false,
      lives: 3,
      destroyed: 0,
      bricks,
      status: 'playing',
      rewarded: false,
    };
    setBricksHud({ lives: 3, destroyed: 0, total: bricks.length, launched: false, status: 'playing' });
  }, []);

  const resetJetGame = useCallback(() => {
    jetStateRef.current = {
      px: 64,
      py: 140,
      hp: 3,
      invuln: 0,
      fireCd: 0,
      spawnCd: 0.45,
      kills: 0,
      cashEarned: 0,
      nextId: 1,
      bullets: [],
      enemies: [],
      enemyShots: [],
      stars: Array.from({ length: 36 }, (_, i) => ({ x: (i * 53) % 560, y: (i * 37) % 280, s: 40 + (i % 3) * 35 })),
      status: 'playing',
    };
    setJetHud({ hp: 3, kills: 0, cashEarned: 0, status: 'playing' });
  }, []);

  const clearMemoryTimers = useCallback(() => {
    memoryTimersRef.current.forEach((id) => window.clearTimeout(id));
    memoryTimersRef.current = [];
  }, []);

  const playMemorySequence = useCallback(
    (seq: SimonBtn[], roundNum: number, earned: number) => {
      clearMemoryTimers();
      const initial: typeof memoryStateRef.current = {
        sequence: seq,
        stepIdx: 0,
        phase: 'showing',
        litPad: null,
        round: roundNum,
        cashEarned: earned,
      };
      memoryStateRef.current = initial;
      setMemoryState(initial);
      seq.forEach((pad, idx) => {
        const onT = window.setTimeout(() => {
          const next = { ...memoryStateRef.current, litPad: pad };
          memoryStateRef.current = next;
          setMemoryState(next);
        }, 380 + idx * 540);
        const offT = window.setTimeout(() => {
          const next = { ...memoryStateRef.current, litPad: null };
          memoryStateRef.current = next;
          setMemoryState(next);
        }, 720 + idx * 540);
        memoryTimersRef.current.push(onT, offT);
      });
      const readyT = window.setTimeout(() => {
        const next = { ...memoryStateRef.current, phase: 'input' as const, litPad: null };
        memoryStateRef.current = next;
        setMemoryState(next);
      }, 420 + seq.length * 540);
      memoryTimersRef.current.push(readyT);
    },
    [clearMemoryTimers]
  );

  const resetMemoryGame = useCallback(() => {
    const pads: SimonBtn[] = ['triangle', 'circle', 'cross', 'square'];
    const first = pads[Math.floor(Math.random() * pads.length)];
    playMemorySequence([first], 1, 0);
  }, [playMemorySequence]);

  const handleMemoryPress = useCallback(
    (pad: SimonBtn) => {
      const prev = memoryStateRef.current;
      if (prev.phase !== 'input') return;
      const expected = prev.sequence[prev.stepIdx];
      if (pad !== expected) {
        const overState = { ...prev, phase: 'over' as const, litPad: pad };
        memoryStateRef.current = overState;
        setMemoryState(overState);
        return;
      }

      const nextStep = prev.stepIdx + 1;
      if (nextStep < prev.sequence.length) {
        const stepState = { ...prev, stepIdx: nextStep, litPad: pad };
        memoryStateRef.current = stepState;
        setMemoryState(stepState);
        const dimT = window.setTimeout(() => {
          const curr = memoryStateRef.current;
          if (curr.phase === 'input') {
            const dimmed = { ...curr, litPad: null };
            memoryStateRef.current = dimmed;
            setMemoryState(dimmed);
          }
        }, 170);
        memoryTimersRef.current.push(dimT);
        return;
      }

      // Completed full round cleanly outside state updater!
      const clearedRound = prev.round;
      const bonus = clearedRound % 5 === 0 ? 1 : 0;
      const nextEarned = prev.cashEarned + bonus;
      const showingState = {
        ...prev,
        stepIdx: nextStep,
        phase: 'showing' as const,
        litPad: pad,
        round: clearedRound + 1,
        cashEarned: nextEarned,
      };
      memoryStateRef.current = showingState;
      setMemoryState(showingState);

      if (bonus > 0) {
        onAwardMoney(1);
      }
      const pads: SimonBtn[] = ['triangle', 'circle', 'cross', 'square'];
      const nextSeq = [...prev.sequence, pads[Math.floor(Math.random() * pads.length)]];
      const nextRoundT = window.setTimeout(() => {
        playMemorySequence(nextSeq, clearedRound + 1, nextEarned);
      }, 460);
      memoryTimersRef.current.push(nextRoundT);
    },
    [onAwardMoney, playMemorySequence]
  );

  useEffect(() => clearMemoryTimers, [clearMemoryTimers]);

  const launchGame = useCallback(
    (mode: Ps5ScreenMode) => {
      clearMemoryTimers();
      setScreen(mode);
      if (mode === 'xo') resetXo();
      else if (mode === 'alien') resetAlienGame();
      else if (mode === 'race') resetRaceGame();
      else if (mode === 'snake') resetSnakeGame();
      else if (mode === 'pong') resetPongGame();
      else if (mode === 'bricks') resetBricksGame();
      else if (mode === 'jet') resetJetGame();
      else if (mode === 'memory') resetMemoryGame();
    },
    [
      clearMemoryTimers,
      resetAlienGame,
      resetBricksGame,
      resetJetGame,
      resetMemoryGame,
      resetPongGame,
      resetRaceGame,
      resetSnakeGame,
      resetXo,
    ]
  );

  // ==================== XO Actions ====================
  const handleXoPlace = useCallback(
    (cellIdx: number) => {
      if (xoResult.winner || xoAiThinking) return;
      if (xoBoard[cellIdx] !== null) return;
      const nextBoard = [...xoBoard];
      nextBoard[cellIdx] = 'X';
      const check = checkXoWinner(nextBoard);
      setXoBoard(nextBoard);
      if (check.winner) {
        setXoResult(check);
        if (check.winner === 'X') {
          setXoStats((s) => ({ ...s, wins: s.wins + 1 }));
          if (!xoAwardedRoundRef.current) {
            xoAwardedRoundRef.current = true;
            onAwardMoney(1);
          }
        } else if (check.winner === 'draw') {
          setXoStats((s) => ({ ...s, draws: s.draws + 1 }));
        }
        return;
      }

      const roundId = xoRoundIdRef.current;
      setXoAiThinking(true);
      window.setTimeout(() => {
        if (xoRoundIdRef.current !== roundId) return;
        const checkBefore = checkXoWinner(nextBoard);
        if (checkBefore.winner) {
          setXoAiThinking(false);
          return;
        }
        const aiIdx = pickXoAiMove(nextBoard);
        if (aiIdx < 0) {
          setXoAiThinking(false);
          return;
        }
        const after = [...nextBoard];
        after[aiIdx] = 'O';
        const checkAfter = checkXoWinner(after);
        setXoBoard(after);
        if (checkAfter.winner) {
          setXoResult(checkAfter);
          if (checkAfter.winner === 'O') {
            setXoStats((s) => ({ ...s, losses: s.losses + 1 }));
          } else if (checkAfter.winner === 'draw') {
            setXoStats((s) => ({ ...s, draws: s.draws + 1 }));
          }
        }
        setXoAiThinking(false);
      }, 280);
    },
    [onAwardMoney, xoAiThinking, xoBoard, xoResult.winner]
  );

  // ==================== 3D Pistol Fire Helper (True 3D Yaw + Pitch Aim) ====================
  const fireAlienPistol = useCallback(() => {
    const st = alienStateRef.current;
    if (st.status !== 'playing' || st.fireCooldown > 0 || st.reloadTimer > 0) return;
    if (st.ammo <= 0) {
      st.reloadTimer = 0.85;
      return;
    }

    st.ammo -= 1;
    st.fireCooldown = 0.19;
    st.recoil = 1.0;
    st.muzzleFlash = 1.0;
    if (st.ammo === 0) st.reloadTimer = 0.85;

    const canvas = alienCanvasRef.current;
    const cw = canvas?.width ?? 560;
    const ch = canvas?.height ?? 280;
    const focal = ch * 0.85;
    const camH = 1.65;

    const cosY = Math.cos(st.yaw);
    const sinY = Math.sin(st.yaw);
    const cosP = Math.cos(st.pitch);
    const sinP = Math.sin(st.pitch);

    let bestAlien: AlienEntity | null = null;
    let bestDepth = Infinity;
    let hitScreenX = cw * 0.5;
    let hitScreenY = ch * 0.5;

    for (const a of st.aliens) {
      const targetWorldY = a.y + (a.isFlyer ? 0.55 : 1.05);
      const dx = a.x - st.px;
      const dy = targetWorldY - camH;
      const dz = a.z - st.pz;

      const x1 = dx * cosY - dz * sinY;
      const z1 = -(dx * sinY + dz * cosY);
      const yCam = dy * cosP - z1 * sinP;
      const zCam = dy * sinP + z1 * cosP;

      if (zCam > 0.4 && zCam < 34) {
        const sx = cw * 0.5 + (x1 / zCam) * focal;
        const sy = ch * 0.5 - (yCam / zCam) * focal;
        const hitRadPx = Math.max(20, (0.72 * focal) / zCam);
        if (Math.hypot(sx - cw * 0.5, sy - ch * 0.5) <= hitRadPx && zCam < bestDepth) {
          bestDepth = zCam;
          bestAlien = a;
          hitScreenX = sx;
          hitScreenY = sy;
        }
      }
    }

    if (bestAlien) {
      st.tracers.push({ x1: cw * 0.67, y1: ch * 0.78, x2: hitScreenX, y2: hitScreenY, life: 0.14 });
      bestAlien.hp -= 16;
      bestAlien.hitFlash = 0.25;
      st.hitMarker = 0.18;
      if (bestAlien.hp <= 0) {
        st.kills += 1;
        st.aliens = st.aliens.filter((a) => a.id !== bestAlien!.id);
      }
    } else {
      st.tracers.push({ x1: cw * 0.67, y1: ch * 0.78, x2: cw * 0.5, y2: ch * 0.5, life: 0.11 });
    }
  }, []);

  // ==================== PS4 Discrete Edge Handler ====================
  const triggerPs4Edge = useCallback(
    (btn: Ps4ButtonId) => {
      if (btn === 'ps') {
        clearMemoryTimers();
        setScreen('hub');
        return;
      }

      if (screen === 'hub') {
        if (btn === 'left') {
          setHubIdx((i) => (i + 7) % 8);
        } else if (btn === 'right') {
          setHubIdx((i) => (i + 1) % 8);
        } else if (btn === 'up' || btn === 'down') {
          setHubIdx((i) => (i + 4) % 8);
        } else if (btn === 'cross' || btn === 'options' || btn === 'touchpad') {
          const modes: Ps5ScreenMode[] = ['xo', 'alien', 'race', 'snake', 'pong', 'bricks', 'jet', 'memory'];
          launchGame(modes[hubIdx]);
        } else if (btn === 'circle') {
          onExit();
        }
        return;
      }

      if (screen === 'xo') {
        const row = Math.floor(xoCursor / 3);
        const col = xoCursor % 3;
        if (btn === 'up') setXoCursor(((row + 2) % 3) * 3 + col);
        else if (btn === 'down') setXoCursor(((row + 1) % 3) * 3 + col);
        else if (btn === 'left') setXoCursor(row * 3 + ((col + 2) % 3));
        else if (btn === 'right') setXoCursor(row * 3 + ((col + 1) % 3));
        else if (btn === 'cross') {
          if (xoResult.winner) resetXo();
          else handleXoPlace(xoCursor);
        } else if (btn === 'triangle') resetXo();
        else if (btn === 'circle' || btn === 'options') setScreen('hub');
        return;
      }

      if (screen === 'alien') {
        const st = alienStateRef.current;
        if (st.status !== 'playing') {
          if (btn === 'triangle' || btn === 'cross') resetAlienGame();
          else if (btn === 'circle' || btn === 'options') setScreen('hub');
          return;
        }
        if (btn === 'r2' || btn === 'cross') {
          fireAlienPistol();
        } else if (btn === 'square') {
          if (st.reloadTimer <= 0 && st.ammo < 12) st.reloadTimer = 0.85;
        } else if (btn === 'circle' || btn === 'l2') {
          extractAlienRun();
        } else if (btn === 'triangle') {
          resetAlienGame();
        } else if (btn === 'touchpad') {
          st.yaw += Math.PI;
        } else if (btn === 'options') {
          setScreen('hub');
        }
        return;
      }

      if (screen === 'race') {
        const st = raceStateRef.current;
        if (st.status === 'finished') {
          if (btn === 'triangle' || btn === 'cross') resetRaceGame();
          else if (btn === 'circle' || btn === 'options') setScreen('hub');
          return;
        }
        if (btn === 'circle' || btn === 'options') {
          setScreen('hub');
        }
        return;
      }

      if (screen === 'snake') {
        const st = snakeStateRef.current;
        if (st.status === 'over') {
          if (btn === 'cross' || btn === 'triangle') resetSnakeGame();
          else if (btn === 'circle' || btn === 'options') setScreen('hub');
          return;
        }
        if (btn === 'up' && st.dir.y === 0) st.nextDir = { x: 0, y: -1 };
        else if (btn === 'down' && st.dir.y === 0) st.nextDir = { x: 0, y: 1 };
        else if (btn === 'left' && st.dir.x === 0) st.nextDir = { x: -1, y: 0 };
        else if (btn === 'right' && st.dir.x === 0) st.nextDir = { x: 1, y: 0 };
        else if (btn === 'circle' || btn === 'options') setScreen('hub');
        return;
      }

      if (screen === 'pong') {
        const st = pongStateRef.current;
        if (st.status !== 'playing') {
          if (btn === 'cross' || btn === 'triangle') resetPongGame();
          else if (btn === 'circle' || btn === 'options') setScreen('hub');
          return;
        }
        if (btn === 'triangle') resetPongGame();
        else if (btn === 'circle' || btn === 'options') setScreen('hub');
        return;
      }

      if (screen === 'bricks') {
        const st = bricksStateRef.current;
        if (st.status !== 'playing') {
          if (btn === 'cross' || btn === 'triangle') resetBricksGame();
          else if (btn === 'circle' || btn === 'options') setScreen('hub');
          return;
        }
        if ((btn === 'cross' || btn === 'r2') && !st.launched) {
          st.launched = true;
        } else if (btn === 'triangle') {
          resetBricksGame();
        } else if (btn === 'circle' || btn === 'options') {
          setScreen('hub');
        }
        return;
      }

      if (screen === 'jet') {
        const st = jetStateRef.current;
        if (st.status === 'over') {
          if (btn === 'cross' || btn === 'triangle') resetJetGame();
          else if (btn === 'circle' || btn === 'options') setScreen('hub');
          return;
        }
        if (btn === 'circle' || btn === 'options') {
          setScreen('hub');
        }
        return;
      }

      if (screen === 'memory') {
        if (btn === 'options') {
          clearMemoryTimers();
          setScreen('hub');
          return;
        }
        if (memoryState.phase === 'over') {
          if (btn === 'cross' || btn === 'triangle') resetMemoryGame();
          else if (btn === 'circle') {
            clearMemoryTimers();
            setScreen('hub');
          }
          return;
        }
        if (btn === 'triangle' || btn === 'circle' || btn === 'cross' || btn === 'square') {
          handleMemoryPress(btn);
        }
      }
    },
    [
      clearMemoryTimers,
      extractAlienRun,
      fireAlienPistol,
      handleMemoryPress,
      handleXoPlace,
      hubIdx,
      launchGame,
      memoryState.phase,
      onExit,
      resetAlienGame,
      resetBricksGame,
      resetJetGame,
      resetMemoryGame,
      resetPongGame,
      resetRaceGame,
      resetSnakeGame,
      resetXo,
      screen,
      xoCursor,
      xoResult.winner,
    ]
  );

  const pressPs4Button = useCallback(
    (btn: Ps4ButtonId) => {
      const wasHeld = heldButtonsRef.current.has(btn);
      heldButtonsRef.current.add(btn);
      setActiveButtons((prev) => ({ ...prev, [btn]: true }));
      if (!wasHeld) {
        triggerPs4Edge(btn);
      }
    },
    [triggerPs4Edge]
  );

  const releasePs4Button = useCallback((btn: Ps4ButtonId) => {
    heldButtonsRef.current.delete(btn);
    setActiveButtons((prev) => {
      if (!prev[btn]) return prev;
      const next = { ...prev };
      delete next[btn];
      return next;
    });
  }, []);

  // Keyboard bindings to DualShock 4 buttons
  useEffect(() => {
    const keyMap: Record<string, Ps4ButtonId> = {
      ArrowUp: 'up',
      KeyW: 'up',
      ArrowDown: 'down',
      KeyS: 'down',
      ArrowLeft: 'left',
      KeyA: 'left',
      ArrowRight: 'right',
      KeyD: 'right',
      Enter: 'cross',
      Space: 'cross',
      KeyX: 'cross',
      KeyE: 'triangle',
      KeyR: 'square',
      Backspace: 'circle',
      KeyQ: 'l1',
      KeyZ: 'l2',
      KeyC: 'r1',
      KeyF: 'r2',
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onExit();
        return;
      }
      const mapped = keyMap[e.code];
      if (mapped) {
        e.preventDefault();
        e.stopPropagation();
        pressPs4Button(mapped);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const mapped = keyMap[e.code];
      if (mapped) {
        e.preventDefault();
        e.stopPropagation();
        releasePs4Button(mapped);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [onExit, pressPs4Button, releasePs4Button]);

  // Left stick navigation polling for Hub & XO menu
  useEffect(() => {
    if (screen !== 'hub' && screen !== 'xo') return;
    const id = window.setInterval(() => {
      const ls = leftStickRef.current;
      const now = performance.now();
      if (now - lastStickNavRef.current < 210) return;
      if (Math.abs(ls.x) > 0.55 || Math.abs(ls.y) > 0.55) {
        lastStickNavRef.current = now;
        if (Math.abs(ls.x) >= Math.abs(ls.y)) {
          triggerPs4Edge(ls.x > 0 ? 'right' : 'left');
        } else {
          triggerPs4Edge(ls.y > 0 ? 'down' : 'up');
        }
      }
    }, 60);
    return () => window.clearInterval(id);
  }, [screen, triggerPs4Edge]);

  // ==================== 3D Alien War Game Loop & Full 3D (Yaw + Pitch) Renderer ====================
  useEffect(() => {
    if (screen !== 'alien') return;
    let raf = 0;
    let last = performance.now();
    let hudSyncAcc = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = alienStateRef.current;
      const held = heldButtonsRef.current;
      const ls = leftStickRef.current;
      const rs = rightStickRef.current;

      if (st.status === 'playing') {
        // Full 360° Yaw + Vertical Pitch camera control from Right Stick R3 & L1/R1
        const yawInput = rs.x + (held.has('r1') ? 1 : 0) - (held.has('l1') ? 1 : 0);
        const pitchInput = -rs.y; // Pushing R3 Up looks Up (+pitch), Down looks Down (-pitch)
        st.yaw += yawInput * 3.1 * dt;
        st.pitch = Math.max(-0.65, Math.min(0.65, st.pitch + pitchInput * 2.15 * dt));

        // Move & Strafe in 3D arena (Left Stick or D-Pad)
        const moveFwd = -ls.y + (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0);
        const moveStrafe = ls.x + (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);

        const fwdX = Math.sin(st.yaw);
        const fwdZ = -Math.cos(st.yaw);
        const rightX = Math.cos(st.yaw);
        const rightZ = Math.sin(st.yaw);

        const speed = 7.6;
        st.px = Math.max(-21, Math.min(21, st.px + (fwdX * moveFwd + rightX * moveStrafe) * speed * dt));
        st.pz = Math.max(-21, Math.min(21, st.pz + (fwdZ * moveFwd + rightZ * moveStrafe) * speed * dt));

        // Cooldowns & Reload
        st.fireCooldown = Math.max(0, st.fireCooldown - dt);
        st.recoil = Math.max(0, st.recoil - dt * 5.4);
        st.muzzleFlash = Math.max(0, st.muzzleFlash - dt * 11);
        st.damageFlash = Math.max(0, st.damageFlash - dt * 2.5);
        st.hitMarker = Math.max(0, st.hitMarker - dt);
        if (st.reloadTimer > 0) {
          st.reloadTimer -= dt;
          if (st.reloadTimer <= 0) {
            st.reloadTimer = 0;
            st.ammo = 12;
          }
        }

        if (held.has('r2') && st.fireCooldown <= 0 && st.reloadTimer <= 0) {
          fireAlienPistol();
        }

        st.tracers = st.tracers.map((tr) => ({ ...tr, life: tr.life - dt })).filter((tr) => tr.life > 0);

        // Spawn Aliens (Mix of Ground Stalkers and Aerial Hovering Drones so vertical Pitch aim shines!)
        st.nextSpawnTimer -= dt;
        const maxAlive = Math.min(14, 5 + Math.floor(st.kills / 3));
        if (st.nextSpawnTimer <= 0 && st.aliens.length < maxAlive) {
          st.nextSpawnTimer = Math.max(0.6, 1.55 - st.kills * 0.04);
          const angle = Math.random() * Math.PI * 2;
          const dist = 16 + Math.random() * 6;
          const isFlyer = Math.random() < 0.38;
          st.aliens.push({
            id: st.nextId++,
            x: Math.max(-21, Math.min(21, st.px + Math.sin(angle) * dist)),
            y: isFlyer ? 2.1 + Math.random() * 1.4 : 0,
            z: Math.max(-21, Math.min(21, st.pz - Math.cos(angle) * dist)),
            isFlyer,
            hp: 30 + Math.floor(st.kills / 9) * 8,
            maxHp: 30 + Math.floor(st.kills / 9) * 8,
            speed: 2.1 + Math.min(2.5, st.kills * 0.08) + Math.random() * 0.45,
            hitFlash: 0,
            hue: Math.floor(Math.random() * 360),
            wobble: Math.random() * 6,
          });
        }

        for (const a of st.aliens) {
          a.hitFlash = Math.max(0, a.hitFlash - dt);
          a.wobble += dt * 4.5;
          const dx = st.px - a.x;
          const dz = st.pz - a.z;
          const d = Math.hypot(dx, dz);
          if (d > 1.1) {
            a.x += (dx / d) * a.speed * dt;
            a.z += (dz / d) * a.speed * dt;
          } else {
            st.hp = Math.max(0, st.hp - 24 * dt);
            st.damageFlash = 0.7;
          }
        }

        if (st.hp <= 0) {
          st.hp = 0;
          st.status = 'dead';
          st.rewardedCash = 0;
        }
      }

      // Render True 3D Yaw + Pitch Scene
      const canvas = alienCanvasRef.current;
      let behindCount = 0;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const focal = h * 0.85;
          const camH = 1.65;
          const cosY = Math.cos(st.yaw);
          const sinY = Math.sin(st.yaw);
          const cosP = Math.cos(st.pitch);
          const sinP = Math.sin(st.pitch);

          // Exact horizon screen Y from camera pitch!
          const horizonY = Math.max(-h * 0.4, Math.min(h * 1.4, h * 0.5 + Math.tan(st.pitch) * focal));
          const pitchShiftPx = st.pitch * focal;

          // 1. Sky above Horizon
          const skyGrad = ctx.createLinearGradient(0, Math.min(0, horizonY - 220), 0, Math.max(20, horizonY));
          skyGrad.addColorStop(0, '#040614');
          skyGrad.addColorStop(0.55, '#13113c');
          skyGrad.addColorStop(1, '#311042');
          ctx.fillStyle = skyGrad;
          ctx.fillRect(0, 0, w, Math.max(0, Math.min(h, horizonY)));

          // Stars & Alien Moon shift smoothly with BOTH Yaw and Pitch
          const moonX =
            (((w * 0.75 - (st.yaw / (Math.PI * 2)) * w * 2) % (w * 1.6)) + w * 1.6) % (w * 1.6) - w * 0.3;
          const moonY = horizonY - 125;
          if (moonY > -40 && moonY < h + 40) {
            ctx.fillStyle = 'rgba(167, 243, 208, 0.22)';
            ctx.beginPath();
            ctx.arc(moonX, moonY, 30, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#34d399';
            ctx.beginPath();
            ctx.arc(moonX, moonY, 17, 0, Math.PI * 2);
            ctx.fill();
          }

          for (let s = 0; s < 34; s++) {
            const sx = (((s * 97 - st.yaw * 220) % w) + w) % w;
            const sy = horizonY - 24 - ((s * 53) % 210);
            if (sy >= 0 && sy <= Math.min(h, horizonY)) {
              ctx.fillStyle = s % 3 === 0 ? '#67e8f9' : '#e2e8f0';
              ctx.fillRect(sx, sy, 2, 2);
            }
          }

          // 2. Ground below Horizon
          if (horizonY < h) {
            const gTop = Math.max(0, horizonY);
            const gGrad = ctx.createLinearGradient(0, gTop, 0, h);
            gGrad.addColorStop(0, '#1e1b4b');
            gGrad.addColorStop(0.35, '#0f172a');
            gGrad.addColorStop(1, '#020617');
            ctx.fillStyle = gGrad;
            ctx.fillRect(0, gTop, w, h - gTop);
          }

          const project3D = (wx: number, wy: number, wz: number) => {
            const dx = wx - st.px;
            const dy = wy - camH;
            const dz = wz - st.pz;
            const x1 = dx * cosY - dz * sinY;
            const z1 = -(dx * sinY + dz * cosY);
            const yCam = dy * cosP - z1 * sinP;
            const zCam = dy * sinP + z1 * cosP;
            if (zCam <= 0.35) return null;
            return {
              x: w * 0.5 + (x1 / zCam) * focal,
              y: h * 0.5 - (yCam / zCam) * focal,
              depth: zCam,
              scale: focal / zCam,
            };
          };

          // Clipped segment-level 3D ground grid
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.lineWidth = 1;
          for (let g = -22; g <= 22; g += 4) {
            for (let s = -22; s < 22; s += 4) {
              const pa = project3D(g, 0, s);
              const pb = project3D(g, 0, s + 4);
              if (pa && pb) {
                ctx.beginPath();
                ctx.moveTo(pa.x, pa.y);
                ctx.lineTo(pb.x, pb.y);
                ctx.stroke();
              }
              const pc = project3D(s, 0, g);
              const pd = project3D(s + 4, 0, g);
              if (pc && pd) {
                ctx.beginPath();
                ctx.moveTo(pc.x, pc.y);
                ctx.lineTo(pd.x, pd.y);
                ctx.stroke();
              }
            }
          }

          // Collect 3D Renderables (Arena Pillars + Aliens)
          type RenderItem = { depth: number; draw: () => void };
          const items: RenderItem[] = [];

          for (let p = 0; p < 12; p++) {
            const ang = (p / 12) * Math.PI * 2;
            const wx = Math.sin(ang) * 23.5;
            const wz = Math.cos(ang) * 23.5;
            const base = project3D(wx, 0, wz);
            const top = project3D(wx, 5.4, wz);
            if (!base || !top) continue;
            items.push({
              depth: base.depth,
              draw: () => {
                const pw = Math.max(4, 1.3 * base.scale);
                const ph = Math.max(4, base.y - top.y);
                ctx.fillStyle = '#1e293b';
                ctx.fillRect(base.x - pw / 2, top.y, pw, ph);
                ctx.fillStyle = '#38bdf8';
                ctx.fillRect(base.x - pw * 0.18, top.y + ph * 0.1, pw * 0.36, ph * 0.72);
              },
            });
          }

          for (const a of st.aliens) {
            const dx = a.x - st.px;
            const dz = a.z - st.pz;
            const fwdDist = -(dx * sinY + dz * cosY);
            if (fwdDist < 0.3) {
              behindCount += 1;
            }

            const hoverY = a.isFlyer ? a.y + Math.sin(a.wobble) * 0.35 : a.y;
            const baseGround = project3D(a.x, 0, a.z);
            const proj = project3D(a.x, hoverY, a.z);
            if (!proj) continue;

            items.push({
              depth: proj.depth,
              draw: () => {
                const s = proj.scale;
                const bodyW = 0.88 * s;
                const bodyH = 1.65 * s;
                const bob = a.isFlyer ? 0 : Math.sin(a.wobble) * 0.08 * s;
                const cx = proj.x;
                const gy = proj.y;

                // Shadow on ground
                if (baseGround) {
                  ctx.fillStyle = 'rgba(0,0,0,0.45)';
                  ctx.beginPath();
                  ctx.ellipse(baseGround.x, baseGround.y, bodyW * 0.6, Math.max(2, bodyW * 0.18), 0, 0, Math.PI * 2);
                  ctx.fill();
                }

                if (a.isFlyer) {
                  // Aerial Hovering Alien Saucer Drone!
                  ctx.fillStyle = a.hitFlash > 0 ? '#ffffff' : '#0284c7';
                  ctx.beginPath();
                  ctx.ellipse(cx, gy - bodyH * 0.35, bodyW * 0.75, bodyH * 0.18, 0, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.fillStyle = a.hitFlash > 0 ? '#ffffff' : '#34d399';
                  ctx.beginPath();
                  ctx.arc(cx, gy - bodyH * 0.48, bodyW * 0.34, Math.PI, 0);
                  ctx.fill();
                } else {
                  // Ground Alien Stalker
                  const mainColor = a.hitFlash > 0 ? '#ffffff' : `hsl(${a.hue}, 78%, 48%)`;
                  ctx.fillStyle = '#0f172a';
                  ctx.fillRect(cx - bodyW * 0.32, gy - bodyH * 0.35, bodyW * 0.22, bodyH * 0.35);
                  ctx.fillRect(cx + bodyW * 0.1, gy - bodyH * 0.35, bodyW * 0.22, bodyH * 0.35);

                  ctx.fillStyle = mainColor;
                  ctx.fillRect(cx - bodyW * 0.44, gy - bodyH * 0.85 + bob, bodyW * 0.88, bodyH * 0.54);

                  ctx.fillStyle = a.hitFlash > 0 ? '#ffffff' : '#84cc16';
                  ctx.beginPath();
                  ctx.ellipse(cx, gy - bodyH * 1.02 + bob, bodyW * 0.38, bodyH * 0.22, 0, 0, Math.PI * 2);
                  ctx.fill();

                  ctx.fillStyle = '#020617';
                  ctx.beginPath();
                  ctx.ellipse(cx - bodyW * 0.14, gy - bodyH * 1.03 + bob, bodyW * 0.1, bodyH * 0.07, -0.25, 0, Math.PI * 2);
                  ctx.ellipse(cx + bodyW * 0.14, gy - bodyH * 1.03 + bob, bodyW * 0.1, bodyH * 0.07, 0.25, 0, Math.PI * 2);
                  ctx.fill();
                }

                // HP Bar
                const barY = a.isFlyer ? gy - bodyH * 0.82 : gy - bodyH * 1.32 + bob;
                const hpPct = Math.max(0, a.hp / a.maxHp);
                ctx.fillStyle = 'rgba(15,23,42,0.85)';
                ctx.fillRect(cx - bodyW * 0.45, barY, bodyW * 0.9, Math.max(3, 0.07 * s));
                ctx.fillStyle = hpPct > 0.45 ? '#22c55e' : '#ef4444';
                ctx.fillRect(cx - bodyW * 0.45, barY, bodyW * 0.9 * hpPct, Math.max(3, 0.07 * s));
              },
            });
          }

          items.sort((a, b) => b.depth - a.depth);
          for (const it of items) it.draw();

          // Bullet / Laser Tracers
          for (const tr of st.tracers) {
            ctx.strokeStyle = `rgba(250, 204, 21, ${Math.min(1, tr.life * 7)})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(tr.x1, tr.y1);
            ctx.lineTo(tr.x2, tr.y2);
            ctx.stroke();
          }

          // Crosshair + Hit Marker (Always Exact Center of 3D Aim Ray)
          const cx = w * 0.5;
          const cy = h * 0.5;
          ctx.strokeStyle = st.hitMarker > 0 ? '#facc15' : '#38bdf8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, 11, 0, Math.PI * 2);
          ctx.moveTo(cx - 17, cy);
          ctx.lineTo(cx - 6, cy);
          ctx.moveTo(cx + 6, cy);
          ctx.lineTo(cx + 17, cy);
          ctx.moveTo(cx, cy - 17);
          ctx.lineTo(cx, cy - 6);
          ctx.moveTo(cx, cy + 6);
          ctx.lineTo(cx, cy + 17);
          ctx.stroke();

          // Mini 360° Threat Radar in top-right corner so player sees aliens from ANY angle!
          const radR = 24;
          const radX = w - 34;
          const radY = 58;
          ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
          ctx.strokeStyle = behindCount > 0 ? '#ef4444' : '#38bdf8';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(radX, radY, radR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Field of View cone on radar
          ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
          ctx.beginPath();
          ctx.moveTo(radX, radY);
          ctx.arc(radX, radY, radR - 2, -Math.PI * 0.72, -Math.PI * 0.28);
          ctx.closePath();
          ctx.fill();

          // Player arrow & Alien dots relative to player yaw
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(radX - 2, radY - 2, 4, 4);
          for (const a of st.aliens) {
            const dx = a.x - st.px;
            const dz = a.z - st.pz;
            const rx = dx * cosY - dz * sinY;
            const rz = dx * sinY + dz * cosY; // negative = front, positive = behind
            const scaleR = Math.min(1, Math.hypot(rx, rz) / 22) * (radR - 4);
            const angR = Math.atan2(rz, rx);
            const dotX = radX + Math.cos(angR) * scaleR;
            const dotY = radY + Math.sin(angR) * scaleR;
            ctx.fillStyle = rz > 0 ? '#ef4444' : '#4ade80';
            ctx.beginPath();
            ctx.arc(dotX, dotY, 2.7, 0, Math.PI * 2);
            ctx.fill();
          }

          // First-Person Blaster Pistol (reacts slightly to camera pitch)
          const kickX = st.recoil * 12;
          const kickY = st.recoil * 18 + Math.sin(pitchShiftPx * 0.002) * 8;
          const gx = w * 0.69 + kickX;
          const gy = h * 0.78 + kickY;

          if (st.muzzleFlash > 0.05) {
            ctx.fillStyle = `rgba(253, 224, 71, ${st.muzzleFlash * 0.9})`;
            ctx.beginPath();
            ctx.arc(gx - 22, gy - 26, 22 * st.muzzleFlash, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.save();
          ctx.translate(gx, gy);
          ctx.rotate(-0.18 - st.recoil * 0.16);
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(-6, 4, 24, 52);
          ctx.fillStyle = '#475569';
          ctx.fillRect(-34, -18, 66, 24);
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(-38, -14, 14, 14);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(-24, -11, 36, 4);
          ctx.restore();

          if (st.damageFlash > 0.02) {
            ctx.fillStyle = `rgba(239, 68, 68, ${st.damageFlash * 0.35})`;
            ctx.fillRect(0, 0, w, h);
          }
        }
      }

      hudSyncAcc += dt;
      if (hudSyncAcc > 0.08) {
        hudSyncAcc = 0;
        setAlienHud({
          hp: Math.ceil(st.hp),
          ammo: st.ammo,
          reloading: st.reloadTimer > 0,
          kills: st.kills,
          lootCash: Math.floor(st.kills / 3),
          behindDanger: behindCount > 0,
          status: st.status,
          rewardedCash: st.rewardedCash,
        });
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fireAlienPistol, screen]);

  // ==================== 6-Car Racing Game Loop & Pseudo-3D Renderer ====================
  useEffect(() => {
    if (screen !== 'race') return;
    let raf = 0;
    let last = performance.now();
    let hudSyncAcc = 0;

    const getCurveAt = (z: number) => Math.sin(z * 0.0052) * 0.9 + Math.cos(z * 0.0027) * 0.55;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = raceStateRef.current;
      const held = heldButtonsRef.current;
      const ls = leftStickRef.current;

      if (st.status === 'playing') {
        if (st.countdown > 0) {
          st.countdown = Math.max(0, st.countdown - dt);
        } else {
          const gas = held.has('r2') || held.has('cross') || held.has('up') || ls.y < -0.35;
          const brake = held.has('l2') || held.has('square') || held.has('down') || ls.y > 0.45;
          const steerInput = ls.x + (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);

          const wantNitro = held.has('triangle') && st.nitro > 4;
          st.nitroActive = wantNitro;
          if (wantNitro) {
            st.nitro = Math.max(0, st.nitro - 38 * dt);
          } else {
            st.nitro = Math.min(100, st.nitro + 12 * dt);
          }

          const topSpeed = wantNitro ? 148 : 124;
          if (gas) {
            st.speed = Math.min(topSpeed, st.speed + (wantNitro ? 82 : 52) * dt);
          } else if (brake) {
            st.speed = Math.max(0, st.speed - 95 * dt);
          } else {
            st.speed = Math.max(0, st.speed - 28 * dt);
          }

          if (Math.abs(st.px) > 0.85) {
            st.speed = Math.max(36, st.speed - 65 * dt);
          }

          st.pz += st.speed * dt;
          const curve = getCurveAt(st.pz);
          st.px += steerInput * 1.15 * (0.4 + st.speed / 120) * dt - curve * (st.speed / 145) * 0.22 * dt;
          st.px = Math.max(-1.08, Math.min(1.08, st.px));

          for (const rv of st.rivals) {
            const accel = rv.z < st.pz ? 48 : 38;
            const targetTop = rv.maxSpeed + Math.sin(now * 0.0012 + rv.id) * 6;
            if (rv.speed < targetTop) rv.speed = Math.min(targetTop, rv.speed + accel * dt);
            else rv.speed = Math.max(targetTop, rv.speed - 22 * dt);

            rv.z += rv.speed * dt;
            if (Math.random() < 0.015) {
              rv.targetLane = Math.max(-0.74, Math.min(0.74, rv.targetLane + (Math.random() - 0.5) * 0.45));
            }
            rv.laneOffset += (rv.targetLane - rv.laneOffset) * 2.2 * dt;

            if (Math.abs(rv.z - st.pz) < 7 && Math.abs(rv.laneOffset - st.px) < 0.26) {
              const pushDir = st.px >= rv.laneOffset ? 1 : -1;
              st.px += pushDir * 0.08;
              rv.laneOffset -= pushDir * 0.06;
              st.speed = Math.max(25, st.speed * 0.92);
            }
          }

          if (st.pz >= RACE_TRACK_LENGTH) {
            const aheadCount = st.rivals.filter((r) => r.z >= RACE_TRACK_LENGTH || r.z > st.pz).length;
            const rank = 1 + aheadCount;
            st.status = 'finished';
            st.finalRank = rank;
            if (rank === 1 && !st.rewarded) {
              st.rewarded = true;
              onAwardMoney(1);
            }
          }
        }
      }

      const ahead = st.rivals.filter((r) => r.z > st.pz).length;
      const currentRank = st.status === 'finished' ? st.finalRank : 1 + ahead;

      const canvas = raceCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const horizon = h * 0.42;

          const sky = ctx.createLinearGradient(0, 0, 0, horizon);
          sky.addColorStop(0, '#090d24');
          sky.addColorStop(0.65, '#1e1b4b');
          sky.addColorStop(1, '#f97316');
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, w, horizon);

          const camCurve = getCurveAt(st.pz);
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(w * 0.5 - camCurve * 45, horizon - 14, 24, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#0f291e';
          ctx.fillRect(0, horizon, w, h - horizon);

          const strips = 56;
          for (let i = 0; i < strips; i++) {
            const t1 = i / strips;
            const t2 = (i + 1) / strips;
            const y1 = horizon + Math.pow(t1, 1.85) * (h - horizon);
            const y2 = horizon + Math.pow(t2, 1.85) * (h - horizon);
            const worldDist = (1 - t1) * 140;
            const zSample = st.pz + worldDist;
            const stripBand = Math.floor(zSample / 12) % 2 === 0;

            const roadW1 = w * (0.07 + Math.pow(t1, 1.05) * 0.78);
            const roadW2 = w * (0.07 + Math.pow(t2, 1.05) * 0.78);
            const curveShift1 = Math.pow(1 - t1, 1.7) * getCurveAt(zSample) * 110 - st.px * roadW1 * 0.52;
            const curveShift2 = Math.pow(1 - t2, 1.7) * getCurveAt(zSample) * 110 - st.px * roadW2 * 0.52;
            const cx1 = w * 0.5 + curveShift1;
            const cx2 = w * 0.5 + curveShift2;

            ctx.fillStyle = stripBand ? '#14532d' : '#166534';
            ctx.fillRect(0, y1, w, Math.max(1, y2 - y1 + 1));

            ctx.fillStyle = stripBand ? '#ef4444' : '#f8fafc';
            ctx.beginPath();
            ctx.moveTo(cx1 - roadW1 * 0.56, y1);
            ctx.lineTo(cx1 + roadW1 * 0.56, y1);
            ctx.lineTo(cx2 + roadW2 * 0.56, y2 + 1);
            ctx.lineTo(cx2 - roadW2 * 0.56, y2 + 1);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = stripBand ? '#1e293b' : '#263142';
            ctx.beginPath();
            ctx.moveTo(cx1 - roadW1 * 0.5, y1);
            ctx.lineTo(cx1 + roadW1 * 0.5, y1);
            ctx.lineTo(cx2 + roadW2 * 0.5, y2 + 1);
            ctx.lineTo(cx2 - roadW2 * 0.5, y2 + 1);
            ctx.closePath();
            ctx.fill();

            if (Math.abs(zSample - RACE_TRACK_LENGTH) < 9) {
              ctx.fillStyle = stripBand ? '#ffffff' : '#020617';
              ctx.beginPath();
              ctx.moveTo(cx1 - roadW1 * 0.48, y1);
              ctx.lineTo(cx1 + roadW1 * 0.48, y1);
              ctx.lineTo(cx2 + roadW2 * 0.48, y2 + 1);
              ctx.lineTo(cx2 - roadW2 * 0.48, y2 + 1);
              ctx.closePath();
              ctx.fill();
            } else if (stripBand) {
              ctx.fillStyle = '#e2e8f0';
              [-0.17, 0.17].forEach((laneF) => {
                ctx.fillRect(cx1 + roadW1 * laneF - 2, y1, Math.max(2, roadW1 * 0.015), Math.max(1, y2 - y1));
              });
            }

            if (Math.floor(zSample / 28) !== Math.floor((zSample - 3) / 28)) {
              const postH = Math.max(4, roadW1 * 0.14);
              ctx.fillStyle = '#38bdf8';
              ctx.fillRect(cx1 - roadW1 * 0.68, y1 - postH, Math.max(2, roadW1 * 0.025), postH);
              ctx.fillRect(cx1 + roadW1 * 0.65, y1 - postH, Math.max(2, roadW1 * 0.025), postH);
            }
          }

          const visibleRivals = st.rivals
            .map((rv) => ({ rv, relZ: rv.z - st.pz }))
            .filter((item) => item.relZ > -10 && item.relZ < 140)
            .sort((a, b) => b.relZ - a.relZ);

          for (const { rv, relZ } of visibleRivals) {
            const distNorm = Math.max(0.02, Math.min(1, 1 - relZ / 140));
            const y = horizon + Math.pow(distNorm, 1.85) * (h - horizon);
            const roadW = w * (0.07 + Math.pow(distNorm, 1.05) * 0.78);
            const curveShift = Math.pow(1 - distNorm, 1.7) * getCurveAt(rv.z) * 110 - st.px * roadW * 0.52;
            const cx = w * 0.5 + curveShift + rv.laneOffset * roadW * 0.45;
            const carW = Math.max(10, roadW * 0.16);
            const carH = carW * 0.54;

            ctx.fillStyle = 'rgba(0,0,0,0.5)';
            ctx.fillRect(cx - carW * 0.55, y - 3, carW * 1.1, 6);
            ctx.fillStyle = rv.color;
            ctx.fillRect(cx - carW * 0.5, y - carH, carW, carH * 0.78);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(cx - carW * 0.34, y - carH * 1.24, carW * 0.68, carH * 0.46);
            ctx.fillStyle = '#fef08a';
            ctx.fillRect(cx - carW * 0.44, y - carH * 0.6, carW * 0.18, carH * 0.16);
            ctx.fillRect(cx + carW * 0.26, y - carH * 0.6, carW * 0.18, carH * 0.16);
          }

          const pCarW = 76;
          const pCarH = 42;
          const py = h - 14;
          const pxScreen = w * 0.5 + ((held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0) + ls.x) * 8;
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(pxScreen - pCarW * 0.56, py - 6, pCarW * 1.12, 10);
          ctx.fillStyle = '#2563eb';
          ctx.fillRect(pxScreen - pCarW * 0.5, py - pCarH, pCarW, pCarH * 0.8);
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(pxScreen - pCarW * 0.34, py - pCarH * 1.32, pCarW * 0.68, pCarH * 0.5);
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(pxScreen - pCarW * 0.54, py - pCarH * 1.12, pCarW * 1.08, 6);
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(pxScreen - pCarW * 0.44, py - pCarH * 0.62, 14, 7);
          ctx.fillRect(pxScreen + pCarW * 0.44 - 14, py - pCarH * 0.62, 14, 7);

          if (st.nitroActive) {
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(pxScreen - 16, py - 4, 8 + Math.random() * 5, 0, Math.PI * 2);
            ctx.arc(pxScreen + 16, py - 4, 8 + Math.random() * 5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      hudSyncAcc += dt;
      if (hudSyncAcc > 0.06) {
        hudSyncAcc = 0;
        setRaceHud({
          speedKmh: Math.round(st.speed * 2.2),
          rank: currentRank,
          progress: Math.min(100, Math.round((st.pz / RACE_TRACK_LENGTH) * 100)),
          nitro: Math.round(st.nitro),
          countdown: st.countdown,
          status: st.status,
          finalRank: st.finalRank,
        });
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onAwardMoney, screen]);

  // ==================== Game 4 Loop: Neon Snake ====================
  useEffect(() => {
    if (screen !== 'snake') return;
    let raf = 0;
    let last = performance.now();
    const cols = 28;
    const rows = 14;
    const cell = 20;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = snakeStateRef.current;
      const held = heldButtonsRef.current;
      const ls = leftStickRef.current;

      if (st.status === 'playing') {
        if (Math.abs(ls.x) > 0.55 || Math.abs(ls.y) > 0.55) {
          if (Math.abs(ls.x) >= Math.abs(ls.y)) {
            if (ls.x > 0 && st.dir.x === 0) st.nextDir = { x: 1, y: 0 };
            else if (ls.x < 0 && st.dir.x === 0) st.nextDir = { x: -1, y: 0 };
          } else {
            if (ls.y > 0 && st.dir.y === 0) st.nextDir = { x: 0, y: 1 };
            else if (ls.y < 0 && st.dir.y === 0) st.nextDir = { x: 0, y: -1 };
          }
        }

        const boost = held.has('cross') || held.has('triangle') || held.has('r2');
        const stepInterval = boost ? 0.068 : 0.118;
        st.stepAcc += dt;

        while (st.stepAcc >= stepInterval && st.status === 'playing') {
          st.stepAcc -= stepInterval;
          st.dir = st.nextDir;
          const head = st.segments[0];
          const nx = head.x + st.dir.x;
          const ny = head.y + st.dir.y;

          const hitWall = nx < 0 || nx >= cols || ny < 0 || ny >= rows;
          const hitSelf = st.segments.some((s) => s.x === nx && s.y === ny);
          if (hitWall || hitSelf) {
            st.status = 'over';
            setSnakeHud({ eaten: st.eaten, cashEarned: st.cashEarned, status: 'over' });
            break;
          }

          const ate = nx === st.food.x && ny === st.food.y;
          const nextSegs = [{ x: nx, y: ny }, ...st.segments];
          if (!ate) {
            nextSegs.pop();
          } else {
            st.eaten += 1;
            if (st.eaten % 5 === 0) {
              st.cashEarned += 1;
              onAwardMoney(1);
            }
            // Spawn next orb away from snake body
            for (let tries = 0; tries < 40; tries++) {
              const fx = Math.floor(Math.random() * cols);
              const fy = Math.floor(Math.random() * rows);
              if (!nextSegs.some((s) => s.x === fx && s.y === fy)) {
                st.food = { x: fx, y: fy };
                break;
              }
            }
            setSnakeHud({ eaten: st.eaten, cashEarned: st.cashEarned, status: 'playing' });
          }
          st.segments = nextSegs;
        }
      }

      const canvas = snakeCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#040a16';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
          ctx.lineWidth = 1;
          for (let x = 0; x <= cols; x++) {
            ctx.beginPath();
            ctx.moveTo(x * cell, 0);
            ctx.lineTo(x * cell, rows * cell);
            ctx.stroke();
          }
          for (let y = 0; y <= rows; y++) {
            ctx.beginPath();
            ctx.moveTo(0, y * cell);
            ctx.lineTo(cols * cell, y * cell);
            ctx.stroke();
          }

          // Energy Orb
          const fx = st.food.x * cell + cell / 2;
          const fy = st.food.y * cell + cell / 2;
          ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
          ctx.beginPath();
          ctx.arc(fx, fy, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.arc(fx, fy, 6.5, 0, Math.PI * 2);
          ctx.fill();

          // Snake body
          st.segments.forEach((seg, idx) => {
            ctx.fillStyle = idx === 0 ? '#34d399' : idx % 2 === 0 ? '#10b981' : '#059669';
            ctx.fillRect(seg.x * cell + 2, seg.y * cell + 2, cell - 4, cell - 4);
            if (idx === 0) {
              ctx.fillStyle = '#020617';
              ctx.fillRect(seg.x * cell + 6, seg.y * cell + 6, 3, 3);
              ctx.fillRect(seg.x * cell + 11, seg.y * cell + 6, 3, 3);
            }
          });
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onAwardMoney, screen]);

  // ==================== Game 5 Loop: Cyber Pong 1v1 ====================
  useEffect(() => {
    if (screen !== 'pong') return;
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = pongStateRef.current;
      const held = heldButtonsRef.current;
      const ls = leftStickRef.current;
      const w = 560;
      const h = 280;
      const padH = 60;

      if (st.status === 'playing') {
        const moveY = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0) + (Math.abs(ls.y) > 0.15 ? ls.y : 0);
        st.pY = Math.max(padH / 2 + 8, Math.min(h - padH / 2 - 8, st.pY + moveY * 290 * dt));

        // Smart AI paddle
        const aiTarget = st.vx > 0 ? st.by : h / 2;
        const aiDiff = aiTarget - st.aiY;
        const aiStep = Math.sign(aiDiff) * Math.min(Math.abs(aiDiff), 220 * dt);
        st.aiY = Math.max(padH / 2 + 8, Math.min(h - padH / 2 - 8, st.aiY + aiStep));

        if (st.serveWait > 0) {
          st.serveWait -= dt;
        } else {
          st.bx += st.vx * dt;
          st.by += st.vy * dt;

          if (st.by <= 8) {
            st.by = 8;
            st.vy = Math.abs(st.vy);
          } else if (st.by >= h - 8) {
            st.by = h - 8;
            st.vy = -Math.abs(st.vy);
          }

          // Left paddle collision
          if (st.bx <= 32 && st.bx >= 18 && Math.abs(st.by - st.pY) <= padH / 2 + 6 && st.vx < 0) {
            st.bx = 33;
            const rel = (st.by - st.pY) / (padH / 2);
            st.vx = Math.min(430, Math.abs(st.vx) * 1.05);
            st.vy = rel * 240;
          }
          // Right AI paddle collision
          if (st.bx >= w - 32 && st.bx <= w - 18 && Math.abs(st.by - st.aiY) <= padH / 2 + 6 && st.vx > 0) {
            st.bx = w - 33;
            const rel = (st.by - st.aiY) / (padH / 2);
            st.vx = -Math.min(430, Math.abs(st.vx) * 1.05);
            st.vy = rel * 240;
          }

          if (st.bx < 0) {
            st.aiScore += 1;
            if (st.aiScore >= 5) {
              st.status = 'lose';
            } else {
              st.bx = w / 2;
              st.by = h / 2;
              st.vx = 235;
              st.vy = (Math.random() - 0.5) * 180;
              st.serveWait = 0.55;
            }
            setPongHud({ pScore: st.pScore, aiScore: st.aiScore, status: st.status });
          } else if (st.bx > w) {
            st.pScore += 1;
            if (st.pScore >= 5) {
              st.status = 'win';
              if (!st.rewarded) {
                st.rewarded = true;
                onAwardMoney(1);
              }
            } else {
              st.bx = w / 2;
              st.by = h / 2;
              st.vx = -235;
              st.vy = (Math.random() - 0.5) * 180;
              st.serveWait = 0.55;
            }
            setPongHud({ pScore: st.pScore, aiScore: st.aiScore, status: st.status });
          }
        }
      }

      const canvas = pongCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#060c1d';
          ctx.fillRect(0, 0, w, h);

          ctx.setLineDash([8, 8]);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(w / 2, 0);
          ctx.lineTo(w / 2, h);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(18, st.pY - padH / 2, 12, padH);
          ctx.fillStyle = '#f43f5e';
          ctx.fillRect(w - 30, st.aiY - padH / 2, 12, padH);

          ctx.fillStyle = 'rgba(250, 204, 21, 0.3)';
          ctx.beginPath();
          ctx.arc(st.bx, st.by, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(st.bx, st.by, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onAwardMoney, screen]);

  // ==================== Game 6 Loop: Brick Breaker ====================
  useEffect(() => {
    if (screen !== 'bricks') return;
    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = bricksStateRef.current;
      const held = heldButtonsRef.current;
      const ls = leftStickRef.current;
      const w = 560;
      const h = 280;
      const paddleW = 92;

      if (st.status === 'playing') {
        const moveX = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0) + (Math.abs(ls.x) > 0.15 ? ls.x : 0);
        st.paddleX = Math.max(paddleW / 2 + 8, Math.min(w - paddleW / 2 - 8, st.paddleX + moveX * 360 * dt));

        if (!st.launched) {
          st.bx = st.paddleX;
          st.by = 244;
        } else {
          st.bx += st.vx * dt;
          st.by += st.vy * dt;

          if (st.bx <= 7) {
            st.bx = 7;
            st.vx = Math.abs(st.vx);
          } else if (st.bx >= w - 7) {
            st.bx = w - 7;
            st.vx = -Math.abs(st.vx);
          }
          if (st.by <= 7) {
            st.by = 7;
            st.vy = Math.abs(st.vy);
          }

          if (st.by >= 250 && st.by <= 264 && Math.abs(st.bx - st.paddleX) <= paddleW / 2 + 7 && st.vy > 0) {
            const hitOff = (st.bx - st.paddleX) / (paddleW / 2);
            st.vx = hitOff * 270;
            st.vy = -Math.max(200, Math.abs(st.vy) * 1.02);
          }

          for (const b of st.bricks) {
            if (!b.alive) continue;
            if (st.bx + 6 >= b.x && st.bx - 6 <= b.x + b.w && st.by + 6 >= b.y && st.by - 6 <= b.y + b.h) {
              b.alive = false;
              st.destroyed += 1;
              st.vy = -st.vy;
              break;
            }
          }

          if (st.destroyed >= st.bricks.length) {
            st.status = 'win';
            if (!st.rewarded) {
              st.rewarded = true;
              onAwardMoney(1);
            }
          } else if (st.by > h + 10) {
            st.lives -= 1;
            if (st.lives <= 0) {
              st.lives = 0;
              st.status = 'lose';
            } else {
              st.launched = false;
              st.bx = st.paddleX;
              st.by = 244;
              st.vx = 195 * (Math.random() < 0.5 ? 1 : -1);
              st.vy = -235;
            }
          }
        }
      }

      const canvas = bricksCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#070b1a';
          ctx.fillRect(0, 0, w, h);

          for (const b of st.bricks) {
            if (!b.alive) continue;
            ctx.fillStyle = b.color;
            ctx.fillRect(b.x, b.y, b.w, b.h);
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.fillRect(b.x + 2, b.y + 2, b.w - 4, 4);
          }

          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(st.paddleX - paddleW / 2, 254, paddleW, 11);

          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.arc(st.bx, st.by, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      hudAcc += dt;
      if (hudAcc > 0.08 || st.status !== 'playing') {
        hudAcc = 0;
        setBricksHud({
          lives: st.lives,
          destroyed: st.destroyed,
          total: st.bricks.length,
          launched: st.launched,
          status: st.status,
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onAwardMoney, screen]);

  // ==================== Game 7 Loop: Space Jet Shooter ====================
  useEffect(() => {
    if (screen !== 'jet') return;
    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = jetStateRef.current;
      const held = heldButtonsRef.current;
      const ls = leftStickRef.current;
      const w = 560;
      const h = 280;

      for (const star of st.stars) {
        star.x -= star.s * dt;
        if (star.x < 0) star.x = w;
      }

      if (st.status === 'playing') {
        const mx = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0) + (Math.abs(ls.x) > 0.15 ? ls.x : 0);
        const my = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0) + (Math.abs(ls.y) > 0.15 ? ls.y : 0);
        st.px = Math.max(24, Math.min(w - 40, st.px + mx * 245 * dt));
        st.py = Math.max(22, Math.min(h - 22, st.py + my * 225 * dt));

        st.invuln = Math.max(0, st.invuln - dt);
        st.fireCd = Math.max(0, st.fireCd - dt);
        if ((held.has('cross') || held.has('r2')) && st.fireCd <= 0) {
          st.fireCd = 0.14;
          st.bullets.push({ x: st.px + 18, y: st.py - 5, vx: 470 });
          st.bullets.push({ x: st.px + 18, y: st.py + 5, vx: 470 });
        }

        st.spawnCd -= dt;
        if (st.spawnCd <= 0) {
          st.spawnCd = Math.max(0.32, 0.85 - st.kills * 0.012);
          const isMeteor = Math.random() < 0.35;
          st.enemies.push({
            id: st.nextId++,
            x: w + 24,
            y: 26 + Math.random() * (h - 52),
            vx: isMeteor ? -(130 + Math.random() * 65) : -(95 + Math.random() * 55),
            vy: isMeteor ? (Math.random() - 0.5) * 35 : 0,
            hp: isMeteor ? 2 : 1,
            kind: isMeteor ? 'meteor' : 'ufo',
            phase: Math.random() * Math.PI * 2,
            shootCd: 1.1 + Math.random() * 1.4,
          });
        }

        st.bullets.forEach((b) => {
          b.x += b.vx * dt;
        });
        st.bullets = st.bullets.filter((b) => b.x < w + 20);

        for (const e of st.enemies) {
          e.x += e.vx * dt;
          e.phase += dt * 3.8;
          e.y += (e.kind === 'ufo' ? Math.sin(e.phase) * 55 : e.vy) * dt;
          e.y = Math.max(18, Math.min(h - 18, e.y));
          if (e.kind === 'ufo') {
            e.shootCd -= dt;
            if (e.shootCd <= 0 && e.x < w - 30) {
              e.shootCd = 1.9 + Math.random() * 1.1;
              st.enemyShots.push({ x: e.x - 14, y: e.y, vx: -220, vy: 0 });
            }
          }
        }

        for (const b of st.bullets) {
          for (const e of st.enemies) {
            if (e.hp > 0 && Math.hypot(b.x - e.x, b.y - e.y) < 18) {
              b.x = w + 100;
              e.hp -= 1;
              if (e.hp <= 0) {
                st.kills += 1;
                if (st.kills % 10 === 0) {
                  st.cashEarned += 1;
                  onAwardMoney(1);
                }
              }
            }
          }
        }
        st.enemies = st.enemies.filter((e) => e.hp > 0 && e.x > -30);

        st.enemyShots.forEach((s) => {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
        });
        st.enemyShots = st.enemyShots.filter((s) => s.x > -15);

        if (st.invuln <= 0) {
          const hitEnemy = st.enemies.some((e) => Math.hypot(e.x - st.px, e.y - st.py) < 20);
          const hitShot = st.enemyShots.some((s) => Math.hypot(s.x - st.px, s.y - st.py) < 14);
          if (hitEnemy || hitShot) {
            st.hp -= 1;
            st.invuln = 1.05;
            if (st.hp <= 0) {
              st.hp = 0;
              st.status = 'over';
            }
          }
        }
      }

      const canvas = jetCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#040615';
          ctx.fillRect(0, 0, w, h);

          ctx.fillStyle = '#cbd5e1';
          for (const s of st.stars) {
            ctx.fillRect(s.x, s.y, 2, 2);
          }

          // Bullets
          ctx.fillStyle = '#38bdf8';
          for (const b of st.bullets) {
            ctx.fillRect(b.x - 6, b.y - 1.5, 12, 3);
          }

          // Enemy shots
          ctx.fillStyle = '#f43f5e';
          for (const s of st.enemyShots) {
            ctx.beginPath();
            ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
            ctx.fill();
          }

          // Enemies
          for (const e of st.enemies) {
            if (e.kind === 'meteor') {
              ctx.fillStyle = '#94a3b8';
              ctx.beginPath();
              ctx.arc(e.x, e.y, 13, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#64748b';
              ctx.beginPath();
              ctx.arc(e.x - 4, e.y - 3, 4, 0, Math.PI * 2);
              ctx.fill();
            } else {
              ctx.fillStyle = '#ef4444';
              ctx.beginPath();
              ctx.moveTo(e.x - 16, e.y);
              ctx.lineTo(e.x + 12, e.y - 11);
              ctx.lineTo(e.x + 6, e.y);
              ctx.lineTo(e.x + 12, e.y + 11);
              ctx.closePath();
              ctx.fill();
            }
          }

          // Player Fighter Jet
          if (st.invuln <= 0 || Math.floor(now / 90) % 2 === 0) {
            ctx.fillStyle = '#3b82f6';
            ctx.beginPath();
            ctx.moveTo(st.px + 20, st.py);
            ctx.lineTo(st.px - 14, st.py - 12);
            ctx.lineTo(st.px - 8, st.py);
            ctx.lineTo(st.px - 14, st.py + 12);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#67e8f9';
            ctx.fillRect(st.px - 2, st.py - 3, 10, 6);
            ctx.fillStyle = '#f97316';
            ctx.fillRect(st.px - 18, st.py - 2.5, 7 + Math.random() * 5, 5);
          }
        }
      }

      hudAcc += dt;
      if (hudAcc > 0.08 || st.status !== 'playing') {
        hudAcc = 0;
        setJetHud({ hp: st.hp, kills: st.kills, cashEarned: st.cashEarned, status: st.status });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onAwardMoney, screen]);

  // ==================== DualShock 4 Draggable Analog Stick ====================
  const renderAnalogStick = (label: 'L' | 'R', pos: { x: number; y: number }, isLeft: boolean) => {
    const updateStick = (clientX: number, clientY: number, el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.36;
      let dx = (clientX - cx) / maxR;
      let dy = (clientY - cy) / maxR;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      if (isLeft) {
        leftStickRef.current = { x: dx, y: dy };
        setLeftStickUi({ x: dx, y: dy });
      } else {
        rightStickRef.current = { x: dx, y: dy };
        setRightStickUi({ x: dx, y: dy });
      }
    };
    const clearStick = () => {
      if (isLeft) {
        leftStickRef.current = { x: 0, y: 0 };
        setLeftStickUi({ x: 0, y: 0 });
      } else {
        rightStickRef.current = { x: 0, y: 0 };
        setRightStickUi({ x: 0, y: 0 });
      }
    };

    return (
      <div
        onPointerDown={(e) => {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore synthetic pointer capture failure
          }
          updateStick(e.clientX, e.clientY, e.currentTarget);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 0 && e.pointerType === 'mouse') return;
          updateStick(e.clientX, e.clientY, e.currentTarget);
        }}
        onPointerUp={clearStick}
        onPointerCancel={clearStick}
        className="relative w-full h-full rounded-full bg-slate-950 border-2 border-slate-700 shadow-inner touch-none select-none flex items-center justify-center cursor-grab active:cursor-grabbing"
      >
        <div className="w-[72%] h-[72%] rounded-full border border-slate-800 bg-slate-900/70" />
        <div
          style={{ transform: `translate(${pos.x * 13}px, ${pos.y * 13}px)` }}
          className="absolute w-[64%] h-[64%] rounded-full bg-gradient-to-b from-slate-600 to-slate-800 border-2 border-slate-400/60 shadow-lg flex items-center justify-center text-[9px] sm:text-[10px] font-black text-slate-200 pointer-events-none"
        >
          {label}3
        </div>
      </div>
    );
  };

  const btnBind = (id: Ps4ButtonId) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture failure
      }
      pressPs4Button(id);
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      releasePs4Button(id);
    },
    onPointerCancel: () => releasePs4Button(id),
  });

  const gamesList = [
    {
      id: 'xo' as const,
      title: isRtl ? 'إكس أو ضد AI' : 'XO vs AI',
      sub: isRtl ? 'فوز = +$1' : 'Win = +$1',
      icon: Grid3X3,
      accent: 'from-sky-600 to-indigo-700 border-sky-400',
    },
    {
      id: 'alien' as const,
      title: isRtl ? 'حرب الفضائيين 3D' : '3D Alien War',
      sub: isRtl ? 'كل 3 قتلى = +$1' : '3 Kills = +$1',
      icon: Crosshair,
      accent: 'from-emerald-600 to-teal-800 border-emerald-400',
    },
    {
      id: 'race' as const,
      title: isRtl ? 'سباق 6 سيارات' : '6-Car Racing',
      sub: isRtl ? 'أول = +$1' : '1st = +$1',
      icon: Flag,
      accent: 'from-rose-600 to-amber-700 border-amber-400',
    },
    {
      id: 'snake' as const,
      title: isRtl ? 'سنيك النيون' : 'Neon Snake',
      sub: isRtl ? 'كل 5 نقاط = +$1' : '5 Orbs = +$1',
      icon: Zap,
      accent: 'from-lime-600 to-emerald-800 border-lime-400',
    },
    {
      id: 'pong' as const,
      title: isRtl ? 'تنس البلازما' : 'Cyber Pong',
      sub: isRtl ? 'أول إلى 5 = +$1' : 'First to 5 = +$1',
      icon: Sparkles,
      accent: 'from-cyan-600 to-blue-800 border-cyan-400',
    },
    {
      id: 'bricks' as const,
      title: isRtl ? 'محطم الطوب' : 'Brick Breaker',
      sub: isRtl ? 'تكسير الكل = +$1' : 'Clear All = +$1',
      icon: Layers,
      accent: 'from-orange-600 to-red-800 border-orange-400',
    },
    {
      id: 'jet' as const,
      title: isRtl ? 'حرب الطائرات' : 'Space Jet',
      sub: isRtl ? 'كل 10 طائرات = +$1' : '10 Kills = +$1',
      icon: Rocket,
      accent: 'from-indigo-600 to-violet-800 border-indigo-400',
    },
    {
      id: 'memory' as const,
      title: isRtl ? 'ذاكرة PS4' : 'PS4 Memory',
      sub: isRtl ? '5 جولات = +$1' : 'Round 5 = +$1',
      icon: Brain,
      accent: 'from-fuchsia-600 to-pink-800 border-pink-400',
    },
  ];

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-40 bg-slate-950/95 flex flex-col items-center justify-between p-2 sm:p-3 overflow-y-auto select-none"
    >
      {/* ================= TOP HALF: PLAYSTATION 5 4K TV SCREEN ================= */}
      <div className="w-full max-w-4xl flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-blue-500/40 shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-white truncate">
                {isRtl ? 'بلاي ستيشن 5 · يد PS4' : 'PlayStation 5 · DualShock 4'}
              </div>
              <div className="text-[10px] text-blue-300 truncate">
                {screen === 'hub'
                  ? isRtl
                    ? 'اختر لعبة واضغط ✕ للبدء'
                    : 'Choose a game and press ✕'
                  : isRtl
                    ? 'اضغط زر PS للعودة لقائمة الألعاب'
                    : 'Press PS button for Game Menu'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/50 text-emerald-300 text-xs sm:text-sm font-black tabular-nums">
              ${money.toLocaleString()}
            </div>
            <button
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isRtl ? 'خروج' : 'Exit PS5'}</span>
            </button>
          </div>
        </div>

        {/* TV Display Bezel */}
        <div className="rounded-2xl p-1.5 bg-slate-900 border-2 border-slate-700 shadow-[0_18px_45px_rgba(37,99,235,0.28)]">
          <div className="relative rounded-xl overflow-hidden bg-[#060b18] min-h-[245px] sm:min-h-[285px] flex flex-col justify-between">
            {/* PS5 HUB MENU (8 PLAYABLE GAMES) */}
            {screen === 'hub' && (
              <div className="p-3 sm:p-4 flex flex-col justify-between h-full gap-2.5 bg-gradient-to-br from-[#071330] via-[#0c1d45] to-[#050814]">
                <div className="flex items-center justify-between flex-wrap gap-1.5">
                  <div>
                    <div className="text-[10px] font-black tracking-widest text-blue-400 uppercase">PS5 ARCADE OS · 8 GAMES</div>
                    <h2 className="text-base sm:text-xl font-black text-white">
                      {isRtl ? 'اختر لعبتك على الشاشة' : 'Select Your PS5 Game'}
                    </h2>
                  </div>
                  <div className="text-[11px] font-bold text-slate-300 bg-slate-900/80 border border-slate-700 px-2.5 py-1 rounded-lg">
                    {isRtl ? 'التحكم بيد بلاي ستيشن 4 بالأسفل' : 'Play with DualShock 4 below'}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {gamesList.map((g, idx) => {
                    const Icon = g.icon;
                    const selected = hubIdx === idx;
                    return (
                      <button
                        key={g.id}
                        onClick={() => {
                          setHubIdx(idx);
                          launchGame(g.id);
                        }}
                        className={`p-2.5 rounded-xl bg-gradient-to-br ${g.accent} border-2 text-start cursor-pointer transition-transform ${
                          selected ? 'scale-[1.03] ring-2 ring-white shadow-xl' : 'opacity-85 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <Icon className="w-5 h-5 text-white" />
                          {selected && (
                            <span className="px-1.5 py-0.5 rounded bg-white text-slate-950 text-[9px] font-black">
                              ✕ {isRtl ? 'ابدأ' : 'PLAY'}
                            </span>
                          )}
                        </div>
                        <div className="text-xs sm:text-sm font-black text-white leading-tight truncate">{g.title}</div>
                        <div className="text-[10px] font-bold text-white/90 mt-0.5 truncate">{g.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* GAME 1: XO VS AI */}
            {screen === 'xo' && (
              <div className="p-3 sm:p-5 flex flex-col items-center justify-between gap-3 bg-gradient-to-b from-[#081229] to-[#040712]">
                <div className="w-full flex items-center justify-between text-xs font-bold">
                  <div className="text-sky-300 font-black">
                    {isRtl ? 'إكس أو ضد الذكاء الاصطناعي (الفوز = +$1)' : 'XO vs AI (Win = +$1)'}
                  </div>
                  <div className="flex items-center gap-3 tabular-nums text-slate-300">
                    <span className="text-emerald-400">{isRtl ? 'فوز' : 'W'}: {xoStats.wins}</span>
                    <span className="text-rose-400">{isRtl ? 'خسارة' : 'L'}: {xoStats.losses}</span>
                    <span className="text-amber-300">{isRtl ? 'تعادل' : 'D'}: {xoStats.draws}</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
                  {xoBoard.map((cell, idx) => {
                    const isCursor = xoCursor === idx && !xoResult.winner;
                    const isWinCell = xoResult.line?.includes(idx);
                    return (
                      <button
                        key={idx}
                        onClick={() => {
                          setXoCursor(idx);
                          handleXoPlace(idx);
                        }}
                        className={`w-16 h-16 sm:w-20 sm:h-20 rounded-xl border-2 flex items-center justify-center text-3xl sm:text-4xl font-black cursor-pointer transition-all ${
                          isWinCell
                            ? 'bg-emerald-500/30 border-emerald-400 scale-105'
                            : isCursor
                              ? 'bg-blue-600/35 border-sky-300 ring-2 ring-sky-400'
                              : 'bg-slate-900/90 border-slate-700 hover:border-slate-500'
                        } ${cell === 'X' ? 'text-sky-400' : 'text-rose-400'}`}
                      >
                        {cell}
                      </button>
                    );
                  })}
                </div>

                <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
                  {xoResult.winner ? (
                    <div
                      className={`px-3 py-1.5 rounded-lg font-black ${
                        xoResult.winner === 'X'
                          ? 'bg-emerald-500 text-slate-950'
                          : xoResult.winner === 'O'
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-400 text-slate-950'
                      }`}
                    >
                      {xoResult.winner === 'X'
                        ? isRtl
                          ? 'فزت على الذكاء الاصطناعي! +$1'
                          : 'You Beat the AI! +$1'
                        : xoResult.winner === 'O'
                          ? isRtl
                            ? 'فاز الذكاء الاصطناعي! حاول مجدداً'
                            : 'AI Won! Try Again'
                          : isRtl
                            ? 'تعادل! جولة جديدة'
                            : 'Draw! Play Again'}
                    </div>
                  ) : (
                    <div className="text-slate-300 font-bold">
                      {xoAiThinking
                        ? isRtl
                          ? 'الذكاء الاصطناعي يفكر...'
                          : 'AI is thinking...'
                        : isRtl
                          ? 'حرّك بالأسهم ثم اضغط ✕ للعب'
                          : 'Move with D-Pad, press ✕ to place X'}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      onClick={resetXo}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>△ {isRtl ? 'جديد' : 'Reset'}</span>
                    </button>
                    <button
                      onClick={() => setScreen('hub')}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
                    >
                      ○ {isRtl ? 'القائمة' : 'Menu'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* GAME 2: 3D ALIEN WAR WITH FREE 360° YAW + VERTICAL PITCH CAMERA */}
            {screen === 'alien' && (
              <div className="relative w-full h-[265px] sm:h-[295px]">
                <canvas
                  ref={alienCanvasRef}
                  width={560}
                  height={280}
                  onPointerDown={(e) => {
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // Ignore
                    }
                    alienLookDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
                  }}
                  onPointerMove={(e) => {
                    if (!alienLookDragRef.current.active) return;
                    const dx = e.clientX - alienLookDragRef.current.lastX;
                    const dy = e.clientY - alienLookDragRef.current.lastY;
                    alienLookDragRef.current.lastX = e.clientX;
                    alienLookDragRef.current.lastY = e.clientY;
                    const st = alienStateRef.current;
                    if (st.status === 'playing') {
                      st.yaw += dx * 0.0085;
                      st.pitch = Math.max(-0.65, Math.min(0.65, st.pitch - dy * 0.0065));
                    }
                  }}
                  onPointerUp={() => {
                    alienLookDragRef.current.active = false;
                  }}
                  onPointerCancel={() => {
                    alienLookDragRef.current.active = false;
                  }}
                  className="w-full h-full block bg-[#050816] touch-none cursor-crosshair"
                />

                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="flex items-center gap-2 bg-slate-950/85 border border-slate-700 px-2.5 py-1 rounded-lg text-[11px] font-black tabular-nums">
                    <span className="text-rose-400">HP {alienHud.hp}</span>
                    <span className="text-slate-500">|</span>
                    <span className="text-sky-300">
                      {alienHud.reloading ? (isRtl ? 'تعبئة...' : 'RELOAD') : `${alienHud.ammo}/12`}
                    </span>
                  </div>

                  {alienHud.behindDanger && alienHud.status === 'playing' && (
                    <div className="px-2 py-0.5 rounded bg-rose-600/90 text-white text-[10px] font-black">
                      {isRtl ? '⚠ فضائي خلفك!' : '⚠ ALIEN BEHIND!'}
                    </div>
                  )}

                  <div className="flex items-center gap-2 bg-slate-950/85 border border-emerald-500/50 px-2.5 py-1 rounded-lg text-[11px] font-black tabular-nums">
                    <span className="text-amber-300">
                      {isRtl ? 'القتلى' : 'Kills'}: {alienHud.kills}
                    </span>
                    <span className="text-slate-500">|</span>
                    <span className="text-emerald-400">+${alienHud.lootCash}</span>
                  </div>
                </div>

                {alienHud.status === 'playing' && (
                  <>
                    <div className="absolute bottom-2 right-2 px-2 py-1 rounded bg-slate-950/75 text-[9px] text-sky-200 font-bold pointer-events-none">
                      {isRtl ? 'اسحب الشاشة أو R3 لتحريك الكاميرا 360° وفوق/تحت' : 'Drag screen or R3 to look 360° & up/down'}
                    </div>
                    <button
                      onClick={extractAlienRun}
                      className="absolute bottom-2 left-2 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black shadow-lg cursor-pointer"
                    >
                      ○ / L2 {isRtl ? `انسحاب (+$${alienHud.lootCash})` : `Withdraw (+$${alienHud.lootCash})`}
                    </button>
                  </>
                )}

                {alienHud.status !== 'playing' && (
                  <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-4 text-center">
                    <div
                      className={`text-xl font-black mb-1 ${
                        alienHud.status === 'extracted' ? 'text-emerald-400' : 'text-rose-500'
                      }`}
                    >
                      {alienHud.status === 'extracted'
                        ? isRtl
                          ? `تم الانسحاب بنجاح! +$${alienHud.rewardedCash}`
                          : `Extracted Safely! +$${alienHud.rewardedCash}`
                        : isRtl
                          ? 'لقد متّ وخسرت كل الأرباح!'
                          : 'You Died! All Run Loot Lost!'}
                    </div>
                    <p className="text-xs text-slate-300 mb-3 tabular-nums">
                      {isRtl
                        ? `الفضائيون المقتولون: ${alienHud.kills}`
                        : `Aliens Eliminated: ${alienHud.kills}`}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={resetAlienGame}
                        className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-black cursor-pointer"
                      >
                        ✕ {isRtl ? 'لعب مجدداً' : 'Play Again'}
                      </button>
                      <button
                        onClick={() => setScreen('hub')}
                        className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
                      >
                        ○ {isRtl ? 'القائمة' : 'Menu'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* GAME 3: 6-CAR RACING */}
            {screen === 'race' && (
              <div className="relative w-full h-[265px] sm:h-[295px]">
                <canvas
                  ref={raceCanvasRef}
                  width={560}
                  height={280}
                  className="w-full h-full block bg-[#090d24]"
                />
                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="flex items-center gap-2 bg-slate-950/85 border border-amber-400/50 px-2.5 py-1 rounded-lg text-[11px] font-black tabular-nums">
                    <span className="text-amber-300">
                      {isRtl ? `المركز ${raceHud.rank}/7` : `POS ${raceHud.rank}/7`}
                    </span>
                    <span className="text-slate-500">|</span>
                    <span className="text-sky-300">{raceHud.progress}%</span>
                  </div>
                  <div className="flex items-center gap-2 bg-slate-950/85 border border-slate-700 px-2.5 py-1 rounded-lg text-[11px] font-black tabular-nums">
                    <span className="text-white">{raceHud.speedKmh} KM/H</span>
                    <span className="text-slate-500">|</span>
                    <span className="text-cyan-400">N2O {raceHud.nitro}%</span>
                  </div>
                </div>

                {raceHud.countdown > 0 && raceHud.status === 'playing' && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="px-5 py-2 rounded-xl bg-slate-950/85 border-2 border-amber-400 text-3xl font-black text-amber-300 tabular-nums">
                      {Math.ceil(raceHud.countdown)}
                    </div>
                  </div>
                )}

                {raceHud.status === 'finished' && (
                  <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-4 text-center">
                    <Trophy
                      className={`w-10 h-10 mb-2 ${
                        raceHud.finalRank === 1 ? 'text-amber-400' : 'text-slate-400'
                      }`}
                    />
                    <div
                      className={`text-xl font-black mb-1 ${
                        raceHud.finalRank === 1 ? 'text-emerald-400' : 'text-white'
                      }`}
                    >
                      {raceHud.finalRank === 1
                        ? isRtl
                          ? 'المركز الأول! ربحت +$1'
                          : '1st Place! Won +$1'
                        : isRtl
                          ? `المركز #${raceHud.finalRank} من 7 — المركز الأول فقط يربح $1`
                          : `Finished #${raceHud.finalRank} / 7 — 1st Place wins $1`}
                    </div>
                    <div className="flex items-center gap-2 mt-3">
                      <button
                        onClick={resetRaceGame}
                        className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
                      >
                        ✕ {isRtl ? 'سباق جديد' : 'Race Again'}
                      </button>
                      <button
                        onClick={() => setScreen('hub')}
                        className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
                      >
                        ○ {isRtl ? 'القائمة' : 'Menu'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {/* GAME 4: NEON SNAKE */}
            {screen === 'snake' && (
              <div className="relative w-full h-[265px] sm:h-[295px]">
                <canvas ref={snakeCanvasRef} width={560} height={280} className="w-full h-full block bg-[#040a16]" />
                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-lime-400/50 text-lime-300 text-[11px] font-black tabular-nums">
                    {isRtl ? `النقاط: ${snakeHud.eaten} (كل 5 = +$1)` : `Orbs: ${snakeHud.eaten} (5 = +$1)`}
                  </div>
                  <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-emerald-500/50 text-emerald-400 text-[11px] font-black tabular-nums">
                    +${snakeHud.cashEarned}
                  </div>
                </div>
                {snakeHud.status === 'over' && (
                  <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-4 text-center">
                    <div className="text-xl font-black text-rose-400 mb-1">
                      {isRtl ? 'انتهت اللعبة!' : 'Game Over!'}
                    </div>
                    <p className="text-xs text-slate-300 mb-3 tabular-nums">
                      {isRtl ? `أكلت ${snakeHud.eaten} نقطة · الأرباح +$${snakeHud.cashEarned}` : `Orbs: ${snakeHud.eaten} · Earned +$${snakeHud.cashEarned}`}
                    </p>
                    <div className="flex items-center gap-2">
                      <button onClick={resetSnakeGame} className="px-4 py-2 rounded-lg bg-lime-500 hover:bg-lime-400 text-slate-950 text-xs font-black cursor-pointer">
                        ✕ {isRtl ? 'إعادة' : 'Play Again'}
                      </button>
                      <button onClick={() => setScreen('hub')} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer">
                        ○ {isRtl ? 'القائمة' : 'Menu'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* GAME 5: CYBER PONG 1V1 */}
            {screen === 'pong' && (
              <div className="relative w-full h-[265px] sm:h-[295px]">
                <canvas ref={pongCanvasRef} width={560} height={280} className="w-full h-full block bg-[#060c1d]" />
                <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-4 px-4 py-1 rounded-lg bg-slate-950/85 border border-cyan-400/50 text-sm font-black tabular-nums pointer-events-none">
                  <span className="text-sky-400">{isRtl ? 'أنت' : 'YOU'} {pongHud.pScore}</span>
                  <span className="text-slate-500">-</span>
                  <span className="text-rose-400">{pongHud.aiScore} AI</span>
                </div>
                {pongHud.status !== 'playing' && (
                  <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-4 text-center">
                    <Trophy className={`w-10 h-10 mb-2 ${pongHud.status === 'win' ? 'text-amber-400' : 'text-slate-400'}`} />
                    <div className={`text-xl font-black mb-2 ${pongHud.status === 'win' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {pongHud.status === 'win'
                        ? isRtl
                          ? 'فزت في التنس! +$1'
                          : 'You Won Pong! +$1'
                        : isRtl
                          ? 'فاز الذكاء الاصطناعي!'
                          : 'AI Won the Match!'}
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={resetPongGame} className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black cursor-pointer">
                        ✕ {isRtl ? 'مباراة جديدة' : 'Rematch'}
                      </button>
                      <button onClick={() => setScreen('hub')} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer">
                        ○ {isRtl ? 'القائمة' : 'Menu'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* GAME 6: BRICK BREAKER */}
            {screen === 'bricks' && (
              <div className="relative w-full h-[265px] sm:h-[295px]">
                <canvas ref={bricksCanvasRef} width={560} height={280} className="w-full h-full block bg-[#070b1a]" />
                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-orange-400/50 text-orange-300 text-[11px] font-black tabular-nums">
                    {isRtl ? `الطوب: ${bricksHud.destroyed}/${bricksHud.total}` : `Bricks: ${bricksHud.destroyed}/${bricksHud.total}`}
                  </div>
                  {!bricksHud.launched && bricksHud.status === 'playing' && (
                    <div className="px-2.5 py-1 rounded bg-sky-500 text-slate-950 text-[11px] font-black">
                      {isRtl ? 'اضغط ✕ لإطلاق الكرة' : 'Press ✕ to Launch'}
                    </div>
                  )}
                  <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-rose-500/50 text-rose-300 text-[11px] font-black tabular-nums">
                    {isRtl ? `المحاولات: ${bricksHud.lives}` : `Lives: ${bricksHud.lives}`}
                  </div>
                </div>
                {bricksHud.status !== 'playing' && (
                  <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-4 text-center">
                    <div className={`text-xl font-black mb-2 ${bricksHud.status === 'win' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {bricksHud.status === 'win'
                        ? isRtl
                          ? 'حطمت جميع الطوب! +$1'
                          : 'All Bricks Cleared! +$1'
                        : isRtl
                          ? 'خسرت كل المحاولات!'
                          : 'Out of Lives!'}
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={resetBricksGame} className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-black cursor-pointer">
                        ✕ {isRtl ? 'لعب مجدداً' : 'Play Again'}
                      </button>
                      <button onClick={() => setScreen('hub')} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer">
                        ○ {isRtl ? 'القائمة' : 'Menu'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* GAME 7: SPACE JET SHOOTER */}
            {screen === 'jet' && (
              <div className="relative w-full h-[265px] sm:h-[295px]">
                <canvas ref={jetCanvasRef} width={560} height={280} className="w-full h-full block bg-[#040615]" />
                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-rose-400/50 text-rose-300 text-[11px] font-black tabular-nums">
                    {isRtl ? `الدرع: ${jetHud.hp}/3` : `Shield: ${jetHud.hp}/3`}
                  </div>
                  <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-indigo-400/50 text-indigo-200 text-[11px] font-black tabular-nums">
                    {isRtl ? `الأعداء: ${jetHud.kills} · +$${jetHud.cashEarned}` : `Kills: ${jetHud.kills} · +$${jetHud.cashEarned}`}
                  </div>
                </div>
                {jetHud.status === 'over' && (
                  <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-4 text-center">
                    <div className="text-xl font-black text-rose-400 mb-1">
                      {isRtl ? 'تحطمت الطائرة!' : 'Jet Destroyed!'}
                    </div>
                    <p className="text-xs text-slate-300 mb-3 tabular-nums">
                      {isRtl ? `دمرت ${jetHud.kills} عدو · الأرباح +$${jetHud.cashEarned}` : `Enemies: ${jetHud.kills} · Earned +$${jetHud.cashEarned}`}
                    </p>
                    <div className="flex items-center gap-2">
                      <button onClick={resetJetGame} className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-black cursor-pointer">
                        ✕ {isRtl ? 'إقلاع مجدداً' : 'Fly Again'}
                      </button>
                      <button onClick={() => setScreen('hub')} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer">
                        ○ {isRtl ? 'القائمة' : 'Menu'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* GAME 8: PS4 SIMON SYMBOLS MEMORY */}
            {screen === 'memory' && (
              <div className="p-3 sm:p-5 h-[265px] sm:h-[295px] flex flex-col items-center justify-between bg-gradient-to-b from-[#160a2e] to-[#060919]">
                <div className="w-full flex items-center justify-between text-xs font-black">
                  <div className="text-pink-300">
                    {isRtl ? `ذاكرة أزرار PS4 · الجولة ${memoryState.round}` : `PS4 Memory · Round ${memoryState.round}`}
                  </div>
                  <div className="text-emerald-400 tabular-nums">+${memoryState.cashEarned}</div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      { id: 'triangle', label: '△', cls: 'border-emerald-400 text-emerald-300 bg-emerald-500/15', lit: 'bg-emerald-400 text-slate-950 scale-105 shadow-[0_0_24px_rgba(52,211,153,0.9)]' },
                      { id: 'circle', label: '○', cls: 'border-rose-400 text-rose-300 bg-rose-500/15', lit: 'bg-rose-400 text-slate-950 scale-105 shadow-[0_0_24px_rgba(251,113,133,0.9)]' },
                      { id: 'square', label: '□', cls: 'border-pink-400 text-pink-300 bg-pink-500/15', lit: 'bg-pink-400 text-slate-950 scale-105 shadow-[0_0_24px_rgba(244,114,182,0.9)]' },
                      { id: 'cross', label: '✕', cls: 'border-sky-400 text-sky-300 bg-sky-500/15', lit: 'bg-sky-400 text-slate-950 scale-105 shadow-[0_0_24px_rgba(56,189,248,0.9)]' },
                    ] as const
                  ).map((p) => {
                    const isLit = memoryState.litPad === p.id;
                    return (
                      <button
                        key={p.id}
                        onClick={() => handleMemoryPress(p.id)}
                        className={`w-20 h-16 sm:w-24 sm:h-[72px] rounded-xl border-2 text-2xl sm:text-3xl font-black transition-all cursor-pointer ${
                          isLit ? p.lit : p.cls
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div className="w-full flex items-center justify-between text-xs font-bold">
                  <div className={memoryState.phase === 'over' ? 'text-rose-400 font-black' : 'text-slate-200'}>
                    {memoryState.phase === 'showing'
                      ? isRtl
                        ? 'راقب التسلسل على الشاشة...'
                        : 'Watch the sequence...'
                      : memoryState.phase === 'input'
                        ? isRtl
                          ? `دورك! كرر الرموز (${memoryState.stepIdx}/${memoryState.sequence.length})`
                          : `Your turn! (${memoryState.stepIdx}/${memoryState.sequence.length})`
                        : isRtl
                          ? 'خطأ! اضغط ✕ للإعادة'
                          : 'Wrong button! Press ✕ to Retry'}
                  </div>
                  <div className="flex items-center gap-2">
                    {memoryState.phase === 'over' && (
                      <button onClick={resetMemoryGame} className="px-2.5 py-1 rounded bg-pink-500 text-slate-950 font-black cursor-pointer">
                        ✕ {isRtl ? 'إعادة' : 'Retry'}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        clearMemoryTimers();
                        setScreen('hub');
                      }}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer"
                    >
                      OP {isRtl ? 'القائمة' : 'Menu'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ================= BOTTOM HALF: TRUE SCULPTED PLAYSTATION 4 CONTROLLER IN HANDS ================= */}
      <div dir="ltr" className="w-full max-w-[600px] mt-1.5 flex flex-col items-center">
        <div className="mb-1 text-[10px] sm:text-[11px] font-bold text-slate-300 text-center">
          {screen === 'hub'
            ? isRtl
              ? 'الأسهم للاختيار · ✕ بدء اللعبة · ○ خروج'
              : 'D-Pad Select · ✕ Launch Game · ○ Exit'
            : screen === 'xo'
              ? isRtl
                ? 'الأسهم حركة · ✕ وضع X · △ إعادة · ○ القائمة'
                : 'D-Pad Move · ✕ Place X · △ Reset · ○ Menu'
              : screen === 'alien'
                ? isRtl
                  ? 'L3/أسهم حركة · R3 أو سحب الشاشة كاميرا 360° وفوق/تحت · R2/✕ مسدس · □ تعبئة · ○/L2 انسحاب'
                  : 'L3/D-Pad Move · R3 or Drag Look 360° & Up/Down · R2/✕ Shoot · □ Reload · ○/L2 Withdraw'
                : screen === 'race'
                  ? isRtl
                    ? 'R2/✕ بنزين · L2/□ فرامل · L3/◀▶ توجيه · △ نيترو · ○ القائمة'
                    : 'R2/✕ Gas · L2/□ Brake · L3/◀▶ Steer · △ Nitro · ○ Menu'
                  : screen === 'snake'
                    ? isRtl
                      ? 'الأسهم/L3 توجيه الثعبان · ✕ تسريع · ○ القائمة'
                      : 'D-Pad/L3 Steer · Hold ✕ Boost · ○ Menu'
                    : screen === 'pong'
                      ? isRtl
                        ? '▲ ▼ أو L3 لتحريك المضرب · ○ القائمة'
                        : '▲ ▼ or L3 Move Paddle · ○ Menu'
                      : screen === 'bricks'
                        ? isRtl
                          ? '◀ ▶ أو L3 تحريك اللوح · ✕ إطلاق الكرة · ○ القائمة'
                          : '◀ ▶ or L3 Move Paddle · ✕ Launch · ○ Menu'
                        : screen === 'jet'
                          ? isRtl
                            ? 'الأسهم/L3 طيران · ✕/R2 إطلاق ليزر · ○ القائمة'
                            : 'D-Pad/L3 Fly · Hold ✕/R2 Fire Laser · ○ Menu'
                          : isRtl
                            ? 'اضغط △ ○ ✕ □ بنفس التسلسل · OPTIONS/PS للقائمة'
                            : 'Press △ ○ ✕ □ in order · OPTIONS/PS for Menu'}
        </div>

        {/* PlayStation DualShock 4 Ergonomic Controller Silhouette Container */}
        <div className="relative w-full max-w-[540px] aspect-[540/320] mx-auto">
          {/* Authentic Curved PlayStation DualShock 4 Controller Body + Hand Grips SVG */}
          <svg
            viewBox="0 0 540 320"
            className="absolute inset-0 w-full h-full pointer-events-none drop-shadow-[0_18px_35px_rgba(0,0,0,0.85)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="ds4BodyGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2c3545" />
                <stop offset="45%" stopColor="#171d29" />
                <stop offset="100%" stopColor="#0b0f17" />
              </linearGradient>
              <linearGradient id="ds4GripGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1e2636" />
                <stop offset="100%" stopColor="#090d14" />
              </linearGradient>
              <linearGradient id="handSkinGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#dba982" />
                <stop offset="100%" stopColor="#b97f57" />
              </linearGradient>
            </defs>

            {/* Left & Right Holding Hands Wrapping the Ergonomic Controller Horns */}
            <path
              d="M 16 196 C 2 220, 6 266, 26 292 C 42 312, 72 312, 92 288 C 72 260, 56 226, 52 192 Z"
              fill="url(#handSkinGrad)"
              stroke="#8c5a37"
              strokeWidth="2.5"
            />
            <path
              d="M 524 196 C 538 220, 534 266, 514 292 C 498 312, 468 312, 448 288 C 468 260, 484 226, 488 192 Z"
              fill="url(#handSkinGrad)"
              stroke="#8c5a37"
              strokeWidth="2.5"
            />

            {/* Main PlayStation DualShock 4 Sculpted Chassis Silhouette */}
            <path
              d="M 110 46
                 C 145 36, 178 44, 196 46
                 L 344 46
                 C 362 44, 395 36, 430 46
                 C 476 58, 502 98, 508 152
                 C 514 206, 504 268, 472 292
                 C 450 308, 424 296, 404 260
                 C 386 226, 376 218, 354 220
                 C 332 222, 318 206, 304 202
                 L 236 202
                 C 222 206, 208 222, 186 220
                 C 164 218, 154 226, 136 260
                 C 116 296, 90 308, 68 292
                 C 36 268, 26 206, 32 152
                 C 38 98, 64 58, 110 46 Z"
              fill="url(#ds4BodyGrad)"
              stroke="#475569"
              strokeWidth="2.8"
            />

            {/* Contoured Left & Right Handle Seam Shading */}
            <path
              d="M 74 176 C 56 218, 56 266, 76 288 C 94 300, 114 282, 132 246 C 142 224, 146 206, 136 186 Z"
              fill="url(#ds4GripGrad)"
              opacity="0.7"
            />
            <path
              d="M 466 176 C 484 218, 484 266, 464 288 C 446 300, 426 282, 408 246 C 398 224, 394 206, 404 186 Z"
              fill="url(#ds4GripGrad)"
              opacity="0.7"
            />

            {/* Left D-Pad Bay Circle & Right Face-Buttons Bay Circle */}
            <circle cx="118" cy="126" r="54" fill="#111722" stroke="#334155" strokeWidth="2.2" />
            <circle cx="422" cy="126" r="54" fill="#111722" stroke="#334155" strokeWidth="2.2" />

            {/* Dual Analog Stick Bridge Pods */}
            <circle cx="192" cy="192" r="37" fill="#0f1520" stroke="#334155" strokeWidth="2" />
            <circle cx="348" cy="192" r="37" fill="#0f1520" stroke="#334155" strokeWidth="2" />

            {/* Iconic Top Blue Light Bar Strip */}
            <rect x="208" y="45" width="124" height="6" rx="3" fill="#3b82f6" />
          </svg>

          {/* ===== L2 / L1 Curved Left Shoulders ===== */}
          <button
            {...btnBind('l2')}
            style={{ left: '16.5%', top: '2.5%', width: '10.5%', height: '10.5%' }}
            className={`absolute rounded-t-xl rounded-b-md border font-black text-[10px] sm:text-xs cursor-pointer touch-none ${
              activeButtons.l2
                ? 'bg-sky-500 text-slate-950 border-sky-200 translate-y-0.5'
                : 'bg-slate-950 text-slate-200 border-slate-600 hover:bg-slate-800'
            }`}
          >
            L2
          </button>
          <button
            {...btnBind('l1')}
            style={{ left: '28%', top: '4%', width: '10%', height: '9.5%' }}
            className={`absolute rounded-lg border font-black text-[10px] sm:text-xs cursor-pointer touch-none ${
              activeButtons.l1
                ? 'bg-sky-500 text-slate-950 border-sky-200 translate-y-0.5'
                : 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
            }`}
          >
            L1
          </button>

          {/* ===== R1 / R2 Curved Right Shoulders ===== */}
          <button
            {...btnBind('r1')}
            style={{ right: '28%', top: '4%', width: '10%', height: '9.5%' }}
            className={`absolute rounded-lg border font-black text-[10px] sm:text-xs cursor-pointer touch-none ${
              activeButtons.r1
                ? 'bg-sky-500 text-slate-950 border-sky-200 translate-y-0.5'
                : 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
            }`}
          >
            R1
          </button>
          <button
            {...btnBind('r2')}
            style={{ right: '16.5%', top: '2.5%', width: '10.5%', height: '10.5%' }}
            className={`absolute rounded-t-xl rounded-b-md border font-black text-[10px] sm:text-xs cursor-pointer touch-none ${
              activeButtons.r2
                ? 'bg-sky-500 text-slate-950 border-sky-200 translate-y-0.5'
                : 'bg-slate-950 text-slate-200 border-slate-600 hover:bg-slate-800'
            }`}
          >
            R2
          </button>

          {/* ===== SHARE + PS4 TOUCHPAD + OPTIONS ===== */}
          <button
            {...btnBind('share')}
            style={{ left: '34.5%', top: '20.5%', width: '5%', height: '11.5%' }}
            className={`absolute rounded-full border text-[7px] sm:text-[8px] font-black leading-none cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.share
                ? 'bg-sky-500 text-slate-950 border-sky-200'
                : 'bg-slate-900 text-slate-300 border-slate-600 hover:text-white'
            }`}
            title="SHARE"
          >
            SH
          </button>

          <button
            {...btnBind('touchpad')}
            style={{ left: '41%', top: '18.5%', width: '18%', height: '22%' }}
            className={`absolute rounded-lg border-2 flex flex-col items-center justify-between p-1 cursor-pointer touch-none ${
              activeButtons.touchpad
                ? 'bg-slate-700 border-sky-400'
                : 'bg-slate-950/95 border-slate-600 hover:border-slate-400'
            }`}
          >
            <div className="w-full h-1 rounded-full bg-blue-400/90" />
            <span className="text-[7px] sm:text-[8px] font-bold text-slate-400">TOUCHPAD</span>
            <span />
          </button>

          <button
            {...btnBind('options')}
            style={{ right: '34.5%', top: '20.5%', width: '5%', height: '11.5%' }}
            className={`absolute rounded-full border text-[7px] sm:text-[8px] font-black leading-none cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.options
                ? 'bg-sky-500 text-slate-950 border-sky-200'
                : 'bg-slate-900 text-slate-300 border-slate-600 hover:text-white'
            }`}
            title="OPTIONS"
          >
            OP
          </button>

          {/* ===== LEFT D-PAD BAY (▲ ▼ ◀ ▶) ===== */}
          <button
            {...btnBind('up')}
            style={{ left: '18.6%', top: '24%', width: '6.5%', height: '10.8%' }}
            className={`absolute rounded-t-md border font-black text-xs cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.up
                ? 'bg-sky-500 text-slate-950 border-sky-200'
                : 'bg-slate-900 text-slate-200 border-slate-600 hover:bg-slate-800'
            }`}
          >
            ▲
          </button>
          <button
            {...btnBind('down')}
            style={{ left: '18.6%', top: '44%', width: '6.5%', height: '10.8%' }}
            className={`absolute rounded-b-md border font-black text-xs cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.down
                ? 'bg-sky-500 text-slate-950 border-sky-200'
                : 'bg-slate-900 text-slate-200 border-slate-600 hover:bg-slate-800'
            }`}
          >
            ▼
          </button>
          <button
            {...btnBind('left')}
            style={{ left: '12.2%', top: '34.4%', width: '6.5%', height: '10%' }}
            className={`absolute rounded-l-md border font-black text-xs cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.left
                ? 'bg-sky-500 text-slate-950 border-sky-200'
                : 'bg-slate-900 text-slate-200 border-slate-600 hover:bg-slate-800'
            }`}
          >
            ◀
          </button>
          <button
            {...btnBind('right')}
            style={{ left: '25%', top: '34.4%', width: '6.5%', height: '10%' }}
            className={`absolute rounded-r-md border font-black text-xs cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.right
                ? 'bg-sky-500 text-slate-950 border-sky-200'
                : 'bg-slate-900 text-slate-200 border-slate-600 hover:bg-slate-800'
            }`}
          >
            ▶
          </button>

          {/* ===== RIGHT PLAYSTATION FACE BUTTONS BAY (△ ○ ✕ □) ===== */}
          <button
            {...btnBind('triangle')}
            style={{ right: '18.5%', top: '23.5%', width: '6.7%', height: '11.2%' }}
            className={`absolute rounded-full border-2 font-black text-xs sm:text-sm cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.triangle
                ? 'bg-emerald-500 text-slate-950 border-emerald-200 scale-95'
                : 'bg-slate-950 text-emerald-400 border-emerald-500/70 hover:bg-emerald-500/20'
            }`}
          >
            △
          </button>
          <button
            {...btnBind('cross')}
            style={{ right: '18.5%', top: '44%', width: '6.7%', height: '11.2%' }}
            className={`absolute rounded-full border-2 font-black text-xs sm:text-sm cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.cross
                ? 'bg-sky-500 text-slate-950 border-sky-200 scale-95'
                : 'bg-slate-950 text-sky-400 border-sky-500/70 hover:bg-sky-500/20'
            }`}
          >
            ✕
          </button>
          <button
            {...btnBind('square')}
            style={{ right: '25%', top: '33.8%', width: '6.7%', height: '11.2%' }}
            className={`absolute rounded-full border-2 font-black text-xs sm:text-sm cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.square
                ? 'bg-pink-500 text-slate-950 border-pink-200 scale-95'
                : 'bg-slate-950 text-pink-400 border-pink-500/70 hover:bg-pink-500/20'
            }`}
          >
            □
          </button>
          <button
            {...btnBind('circle')}
            style={{ right: '12%', top: '33.8%', width: '6.7%', height: '11.2%' }}
            className={`absolute rounded-full border-2 font-black text-xs sm:text-sm cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.circle
                ? 'bg-rose-500 text-white border-rose-200 scale-95'
                : 'bg-slate-950 text-rose-400 border-rose-500/70 hover:bg-rose-500/20'
            }`}
          >
            ○
          </button>

          {/* ===== LEFT ANALOG STICK (L3) + PS BUTTON + RIGHT ANALOG STICK (R3) ===== */}
          <div style={{ left: '29.2%', top: '49%', width: '12.5%', height: '21.5%' }} className="absolute">
            {renderAnalogStick('L', leftStickUi, true)}
          </div>

          <button
            {...btnBind('ps')}
            style={{ left: '46.5%', top: '49%', width: '7%', height: '11.5%' }}
            title="PS Home Menu"
            className={`absolute rounded-full border-2 font-black text-[9px] sm:text-[10px] cursor-pointer touch-none flex items-center justify-center ${
              activeButtons.ps
                ? 'bg-blue-500 text-white border-sky-200'
                : 'bg-slate-950 text-blue-400 border-blue-500/80 hover:bg-blue-600/30'
            }`}
          >
            PS
          </button>

          <div style={{ right: '29.2%', top: '49%', width: '12.5%', height: '21.5%' }} className="absolute">
            {renderAnalogStick('R', rightStickUi, false)}
          </div>
        </div>
      </div>
    </div>
  );
};
