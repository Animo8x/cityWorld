import * as THREE from 'three';
import { ThirdPersonCameraController } from '../player/cameraController';
import { FirstPersonViewmodel } from '../player/firstPersonRig';
import { PlayerController } from '../player/playerController';
import {
  InteriorPortalDef,
  Language,
  LocalPlayerHudSnapshot,
  LocalSplitCount,
  LocalSplitHudState,
  LocalSplitPaneInput,
  PlayerSkinId,
  VehicleClassId,
  WeaponId,
} from '../types';
import { WEAPON_CATALOG } from '../combat/weaponSystem';
import { WorldVehicle } from '../vehicles/vehiclePhysics';
import { getDistrictAt, groundHeightAt } from '../world/worldLayout';
import { computeSeatWorldPose } from './passengerSystem';
import { PlayerNameplate } from './playerNameSystem';
import { getVehicleSeatOffsets, sanitizePlayerName } from './protocol';

const LOCAL_NAMES_STORAGE_KEY = 'cityworld_local_mp_names_v1';

export const SPLIT_PLAYER_COLORS = ['#f59e0b', '#10b981', '#38bdf8', '#f43f5e'] as const;
export const SPLIT_PLAYER_DEFAULT_SKINS: [PlayerSkinId, PlayerSkinId, PlayerSkinId, PlayerSkinId] = [
  'classic',
  'crimson_racer',
  'emerald_vip',
  'royal_cyber',
];
export const SPLIT_SPAWN_OFFSETS: ReadonlyArray<{ x: number; z: number; heading: number }> = [
  { x: -1.5, z: -20, heading: Math.PI },
  { x: 2.0, z: -20, heading: Math.PI },
  { x: -1.5, z: -23.5, heading: Math.PI },
  { x: 2.0, z: -23.5, heading: Math.PI },
];

export interface SplitViewportRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function computeSplitViewports(width: number, height: number, count: LocalSplitCount): SplitViewportRect[] {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (count === 1) {
    return [{ x: 0, y: 0, w, h }];
  }
  const halfW = Math.floor(w / 2);
  const remW = w - halfW;
  if (count === 2) {
    return [
      { x: 0, y: 0, w: halfW, h },
      { x: halfW, y: 0, w: remW, h },
    ];
  }
  const topH = Math.ceil(h / 2);
  const botH = h - topH;
  if (count === 3) {
    // WebGL y=0 is bottom! So P1 Top-Left, P2 Top-Right, P3 Bottom full-width
    return [
      { x: 0, y: botH, w: halfW, h: topH },
      { x: halfW, y: botH, w: remW, h: topH },
      { x: 0, y: 0, w, h: botH },
    ];
  }
  return [
    { x: 0, y: botH, w: halfW, h: topH },
    { x: halfW, y: botH, w: remW, h: topH },
    { x: 0, y: 0, w: halfW, h: botH },
    { x: halfW, y: 0, w: remW, h: botH },
  ];
}

export function loadLocalPlayerNames(): [string, string, string, string] {
  const defaults: [string, string, string, string] = ['Player 1', 'Player 2', 'Player 3', 'Player 4'];
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaults;
    const raw = window.localStorage.getItem(LOCAL_NAMES_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown[];
    if (!Array.isArray(parsed)) return defaults;
    return [
      sanitizePlayerName(String(parsed[0] ?? '')) || 'Player 1',
      sanitizePlayerName(String(parsed[1] ?? '')) || 'Player 2',
      sanitizePlayerName(String(parsed[2] ?? '')) || 'Player 3',
      sanitizePlayerName(String(parsed[3] ?? '')) || 'Player 4',
    ];
  } catch {
    return defaults;
  }
}

export function saveLocalPlayerNames(names: [string, string, string, string]): [string, string, string, string] {
  const clean: [string, string, string, string] = [
    sanitizePlayerName(names[0]) || 'Player 1',
    sanitizePlayerName(names[1]) || 'Player 2',
    sanitizePlayerName(names[2]) || 'Player 3',
    sanitizePlayerName(names[3]) || 'Player 4',
  ];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCAL_NAMES_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage quota issues
  }
  return clean;
}

const WEAPON_CYCLE_LIST: WeaponId[] = ['pistol', 'smg', 'shotgun', 'rifle', 'rpg', 'fists'];

export interface LocalSplitSlot {
  index: number; // 0..3
  tag: string; // 'P1'..'P4'
  accentColor: string;
  player: PlayerController;
  camera: THREE.PerspectiveCamera;
  cameraCtrl: ThirdPersonCameraController;
  fpRig: FirstPersonViewmodel;
  nameplate: PlayerNameplate;
  ownSceneObjects: boolean; // false for slot 0 (shares engine's player/camera/fpRig), true for slots 1..3

