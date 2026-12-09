import * as THREE from 'three';
import {
  ColliderBox,
  Language,
  ShooterHudState,
  ShooterMapId,
  ShooterPlayerStats,
  WeaponId,
} from '../types';
import { WEAPON_CATALOG } from './weaponSystem';

export const SHOOTER_WIN_KILLS = 15;
export const SHOOTER_ARENA_CX = 2600;
export const SHOOTER_ARENA_Y = 120;
export const SHOOTER_ARENA_CZ = 0;
export const SHOOTER_ARENA_HALF = 22;

const SHOOTER_POINTS_STORAGE_KEY = 'cityworld_shooter_points_v1';

export interface ShooterWeaponStage {
  tier: number; // 0..5
  id: WeaponId;
  name: string;
  cooldown: number;
  damage: number;
  headshotMult: number;
  range: number;
  magSize: number; // 0 for melee
  reloadSec: number;
  pellets: number;
  spreadRad: number;
  isMelee: boolean;
  isExplosive: boolean;
}

/**
 * Exact 6 real CityWorld weapons from WEAPON_CATALOG ordered strictly weakest -> strongest.
 */
export const SHOOTER_WEAPON_LADDER: readonly ShooterWeaponStage[] = [
  {
    tier: 0,
    id: 'fists',
    name: WEAPON_CATALOG.fists.name,
    cooldown: 0.36,
    damage: 34,
    headshotMult: 1.35,
    range: 2.85,
    magSize: 0,
    reloadSec: 0,
    pellets: 1,
    spreadRad: 0,
    isMelee: true,
    isExplosive: false,
  },
  {
    tier: 1,
    id: 'pistol',
    name: WEAPON_CATALOG.pistol.name,
    cooldown: 0.28,
    damage: 38,
    headshotMult: 1.45,
    range: 68,
    magSize: 12,
    reloadSec: 0.95,
    pellets: 1,
    spreadRad: 0.004,
    isMelee: false,
    isExplosive: false,
  },
  {
    tier: 2,
    id: 'smg',
    name: WEAPON_CATALOG.smg.name,
    cooldown: 0.115,
    damage: 22,
    headshotMult: 1.45,
    range: 56,
    magSize: 28,
    reloadSec: 1.2,
    pellets: 1,
    spreadRad: 0.015,
    isMelee: false,
    isExplosive: false,
  },
  {
    tier: 3,
    id: 'shotgun',
    name: WEAPON_CATALOG.shotgun.name,
    cooldown: 0.72,
    damage: 18,
    headshotMult: 1.3,
    range: 32,
    magSize: 6,
    reloadSec: 1.4,
    pellets: 7,
    spreadRad: 0.055,
    isMelee: false,
    isExplosive: false,
  },
  {
    tier: 4,
    id: 'rifle',
    name: WEAPON_CATALOG.rifle.name,
    cooldown: 0.145,
    damage: 33,
    headshotMult: 1.45,
    range: 86,
    magSize: 30,
    reloadSec: 1.35,
    pellets: 1,
    spreadRad: 0.007,
    isMelee: false,
    isExplosive: false,
  },
  {
    tier: 5,
    id: 'rpg',
    name: WEAPON_CATALOG.rpg.name,
    cooldown: 1.15,
    damage: 145,
    headshotMult: 1.0,
    range: 110,
    magSize: 1,
    reloadSec: 1.65,
    pellets: 1,
    spreadRad: 0,
    isMelee: false,
    isExplosive: true,
  },
];

export const SHOOTER_MAPS_ORDER: readonly ShooterMapId[] = [
  'dockyard',
  'outpost',
  'cyber',
  'foundry',
  'rooftop',
];

export const SHOOTER_MAP_ACCENTS: Record<ShooterMapId, { primary: string; timeHours: number }> = {
  dockyard: { primary: '#f59e0b', timeHours: 13.5 },
  outpost: { primary: '#fb923c', timeHours: 14.5 },
  cyber: { primary: '#22d3ee', timeHours: 22.0 },
  foundry: { primary: '#f43f5e', timeHours: 17.2 },
  rooftop: { primary: '#38bdf8', timeHours: 12.2 },
};

export interface ShooterObstacle {
  box: ColliderBox;
  rayMinY: number;
  rayMaxY: number;
}

export interface ShooterSpawnPoint {
  x: number;
  z: number;
  heading: number;
}

interface ActiveRocket {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ownerIdx: number;
  age: number;
  maxAge: number;
}

interface TracerSegment {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

export interface ShooterPlayerRuntime {
  kills: number;
  deaths: number;
  weaponTier: number;
  ammoInMag: number;
  magSize: number;
  reloadTimer: number;
  reloadTotal: number;
  hitmarkerTimer: number;
  damageFlashTimer: number;
  spawnProtectTimer: number;
  rewardEarned: number;
}

export function loadShooterBalances(): [number, number, number, number] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [0, 0, 0, 0];
    const raw = window.localStorage.getItem(SHOOTER_POINTS_STORAGE_KEY);
    if (!raw) return [0, 0, 0, 0];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [0, 0, 0, 0];
    return [
      Math.max(0, Number(parsed[0]) || 0),
      Math.max(0, Number(parsed[1]) || 0),
      Math.max(0, Number(parsed[2]) || 0),
      Math.max(0, Number(parsed[3]) || 0),
    ];
  } catch {
    return [0, 0, 0, 0];
  }
}