  activeVehicle: WorldVehicle | null;
  passengerOfVehicle: WorldVehicle | null;
  passengerSeatIndex: number;
  activeInterior: InteriorPortalDef | null;

  money: number;
  wantedStars: number;
  weaponId: WeaponId;
  ownedWeapons: Set<WeaponId>;
  ownedVehicles: Set<VehicleClassId>;
  ownedSkins: Set<PlayerSkinId>;
  ownedHouses: Set<string>;
  customWaypoint: { x: number; z: number } | null;
  ammoByWeapon: Record<WeaponId, number>;
  fireCooldown: number;
  firingActive: boolean;

  input: LocalSplitPaneInput;
  jumpJustPressed: boolean;
  manualOrbitTimer: number;
  interactionPrompt: string | null;
  interactionKind: 'vehicle' | 'interact' | null;

  dead: boolean;
  respawnTimer: number;
}

export class LocalSplitScreenManager {
  public active = false;
  public playerCount: LocalSplitCount = 1;
  public playerNames: [string, string, string, string] = loadLocalPlayerNames();
  public slots: LocalSplitSlot[] = [];

  private scene: THREE.Scene;
  private mainPlayer: PlayerController;
  private mainCamera: THREE.PerspectiveCamera;
  private mainCameraCtrl: ThirdPersonCameraController;
  private mainFpRig: FirstPersonViewmodel;

  constructor(
    scene: THREE.Scene,
    mainPlayer: PlayerController,
    mainCamera: THREE.PerspectiveCamera,
    mainCameraCtrl: ThirdPersonCameraController,
    mainFpRig: FirstPersonViewmodel
  ) {
    this.scene = scene;
    this.mainPlayer = mainPlayer;
    this.mainCamera = mainCamera;
    this.mainCameraCtrl = mainCameraCtrl;
    this.mainFpRig = mainFpRig;
  }

  public startSession(count: 2 | 3 | 4): void {
    this.cleanupExtraSlots();
    this.active = true;
    this.playerCount = count;
    this.slots = [];

    for (let i = 0; i < count; i++) {
      const isMain = i === 0;
      const player = isMain ? this.mainPlayer : new PlayerController(this.scene);
      const camera = isMain
        ? this.mainCamera
        : new THREE.PerspectiveCamera(60, 1, 0.25, 1150);
      const cameraCtrl = isMain ? this.mainCameraCtrl : new ThirdPersonCameraController();
      const fpRig = isMain ? this.mainFpRig : new FirstPersonViewmodel();

      if (!isMain) {
        this.scene.add(camera);
        camera.add(fpRig.root);
      }

      const spawn = SPLIT_SPAWN_OFFSETS[i];
      const spawnY = groundHeightAt(spawn.x, spawn.z);
      player.inInterior = false;
      player.interiorCenterX = 0;
      player.interiorCenterZ = 0;
      player.interiorFloorY = 0;
      player.interiorHalfW = 11;
      player.interiorHalfD = 11;
      player.isSwimming = false;
      player.x = spawn.x;
      player.y = spawnY;
      player.z = spawn.z;
      player.vx = 0;
      player.vy = 0;
      player.vz = 0;
      player.heading = spawn.heading;
      player.health = player.maxHealth;
      player.armor = 50;
      player.stamina = player.maxStamina;
      player.setRidingPose('none', 0, 0);
      player.applySkin(SPLIT_PLAYER_DEFAULT_SKINS[i]);
      fpRig.syncSkin(SPLIT_PLAYER_DEFAULT_SKINS[i]);
      player.root.position.set(spawn.x, spawnY, spawn.z);
      player.root.rotation.y = spawn.heading;
      player.root.visible = true;

      cameraCtrl.firstPerson = false;
      cameraCtrl.snapTo(spawn.x, spawnY, spawn.z, spawn.heading, false);

      const tag = `P${i + 1}`;
      const label = `${tag} · ${this.playerNames[i]}`;
      const nameplate = new PlayerNameplate(label);
      nameplate.sprite.visible = false;
      this.scene.add(nameplate.sprite);

      this.slots.push({
        index: i,
        tag,
        accentColor: SPLIT_PLAYER_COLORS[i],
        player,
        camera,
        cameraCtrl,
        fpRig,
        nameplate,
        ownSceneObjects: !isMain,
        activeVehicle: null,
        passengerOfVehicle: null,
        passengerSeatIndex: -1,
        activeInterior: null,
        money: 1500,
        wantedStars: 0,
        weaponId: 'pistol',
        ownedWeapons: new Set<WeaponId>(['fists', 'pistol', 'smg', 'shotgun', 'rifle', 'rpg']),
        ownedVehicles: new Set<VehicleClassId>(),
        ownedSkins: new Set<PlayerSkinId>(['classic', SPLIT_PLAYER_DEFAULT_SKINS[i]]),
        ownedHouses: new Set<string>(),
        customWaypoint: null,
        ammoByWeapon: {
          fists: 999,
          pistol: 120,
          smg: 180,
          shotgun: 36,
          rifle: 150,
          rpg: 6,
        },
        fireCooldown: 0,
        firingActive: false,
        input: {
          moveX: 0,
          moveY: 0,
          throttle: 0,
          steer: 0,
          climb: 0,
          sprint: false,
          handbrake: false,
        },
        jumpJustPressed: false,
        manualOrbitTimer: 0,
        interactionPrompt: null,
        interactionKind: null,
        dead: false,
        respawnTimer: 0,
      });
    }
  }

  public stopSession(): void {
    this.active = false;
    this.playerCount = 1;
    this.cleanupExtraSlots();
  }

  private cleanupExtraSlots(): void {
    for (const slot of this.slots) {
      if (slot.activeVehicle) {
        slot.activeVehicle.occupiedByPlayer = false;
        slot.activeVehicle.rig.cabinGroup.visible = true;
        slot.activeVehicle = null;
      }
      if (slot.passengerOfVehicle) {
        slot.passengerOfVehicle = null;
      }
      this.scene.remove(slot.nameplate.sprite);
      slot.nameplate.dispose();
      if (slot.ownSceneObjects) {
        this.scene.remove(slot.player.root);
        slot.player.dispose();
        slot.camera.remove(slot.fpRig.root);
        this.scene.remove(slot.camera);
        slot.fpRig.dispose();
      }
    }
    this.slots = [];
  }

  public setNames(names: [string, string, string, string]): void {
    this.playerNames = saveLocalPlayerNames(names);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      s.nameplate.setName(`${s.tag} · ${this.playerNames[i]}`);
    }
  }

  public findDriverOfVehicle(veh: WorldVehicle): LocalSplitSlot | null {
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].activeVehicle === veh) return this.slots[i];
    }
    return null;
  }

  public isVehicleOccupiedBySplitPlayers(veh: WorldVehicle): boolean {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.activeVehicle === veh || s.passengerOfVehicle === veh) return true;
    }
    return false;
  }

  public findOpenPassengerSeat(veh: WorldVehicle): number {
    const seats = getVehicleSeatOffsets(veh.classId);
    // Seat 0 is reserved for driver
    for (let seatIdx = 1; seatIdx < seats.length; seatIdx++) {
      let taken = false;
      for (let i = 0; i < this.slots.length; i++) {
        if (this.slots[i].passengerOfVehicle === veh && this.slots[i].passengerSeatIndex === seatIdx) {
          taken = true;
          break;
        }
      }
      if (!taken) return seatIdx;
    }
    return -1;
  }

  public cycleWeapon(slotIdx: number): void {
    const slot = this.slots[slotIdx];
    if (!slot || slot.dead) return;
    const cur = WEAPON_CYCLE_LIST.indexOf(slot.weaponId);
    slot.weaponId = WEAPON_CYCLE_LIST[(cur + 1) % WEAPON_CYCLE_LIST.length];
  }

  public updateNameplatePositions(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.dead) {
        s.nameplate.sprite.visible = false;
        continue;
      }
      if (s.activeVehicle) {
        const v = s.activeVehicle;
        s.nameplate.sprite.position.set(v.x, v.y + v.rig.spec.height + 0.95, v.z);
      } else if (s.passengerOfVehicle) {
        const v = s.passengerOfVehicle;
        const sideShift = ((s.passengerSeatIndex % 2 === 0 ? -1 : 1) * 0.75);
        s.nameplate.sprite.position.set(v.x + sideShift, v.y + v.rig.spec.height + 1.45, v.z);
      } else {
        s.nameplate.sprite.position.set(s.player.x, s.player.y + 2.38, s.player.z);
      }
    }
  }

  public updatePassengerPose(slot: LocalSplitSlot): void {
    const veh = slot.passengerOfVehicle;
    if (!veh || veh.exploded) {
      slot.passengerOfVehicle = null;
      slot.passengerSeatIndex = -1;
      slot.player.setRidingPose('none', 0, 0);
      slot.player.root.visible = !slot.cameraCtrl.firstPerson && !slot.dead;
      return;
    }
    const pose = computeSeatWorldPose(veh, veh.classId, slot.passengerSeatIndex);
    slot.player.x = pose.x;
    slot.player.y = pose.y;
    slot.player.z = pose.z;
    slot.player.vx = 0;
    slot.player.vz = 0;
    slot.player.heading = pose.heading;
    slot.player.root.position.set(pose.x, pose.y, pose.z);
    slot.player.root.rotation.y = pose.heading;
    const isOpenBike = veh.classId === 'motorcycle' || veh.classId === 'bicycle' || veh.classId === 'speed_bicycle';
    slot.player.root.visible = isOpenBike && !slot.cameraCtrl.firstPerson && !slot.dead;
    if (isOpenBike) {
      slot.player.setRidingPose(
        veh.classId === 'motorcycle' ? 'motorcycle' : 'bicycle',
        veh.pedalPhase,
        veh.steerAngle
      );
    } else {
      slot.player.setRidingPose('none', 0, 0);
    }
  }

  public getHudState(language: Language, maxWantedStars: number, activeSlotIndex = 0): LocalSplitHudState {
    if (!this.active) {
      return {
        active: false,
        playerCount: 1,
        activeSlotIndex: 0,
        playerNames: [...this.playerNames] as [string, string, string, string],
        players: [],
      };
    }

    const players: LocalPlayerHudSnapshot[] = this.slots.map((s) => {
      const veh = s.activeVehicle ?? s.passengerOfVehicle;
      const isPassenger = Boolean(s.passengerOfVehicle && !s.activeVehicle);
      const driverSlot = veh ? this.findDriverOfVehicle(veh) : null;
      const speedKmh = veh ? Math.round(Math.abs(veh.forwardSpeed) * 3.6) : 0;
      const mapX = s.player.inInterior && s.activeInterior ? s.activeInterior.exteriorPos.x : s.player.x;
      const mapZ = s.player.inInterior && s.activeInterior ? s.activeInterior.exteriorPos.z : s.player.z;
      const distInfo = getDistrictAt(mapX, mapZ);
      const wepSpec = WEAPON_CATALOG[s.weaponId];

      return {
        index: s.index,
        tag: s.tag,
        name: this.playerNames[s.index] || s.tag,
        accentColor: s.accentColor,
        health: Math.round(s.player.health),
        maxHealth: s.player.maxHealth,
        armor: Math.round(s.player.armor),
        maxArmor: s.player.maxArmor,
        stamina: Math.round(s.player.stamina),
        maxStamina: s.player.maxStamina,
        money: Math.round(s.money),
        wantedStars: Math.max(s.wantedStars, maxWantedStars > 0 && s.index === 0 ? maxWantedStars : s.wantedStars),
        inVehicle: Boolean(veh),
        isPassenger,
        driverTag: driverSlot ? driverSlot.tag : null,
        vehicleName: veh ? (language === 'ar' ? veh.rig.spec.nameAr : veh.rig.spec.name) : '',
        vehicleMaxKmh: veh ? Math.round(veh.rig.spec.maxSpeed * 3.6) : 0,
        speedKmh,
        canDeployWings: Boolean(
          s.activeVehicle &&
            (s.activeVehicle.classId === 'gold_wing_coupe' ||
              s.activeVehicle.classId === 'gold_wing_hyper' ||
              s.activeVehicle.classId === 'gold_wing_sovereign')
        ),
        wingsDeployed: Boolean(s.activeVehicle?.wingsDeployed),
        canTransformRobot: Boolean(
          s.activeVehicle && s.activeVehicle.classId.startsWith('mech_')
        ),
        isRobotTransformed: Boolean(s.activeVehicle?.robotTransformed),
        isAirplane: Boolean(s.activeVehicle && (s.activeVehicle.classId === 'airplane' || s.activeVehicle.wingsDeployed)),
        isSwimming: s.player.isSwimming,
        isSprinting: s.player.isSprinting,
        inInterior: s.player.inInterior,
        firstPerson: s.cameraCtrl.firstPerson,
        headlightsOn: Boolean(s.activeVehicle?.headlightsOn),
        weaponId: s.weaponId,
        weaponName: wepSpec.name,
        ammo: s.ammoByWeapon[s.weaponId],
        interactionPrompt: s.interactionPrompt,
        interactionKind: s.interactionKind,
        customWaypoint: s.customWaypoint,
        dead: s.dead,
        respawnInSec: Math.ceil(Math.max(0, s.respawnTimer)),
        districtName: language === 'ar' ? distInfo.nameAr : distInfo.name,
        playerPos: {
          x: mapX,
          y: s.player.y,
          z: mapZ,
          heading: s.player.heading,
        },
      };
    });

    return {
      active: true,
      playerCount: this.playerCount,
      activeSlotIndex,
      playerNames: [...this.playerNames] as [string, string, string, string],
      players,
    };
  }
}