export function saveShooterBalances(balances: [number, number, number, number]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SHOOTER_POINTS_STORAGE_KEY, JSON.stringify(balances));
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function computeShooterRewardForRank(rank: number, playerCount: number): number {
  if (rank === 1) return 250;
  if (rank === 2) return 100;
  if (rank === 3 && playerCount >= 3) return 50;
  if (rank === 4 && playerCount >= 4) return 25;
  return 0;
}

/**
 * Exact 3D Slab AABB ray intersection against [minX..maxX] x [rayMinY..rayMaxY] x [minZ..maxZ].
 * Returns nearest hit distance t in [0, maxDist] or Infinity if no intersection.
 */
export function raycastObstacles(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  obstacles: ShooterObstacle[]
): number {
  let closest = Infinity;
  const invX = Math.abs(dx) > 1e-7 ? 1 / dx : 1e9;
  const invY = Math.abs(dy) > 1e-7 ? 1 / dy : 1e9;
  const invZ = Math.abs(dz) > 1e-7 ? 1 / dz : 1e9;

  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    const b = ob.box;

    const tx1 = (b.minX - ox) * invX;
    const tx2 = (b.maxX - ox) * invX;
    let tmin = Math.min(tx1, tx2);
    let tmax = Math.max(tx1, tx2);

    const ty1 = (ob.rayMinY - oy) * invY;
    const ty2 = (ob.rayMaxY - oy) * invY;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));

    const tz1 = (b.minZ - oz) * invZ;
    const tz2 = (b.maxZ - oz) * invZ;
    tmin = Math.max(tmin, Math.min(tz1, tz2));
    tmax = Math.min(tmax, Math.max(tz1, tz2));

    if (tmax >= Math.max(0, tmin) && tmin <= maxDist && tmin < closest) {
      closest = Math.max(0, tmin);
    }
  }
  return closest;
}

/**
 * Exact manual ray vs upright player cylinder-AABB [footY .. footY + 1.82].
 * No auto-aim or cone expansion: radius strictly hugs the character mesh (~0.42m).
 */
export function raycastPlayerHitbox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  px: number,
  py: number,
  pz: number
): { dist: number; headshot: boolean } | null {
  const halfR = 0.42;
  const minX = px - halfR;
  const maxX = px + halfR;
  const minY = py;
  const maxY = py + 1.82;
  const minZ = pz - halfR;
  const maxZ = pz + halfR;

  const invX = Math.abs(dx) > 1e-7 ? 1 / dx : 1e9;
  const invY = Math.abs(dy) > 1e-7 ? 1 / dy : 1e9;
  const invZ = Math.abs(dz) > 1e-7 ? 1 / dz : 1e9;

  const tx1 = (minX - ox) * invX;
  const tx2 = (maxX - ox) * invX;
  let tmin = Math.min(tx1, tx2);
  let tmax = Math.max(tx1, tx2);

  const ty1 = (minY - oy) * invY;
  const ty2 = (maxY - oy) * invY;
  tmin = Math.max(tmin, Math.min(ty1, ty2));
  tmax = Math.min(tmax, Math.max(ty1, ty2));

  const tz1 = (minZ - oz) * invZ;
  const tz2 = (maxZ - oz) * invZ;
  tmin = Math.max(tmin, Math.min(tz1, tz2));
  tmax = Math.min(tmax, Math.max(tz1, tz2));

  if (tmax < Math.max(0, tmin) || tmin > maxDist) return null;
  const hitT = Math.max(0, tmin);
  const hitY = oy + dy * hitT;
  return {
    dist: hitT,
    headshot: hitY >= py + 1.44,
  };
}

export class ShooterGunManager {
  public active = false;
  public lobbyOpen = false;
  public wheelOpen = false;
  public wheelSpinTarget: ShooterMapId = 'dockyard';
  public selectedCount: 2 | 3 | 4 = 2;
  public mapId: ShooterMapId = 'dockyard';
  public finished = false;
  public winnerIndex: number | null = null;
  public rewardsGranted = false;

  public balances: [number, number, number, number] = loadShooterBalances();
  public playerRuntime: ShooterPlayerRuntime[] = [];

  public obstacles: ShooterObstacle[] = [];
  public colliders: ColliderBox[] = [];
  public spawns: ShooterSpawnPoint[] = [];

  private scene: THREE.Scene;
  private arenaGroup: THREE.Group | null = null;
  private arenaDisposables: Array<{ dispose: () => void }> = [];
  private rockets: ActiveRocket[] = [];
  private tracers: TracerSegment[] = [];

  private tracerGeo = new THREE.BoxGeometry(0.045, 0.045, 1.35);
  private tracerMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  private rocketBodyGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.48, 8).rotateX(Math.PI / 2);
  private rocketHeadGeo = new THREE.ConeGeometry(0.08, 0.2, 8).rotateX(Math.PI / 2);
  private rocketFlameGeo = new THREE.ConeGeometry(0.09, 0.34, 8).rotateX(-Math.PI / 2);
  private rocketBodyMat = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.45 });
  private rocketHeadMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 });
  private rocketFlameMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  private sharedMuzzleMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  private _tmpLook = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public initPlayersForMatch(count: 2 | 3 | 4): void {
    const startStage = SHOOTER_WEAPON_LADDER[0];
    this.playerRuntime = Array.from({ length: count }, () => ({
      kills: 0,
      deaths: 0,
      weaponTier: 0,
      ammoInMag: startStage.magSize,
      magSize: startStage.magSize,
      reloadTimer: 0,
      reloadTotal: 0,
      hitmarkerTimer: 0,
      damageFlashTimer: 0,
      spawnProtectTimer: 1.15,
      rewardEarned: 0,
    }));
    this.finished = false;
    this.winnerIndex = null;
    this.rewardsGranted = false;
  }

  public loadMap(mapId: ShooterMapId): void {
    this.disposeArena();
    this.mapId = mapId;

    const grp = new THREE.Group();
    grp.position.set(SHOOTER_ARENA_CX, SHOOTER_ARENA_Y, SHOOTER_ARENA_CZ);
    this.arenaGroup = grp;
    this.obstacles = [];
    this.colliders = [];
    this.spawns = [];

    const mats: THREE.Material[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const regMat = <T extends THREE.Material>(m: T): T => {
      mats.push(m);
      return m;
    };
    const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geos.push(g);
      return g;
    };

    const addBox = (
      lx: number,
      ly: number,
      lz: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      solid = true,
      castShadow = true
    ) => {
      const mesh = new THREE.Mesh(regGeo(new THREE.BoxGeometry(w, h, d)), mat);
      mesh.position.set(lx, ly + h * 0.5, lz);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      grp.add(mesh);

      if (solid) {
        const wx = SHOOTER_ARENA_CX + lx;
        const wz = SHOOTER_ARENA_CZ + lz;
        const box: ColliderBox = {
          minX: wx - w * 0.5,
          maxX: wx + w * 0.5,
          minZ: wz - d * 0.5,
          maxZ: wz + d * 0.5,
          minY: SHOOTER_ARENA_Y - 1,
          // Keep walking/jumping collision taller so jumping into waist crates never snags feet inside
          maxY: SHOOTER_ARENA_Y + Math.max(h, 4.5),
        };
        this.colliders.push(box);
        this.obstacles.push({
          box,
          rayMinY: SHOOTER_ARENA_Y + ly,
          rayMaxY: SHOOTER_ARENA_Y + ly + h,
        });
      }
      return mesh;
    };

    const addCyl = (
      lx: number,
      ly: number,
      lz: number,
      radius: number,
      h: number,
      mat: THREE.Material,
      solid = true
    ) => {
      const mesh = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(radius, radius, h, 14)), mat);
      mesh.position.set(lx, ly + h * 0.5, lz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grp.add(mesh);
      if (solid) {
        const wx = SHOOTER_ARENA_CX + lx;
        const wz = SHOOTER_ARENA_CZ + lz;
        const box: ColliderBox = {
          minX: wx - radius,
          maxX: wx + radius,
          minZ: wz - radius,
          maxZ: wz + radius,
          minY: SHOOTER_ARENA_Y - 1,
          maxY: SHOOTER_ARENA_Y + Math.max(h, 4.5),
        };
        this.colliders.push(box);
        this.obstacles.push({
          box,
          rayMinY: SHOOTER_ARENA_Y + ly,
          rayMaxY: SHOOTER_ARENA_Y + ly + h,
        });
      }
      return mesh;
    };

    // Theme palettes per tactical arena
    const isCyber = mapId === 'cyber';
    const isOutpost = mapId === 'outpost';
    const isFoundry = mapId === 'foundry';
    const isRooftop = mapId === 'rooftop';

    const floorColor = isCyber
      ? 0x090d1a
      : isOutpost
        ? 0xc29b61
        : isFoundry
          ? 0x262626
          : isRooftop
            ? 0x334155
            : 0x3f4756;

    const wallColor = isCyber
      ? 0x111827
      : isOutpost
        ? 0xa17643
        : isFoundry
          ? 0x572620
          : isRooftop
            ? 0x475569
            : 0x1e293b;

    const floorMat = regMat(new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.86, metalness: isCyber ? 0.3 : 0.1 }));
    const wallMat = regMat(new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.78, metalness: 0.12 }));
    const trimMat = regMat(
      new THREE.MeshStandardMaterial({
        color: isCyber ? 0x22d3ee : isFoundry ? 0xf97316 : isRooftop ? 0xfacc15 : isOutpost ? 0xe7c68b : 0xf59e0b,
        emissive: isCyber ? 0x06b6d4 : isFoundry ? 0xea580c : 0x000000,
        emissiveIntensity: isCyber ? 1.15 : isFoundry ? 0.55 : 0,
        roughness: 0.4,
      })
    );

    // Solid Arena Floor Deck (thick platform slab so players never fall through)
    const deck = new THREE.Mesh(regGeo(new THREE.BoxGeometry(SHOOTER_ARENA_HALF * 2 + 4, 2.0, SHOOTER_ARENA_HALF * 2 + 4)), floorMat);
    deck.position.set(0, -1.0, 0);
    deck.receiveShadow = true;
    grp.add(deck);

    // 4 Enclosed Perimeter Walls
    const wallH = 5.4;
    const hBound = SHOOTER_ARENA_HALF + 0.6;
    addBox(0, 0, -hBound, SHOOTER_ARENA_HALF * 2 + 2.4, wallH, 1.2, wallMat, true, false);
    addBox(0, 0, hBound, SHOOTER_ARENA_HALF * 2 + 2.4, wallH, 1.2, wallMat, true, false);
    addBox(-hBound, 0, 0, 1.2, wallH, SHOOTER_ARENA_HALF * 2 + 2.4, wallMat, true, false);
    addBox(hBound, 0, 0, 1.2, wallH, SHOOTER_ARENA_HALF * 2 + 2.4, wallMat, true, false);

    // Perimeter accent trim band
    addBox(0, wallH - 0.5, -hBound + 0.65, SHOOTER_ARENA_HALF * 2, 0.25, 0.12, trimMat, false, false);
    addBox(0, wallH - 0.5, hBound - 0.65, SHOOTER_ARENA_HALF * 2, 0.25, 0.12, trimMat, false, false);
    addBox(-hBound + 0.65, wallH - 0.5, 0, 0.12, 0.25, SHOOTER_ARENA_HALF * 2, trimMat, false, false);
    addBox(hBound - 0.65, wallH - 0.5, 0, 0.12, 0.25, SHOOTER_ARENA_HALF * 2, trimMat, false, false);

    // Symmetric local arena lighting (keeps visibility super crisp on every viewport)
    const arenaHemi = new THREE.HemisphereLight(isCyber ? 0x38bdf8 : 0xffffff, 0x1e293b, isCyber ? 1.15 : 0.9);
    arenaHemi.position.set(0, 22, 0);
    const centerLight = new THREE.PointLight(isCyber ? 0x22d3ee : isFoundry ? 0xfb923c : 0xfff7ed, 2.2, 68, 1.4);
    centerLight.position.set(0, 14, 0);
    grp.add(arenaHemi, centerLight);

    // Map-specific tactical layouts & symmetric 8 spawn points
    if (mapId === 'dockyard') {
      const cRed = regMat(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55, metalness: 0.35 }));
      const cTeal = regMat(new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.55, metalness: 0.35 }));
      const cAmb = regMat(new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.55, metalness: 0.35 }));
      const woodMat = regMat(new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 }));

      // 4 diagonal shipping containers creating crisp 3-lane dockyard corridors
      addBox(-9.5, 0, -9.5, 6.4, 2.7, 2.6, cRed);
      addBox(9.5, 0, 9.5, 6.4, 2.7, 2.6, cTeal);
      addBox(-9.5, 0, 9.5, 2.6, 2.7, 6.4, cAmb);
      addBox(9.5, 0, -9.5, 2.6, 2.7, 6.4, cRed);

      // Mid-lane half-cover cargo crates (waist height 1.15m - shootable over!)
      addBox(-4.2, 0, 0, 2.0, 1.15, 2.0, woodMat);
      addBox(4.2, 0, 0, 2.0, 1.15, 2.0, woodMat);
      addBox(0, 0, -4.6, 2.4, 1.15, 1.6, woodMat);
      addBox(0, 0, 4.6, 2.4, 1.15, 1.6, woodMat);

      // Center steel crane pillar + corner barrels
      addBox(0, 0, 0, 2.2, 3.4, 2.2, cTeal);
      addCyl(-15.5, 0, 0, 0.7, 1.35, cAmb);
      addCyl(15.5, 0, 0, 0.7, 1.35, cAmb);
      addCyl(0, 0, -15.5, 0.7, 1.35, cRed);
      addCyl(0, 0, 15.5, 0.7, 1.35, cRed);

      // Hazard floor paint strips
      addBox(0, 0.01, 0, 32, 0.02, 0.35, trimMat, false, false);
      addBox(0, 0.01, 0, 0.35, 0.02, 32, trimMat, false, false);
    } else if (mapId === 'outpost') {
      const sandWall = regMat(new THREE.MeshStandardMaterial({ color: 0xd6b47e, roughness: 0.9 }));
      const mudWall = regMat(new THREE.MeshStandardMaterial({ color: 0x9c7248, roughness: 0.88 }));
      const bagMat = regMat(new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.92 }));

      // Central sandstone bastion arch
      addBox(-2.2, 0, 0, 1.1, 3.2, 3.8, sandWall);
      addBox(2.2, 0, 0, 1.1, 3.2, 3.8, sandWall);
      addBox(0, 3.2, 0, 5.5, 0.8, 3.8, mudWall, false);

      // Outer L-cover walls
      addBox(-11, 0, -7, 5.2, 2.5, 1.2, sandWall);
      addBox(-8.9, 0, -9.8, 1.2, 2.5, 4.4, sandWall);
      addBox(11, 0, 7, 5.2, 2.5, 1.2, sandWall);
      addBox(8.9, 0, 9.8, 1.2, 2.5, 4.4, sandWall);

      addBox(-11, 0, 9, 4.4, 2.5, 1.2, mudWall);
      addBox(11, 0, -9, 4.4, 2.5, 1.2, mudWall);

      // Low sandbag bunkers (1.1m tall)
      addBox(0, 0, -9.5, 4.6, 1.1, 1.1, bagMat);
      addBox(0, 0, 9.5, 4.6, 1.1, 1.1, bagMat);
      addBox(-9.2, 0, 0, 1.2, 1.1, 4.2, bagMat);
      addBox(9.2, 0, 0, 1.2, 1.1, 4.2, bagMat);
    } else if (mapId === 'cyber') {
      const monolithMat = regMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.75 }));
      const magentaMat = regMat(
        new THREE.MeshStandardMaterial({
          color: 0xe879f9,
          emissive: 0xc026d3,
          emissiveIntensity: 1.0,
          roughness: 0.25,
        })
      );
      const shieldMat = regMat(
        new THREE.MeshStandardMaterial({
          color: 0x0ea5e9,
          emissive: 0x0284c7,
          emissiveIntensity: 0.65,
          transparent: true,
          opacity: 0.68,
          roughness: 0.15,
        })
      );

      // Glowing floor grid cross
      for (let g = -16; g <= 16; g += 8) {
        addBox(g, 0.01, 0, 0.16, 0.02, SHOOTER_ARENA_HALF * 2, trimMat, false, false);
        addBox(0, 0.01, g, SHOOTER_ARENA_HALF * 2, 0.02, 0.16, g === 0 ? magentaMat : trimMat, false, false);
      }

      // Sleek cyber monolith pillars & diagonal hard-cover blocks
      addBox(0, 0, 0, 2.6, 3.8, 2.6, monolithMat);
      addBox(0, 3.85, 0, 2.7, 0.2, 2.7, magentaMat, false);

      addBox(-8.5, 0, -8.5, 3.4, 3.0, 3.4, monolithMat);
      addBox(8.5, 0, 8.5, 3.4, 3.0, 3.4, monolithMat);
      addBox(-8.5, 0, 8.5, 3.4, 3.0, 3.4, monolithMat);
      addBox(8.5, 0, -8.5, 3.4, 3.0, 3.4, monolithMat);

      // Neon tactical waist-high shields (1.15m)
      addBox(-4.6, 0, 0, 0.5, 1.15, 3.2, shieldMat);
      addBox(4.6, 0, 0, 0.5, 1.15, 3.2, shieldMat);
      addBox(0, 0, -5.2, 3.2, 1.15, 0.5, shieldMat);
      addBox(0, 0, 5.2, 3.2, 1.15, 0.5, shieldMat);
      addBox(-14.5, 0, 0, 1.2, 2.4, 4.0, monolithMat);
      addBox(14.5, 0, 0, 1.2, 2.4, 4.0, monolithMat);
    } else if (mapId === 'foundry') {
      const brickMat = regMat(new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.85 }));
      const ironMat = regMat(new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.42, metalness: 0.72 }));
      const glowMat = regMat(
        new THREE.MeshStandardMaterial({
          color: 0xfb923c,
          emissive: 0xf97316,
          emissiveIntensity: 1.35,
          roughness: 0.3,
        })
      );

      // Center furnace core pillar with glowing magma bands
      addCyl(0, 0, 0, 1.65, 3.9, ironMat);
      addCyl(0, 1.1, 0, 1.72, 0.35, glowMat, false);

      // 4 pressure tanks along diagonals
      addCyl(-10.5, 0, -10.5, 1.45, 3.2, ironMat);
      addCyl(10.5, 0, 10.5, 1.45, 3.2, ironMat);
      addCyl(-10.5, 0, 10.5, 1.45, 3.2, ironMat);
      addCyl(10.5, 0, -10.5, 1.45, 3.2, ironMat);

      // Brick hall divider walls + steel waist crates
      addBox(-6.5, 0, 0, 1.2, 2.6, 6.2, brickMat);
      addBox(6.5, 0, 0, 1.2, 2.6, 6.2, brickMat);
      addBox(0, 0, -11.5, 7.2, 2.6, 1.2, brickMat);
      addBox(0, 0, 11.5, 7.2, 2.6, 1.2, brickMat);

      addBox(-14, 0, -3.5, 2.2, 1.15, 2.2, ironMat);
      addBox(14, 0, 3.5, 2.2, 1.15, 2.2, ironMat);
      addBox(-3.5, 0, -6.2, 2.0, 1.15, 1.6, ironMat);
      addBox(3.5, 0, 6.2, 2.0, 1.15, 1.6, ironMat);
    } else {
      // Rooftop Helipad
      const padWhite = regMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 }));
      const hvacMat = regMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.45, metalness: 0.55 }));
      const crateMat = regMat(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.55, metalness: 0.2 }));

      // Painted H-pad in center
      addBox(-3.2, 0.01, 0, 1.0, 0.02, 7.5, trimMat, false, false);
      addBox(3.2, 0.01, 0, 1.0, 0.02, 7.5, trimMat, false, false);
      addBox(0, 0.01, 0, 6.4, 0.02, 1.1, trimMat, false, false);
      addBox(0, 0.01, -6.2, 13.5, 0.02, 0.4, padWhite, false, false);
      addBox(0, 0.01, 6.2, 13.5, 0.02, 0.4, padWhite, false, false);

      // 4 rooftop HVAC units symmetrically around landing pad
      addBox(-9.5, 0, -8.5, 4.2, 2.1, 3.2, hvacMat);
      addBox(9.5, 0, 8.5, 4.2, 2.1, 3.2, hvacMat);
      addBox(-9.5, 0, 8.5, 4.2, 2.1, 3.2, hvacMat);
      addBox(9.5, 0, -8.5, 4.2, 2.1, 3.2, hvacMat);

      // Low cargo cases on helipad perimeter for fast peek duels
      addBox(-5.2, 0, -2.5, 1.6, 1.1, 2.4, crateMat);
      addBox(5.2, 0, 2.5, 1.6, 1.1, 2.4, crateMat);
      addBox(0, 0, -14.0, 5.2, 2.3, 1.2, hvacMat);
      addBox(0, 0, 14.0, 5.2, 2.3, 1.2, hvacMat);
      addBox(-15.5, 0, 0, 1.4, 1.15, 4.8, crateMat);
      addBox(15.5, 0, 0, 1.4, 1.15, 4.8, crateMat);
    }

    // 8 balanced, open spawn points near corners/edges facing inward toward center
    const corners: Array<[number, number]> = [
      [-17.5, -17.5],
      [17.5, 17.5],
      [17.5, -17.5],
      [-17.5, 17.5],
      [0, -18.2],
      [0, 18.2],
      [-18.2, 0],
      [18.2, 0],
    ];
    for (const [lx, lz] of corners) {
      const wx = SHOOTER_ARENA_CX + lx;
      const wz = SHOOTER_ARENA_CZ + lz;
      const heading = Math.atan2(-lx, -lz);
      this.spawns.push({ x: wx, z: wz, heading });
    }

    this.arenaDisposables = [...mats, ...geos];
    this.scene.add(grp);
  }

  public pickSafeSpawn(
    occupiedPositions: Array<{ x: number; z: number }>,
    fallbackIndex: number
  ): ShooterSpawnPoint {
    if (this.spawns.length === 0) {
      return { x: SHOOTER_ARENA_CX, z: SHOOTER_ARENA_CZ, heading: 0 };
    }
    if (occupiedPositions.length === 0) {
      return this.spawns[fallbackIndex % this.spawns.length];
    }

    let bestSpawn = this.spawns[fallbackIndex % this.spawns.length];
    let bestMinDistSq = -1;

    for (let i = 0; i < this.spawns.length; i++) {
      const cand = this.spawns[(i + fallbackIndex) % this.spawns.length];
      let minDistSq = Infinity;
      for (let j = 0; j < occupiedPositions.length; j++) {
        const dx = cand.x - occupiedPositions[j].x;
        const dz = cand.z - occupiedPositions[j].z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDistSq) minDistSq = dSq;
      }
      if (minDistSq > bestMinDistSq) {
        bestMinDistSq = minDistSq;
        bestSpawn = cand;
      }
    }
    return bestSpawn;
  }

  public getWeaponStage(playerIdx: number): ShooterWeaponStage {
    const rt = this.playerRuntime[playerIdx];
    const tier = rt ? Math.max(0, Math.min(SHOOTER_WEAPON_LADDER.length - 1, rt.weaponTier)) : 0;
    return SHOOTER_WEAPON_LADDER[tier];
  }

  public triggerReload(playerIdx: number): boolean {
    const rt = this.playerRuntime[playerIdx];
    if (!rt) return false;
    const stage = this.getWeaponStage(playerIdx);
    if (stage.isMelee || stage.magSize <= 0) return false;
    if (rt.reloadTimer > 0 || rt.ammoInMag >= stage.magSize) return false;
    rt.reloadTotal = stage.reloadSec;
    rt.reloadTimer = stage.reloadSec;
    return true;
  }

  public spawnTracer(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number
  ): void {
    const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
    const mx = (ox + tx) * 0.5;
    const my = (oy + ty) * 0.5;
    const mz = (oz + tz) * 0.5;
    const len = Math.max(0.4, Math.hypot(tx - ox, ty - oy, tz - oz));
    mesh.position.set(mx, my, mz);
    mesh.scale.set(1, 1, len / 1.35);
    this._tmpLook.set(tx, ty, tz);
    mesh.lookAt(this._tmpLook);
    this.scene.add(mesh);
    this.tracers.push({ mesh, age: 0, maxAge: 0.085 });
  }

  public spawnRocket(
    ownerIdx: number,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number
  ): void {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(this.rocketBodyGeo, this.rocketBodyMat);
    const head = new THREE.Mesh(this.rocketHeadGeo, this.rocketHeadMat);
    head.position.z = 0.34;
    const flame = new THREE.Mesh(this.rocketFlameGeo, this.rocketFlameMat);
    flame.position.z = -0.34;
    mesh.add(body, head, flame);
    mesh.position.set(ox, oy, oz);
    this._tmpLook.set(ox + dx * 10, oy + dy * 10, oz + dz * 10);
    mesh.lookAt(this._tmpLook);
    this.scene.add(mesh);

    const speed = 36;
    this.rockets.push({
      mesh,
      x: ox,
      y: oy,
      z: oz,
      vx: dx * speed,
      vy: dy * speed,
      vz: dz * speed,
      ownerIdx,
      age: 0,
      maxAge: 3.4,
    });
  }

  public updateProjectiles(
    dt: number,
    targets: Array<{
      index: number;
      x: number;
      y: number;
      z: number;
      dead: boolean;
    }>,
    onRocketExplode: (
      ownerIdx: number,
      ex: number,
      ey: number,
      ez: number,
      directHitIdx: number | null
    ) => void
  ): void {
    for (let i = 0; i < this.playerRuntime.length; i++) {
      const rt = this.playerRuntime[i];
      if (rt.hitmarkerTimer > 0) rt.hitmarkerTimer = Math.max(0, rt.hitmarkerTimer - dt);
      if (rt.damageFlashTimer > 0) rt.damageFlashTimer = Math.max(0, rt.damageFlashTimer - dt);
      if (rt.spawnProtectTimer > 0) rt.spawnProtectTimer = Math.max(0, rt.spawnProtectTimer - dt);
      if (rt.reloadTimer > 0) {
        rt.reloadTimer = Math.max(0, rt.reloadTimer - dt);
        if (rt.reloadTimer === 0) {
          const stage = this.getWeaponStage(i);
          rt.ammoInMag = stage.magSize;
        }
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.age += dt;
      if (tr.age >= tr.maxAge) {
        this.scene.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }

    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      const stepDist = Math.hypot(r.vx * dt, r.vy * dt, r.vz * dt);
      const len = Math.max(1e-5, Math.hypot(r.vx, r.vy, r.vz));
      const dx = r.vx / len;
      const dy = r.vy / len;
      const dz = r.vz / len;

      const wallDist = raycastObstacles(r.x, r.y, r.z, dx, dy, dz, stepDist + 0.25, this.obstacles);
      let hitTargetDist = Infinity;
      let hitTargetIdx: number | null = null;
      for (let t = 0; t < targets.length; t++) {
        const tgt = targets[t];
        if (tgt.dead || tgt.index === r.ownerIdx) continue;
        const pHit = raycastPlayerHitbox(r.x, r.y, r.z, dx, dy, dz, stepDist + 0.25, tgt.x, tgt.y, tgt.z);
        if (pHit && pHit.dist < hitTargetDist) {
          hitTargetDist = pHit.dist;
          hitTargetIdx = tgt.index;
        }
      }

      const nextY = r.y + r.vy * dt;
      r.age += dt;
      const hitFloor = nextY <= SHOOTER_ARENA_Y + 0.08;
      const hitAnything = hitFloor || wallDist <= stepDist + 0.2 || hitTargetDist <= stepDist + 0.2 || r.age >= r.maxAge;

      if (hitAnything) {
        const travel = Math.min(stepDist, wallDist, hitTargetDist);
        const ex = r.x + dx * travel;
        const ey = Math.max(SHOOTER_ARENA_Y + 0.12, r.y + dy * travel);
        const ez = r.z + dz * travel;
        this.scene.remove(r.mesh);
        this.rockets.splice(i, 1);
        onRocketExplode(r.ownerIdx, ex, ey, ez, hitTargetDist <= wallDist ? hitTargetIdx : null);
        continue;
      }

      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      r.mesh.position.set(r.x, r.y, r.z);
    }
  }

  public recordKill(killerIdx: number, victimIdx: number): {
    upgradedWeapon: WeaponId | null;
    matchWon: boolean;
  } {
    const killer = this.playerRuntime[killerIdx];
    const victim = this.playerRuntime[victimIdx];
    if (!killer || !victim || this.finished) {
      return { upgradedWeapon: null, matchWon: false };
    }

    victim.deaths += 1;
    victim.reloadTimer = 0;

    if (killerIdx !== victimIdx) {
      killer.kills += 1;
      killer.hitmarkerTimer = 0.22;

      if (killer.kills >= SHOOTER_WIN_KILLS) {
        this.finished = true;
        this.winnerIndex = killerIdx;
        this.grantMatchRewards();
        return { upgradedWeapon: null, matchWon: true };
      }

      if (killer.weaponTier < SHOOTER_WEAPON_LADDER.length - 1) {
        killer.weaponTier += 1;
        const nextStage = SHOOTER_WEAPON_LADDER[killer.weaponTier];
        killer.magSize = nextStage.magSize;
        killer.ammoInMag = nextStage.magSize;
        killer.reloadTimer = 0;
        killer.reloadTotal = 0;
        return { upgradedWeapon: nextStage.id, matchWon: false };
      }
    }

    return { upgradedWeapon: null, matchWon: false };
  }

  private grantMatchRewards(): void {
    if (this.rewardsGranted) return;
    this.rewardsGranted = true;

    const count = this.playerRuntime.length;
    const sorted = this.playerRuntime
      .map((rt, idx) => ({ idx, kills: rt.kills, deaths: rt.deaths }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.idx - b.idx);

    for (let rankIdx = 0; rankIdx < sorted.length; rankIdx++) {
      const rank = rankIdx + 1;
      const reward = computeShooterRewardForRank(rank, count);
      const pIdx = sorted[rankIdx].idx;
      this.playerRuntime[pIdx].rewardEarned = reward;
      this.balances[pIdx] = (this.balances[pIdx] || 0) + reward;
    }
    saveShooterBalances(this.balances);
  }

  public getHudState(
    language: Language,
    slotStatsInput: Array<{
      index: number;
      tag: string;
      name: string;
      accentColor: string;
      dead: boolean;
      respawnInSec: number;
    }>
  ): ShooterHudState {
    const ranks = new Map<number, number>();
    const ordered = slotStatsInput
      .map((s) => {
        const rt = this.playerRuntime[s.index];
        return {
          idx: s.index,
          kills: rt?.kills ?? 0,
          deaths: rt?.deaths ?? 0,
        };
      })
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.idx - b.idx);

    ordered.forEach((o, pos) => ranks.set(o.idx, pos + 1));

    const standings: ShooterPlayerStats[] = slotStatsInput.map((s) => {
      const rt = this.playerRuntime[s.index];
      const stage = this.getWeaponStage(s.index);
      const wName =
        language === 'ar'
          ? stage.id === 'fists'
            ? 'بوكس / يد'
            : stage.id === 'pistol'
              ? 'مسدس CW-9'
              : stage.id === 'smg'
                ? 'رشاش Vortex'
                : stage.id === 'shotgun'
                  ? 'شوزن Striker'
                  : stage.id === 'rifle'
                    ? 'بندقية Titan AR'
                    : 'قاذف صواريخ RPG'
          : stage.name;
      return {
        index: s.index,
        tag: s.tag,
        name: s.name,
        accentColor: s.accentColor,
        kills: rt?.kills ?? 0,
        deaths: rt?.deaths ?? 0,
        rank: ranks.get(s.index) ?? s.index + 1,
        weaponTier: stage.tier,
        weaponId: stage.id,
        weaponName: wName,
        ammoInMag: rt?.ammoInMag ?? stage.magSize,
        magSize: stage.magSize,
        reloading: (rt?.reloadTimer ?? 0) > 0,
        reloadProgress:
          rt && rt.reloadTotal > 0 && rt.reloadTimer > 0
            ? Math.min(1, 1 - rt.reloadTimer / rt.reloadTotal)
            : 0,
        hitmarkerTimer: rt?.hitmarkerTimer ?? 0,
        damageFlashTimer: rt?.damageFlashTimer ?? 0,
        dead: s.dead,
        respawnInSec: s.respawnInSec,
        rewardEarned: rt?.rewardEarned ?? 0,
        shooterPoints: this.balances[s.index] ?? 0,
      };
    });

    return {
      active: this.active,
      lobbyOpen: this.lobbyOpen,
      wheelOpen: this.wheelOpen,
      wheelSpinTarget: this.wheelSpinTarget,
      selectedCount: this.selectedCount,
      mapId: this.mapId,
      targetKills: SHOOTER_WIN_KILLS,
      finished: this.finished,
      winnerIndex: this.winnerIndex,
      balances: [...this.balances] as [number, number, number, number],
      standings,
    };
  }

  public disposeArena(): void {
    for (const r of this.rockets) {
      this.scene.remove(r.mesh);
    }
    this.rockets = [];
    for (const tr of this.tracers) {
      this.scene.remove(tr.mesh);
    }
    this.tracers = [];
    if (this.arenaGroup) {
      this.scene.remove(this.arenaGroup);
      this.arenaGroup = null;
    }
    for (const d of this.arenaDisposables) {
      d.dispose();
    }
    this.arenaDisposables = [];
    this.obstacles = [];
    this.colliders = [];
    this.spawns = [];
  }

  public dispose(): void {
    this.disposeArena();
    this.tracerGeo.dispose();
    this.tracerMat.dispose();
    this.rocketBodyGeo.dispose();
    this.rocketHeadGeo.dispose();
    this.rocketFlameGeo.dispose();
    this.rocketBodyMat.dispose();
    this.rocketHeadMat.dispose();
    this.rocketFlameMat.dispose();
    this.sharedMuzzleMat.dispose();
  }
}
