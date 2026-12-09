import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PedestrianSystem } from './ai/pedestrianSystem';
import { TrafficAgent, TrafficSystem } from './ai/trafficSystem';
import { SoundEngine } from './audio/soundEngine';
import { WeaponSystem, WEAPON_CATALOG } from './combat/weaponSystem';
import {
  raycastObstacles,
  raycastPlayerHitbox,
  SHOOTER_ARENA_CX,
  SHOOTER_ARENA_CZ,
  SHOOTER_ARENA_HALF,
  SHOOTER_ARENA_Y,
  SHOOTER_MAP_ACCENTS,
  SHOOTER_MAPS_ORDER,
  SHOOTER_WEAPON_LADDER,
  SHOOTER_WIN_KILLS,
  ShooterGunManager,
} from './combat/shooterGunMode';
import { SnowFootprintSystem } from './environment/snowFootprints';
import { WeatherAndTimeSystem } from './environment/weatherAndTime';
import { MISSION_REGISTRY, MissionSystem } from './missions/missionSystem';
import { ThirdPersonCameraController } from './player/cameraController';
import { FirstPersonViewmodel } from './player/firstPersonRig';
import { PlayerController } from './player/playerController';
import { PoliceUnit, WantedSystem } from './police/wantedSystem';
import { MultiplayerManager } from './multiplayer/multiplayerManager';
import {
  computeSplitViewports,
  LocalSplitScreenManager,
  LocalSplitSlot,
  SPLIT_SPAWN_OFFSETS,
} from './multiplayer/localSplitScreen';
import type { NearbySharedVehicleCandidate } from './multiplayer/passengerSystem';
import {
  STORY_BANK_COLLIDER,
  STORY_REWARD_AMOUNT,
  StoryCallbacks,
  StoryModeSystem,
} from './story/storyMode';
import { HighwayDodgeSystem } from './story/highwayDodgeMode';
import {
  clearSinglePlayerSave,
  loadSinglePlayerSave,
  saveSinglePlayerGame,
  SinglePlayerSaveData,
} from './save/singlePlayerSave';
import {
  GamePhase,
  GpsPoint,
  HudSnapshot,
  HyperQualitySettings,
  InteriorPortalDef,
  Language,
  LocalSplitCount,
  LocalSplitPaneInput,
  MapMarker,
  NetworkQualityMode,
  PlayerSkinId,
  QualityMode,
  ServerRegionId,
  ShooterMapId,
  StoryId,
  VehicleClassId,
  WeaponId,
} from './types';
import { PLAYER_SKIN_LIST, PLAYER_SKINS } from './player/skinCatalog';
import { VEHICLE_CATALOG } from './vehicles/vehicleCatalog';
import { ExplosionSystem } from './vehicles/explosionSystem';
import {
  applyBulletImpactToVehicleRig,
  canFlyVehicle,
  CollidableVehicle,
  ExtraDriverEntry,
  findSafeVehicleSpawnNearPlayer,
  isAirplaneClass,
  isBicycleClass,
  isFlyingCarClass,
  isRobotCarClass,
  resolveVehiclePairCollision,
  VehicleManager,
  WorldVehicle,
} from './vehicles/vehiclePhysics';
import { computeRoadGpsPath, GpsPathRenderer } from './world/gpsNavigation';
import { buildInteriors, InteriorsHandle } from './world/interiors';
import { createProceduralTextures, ProceduralTextureSet } from './world/textures';
import { buildCityWorld, WorldBuildResult } from './world/worldBuilder';
import {
  getDistrictAt,
  groundHeightAt,
  INTERIOR_PORTALS,
  PS5_STATION_OFFSETS,
  PS5_VENDING_OFFSETS,
  RICH_COUNTRY_BOUNDS,
} from './world/worldLayout';

export class CityWorldEngine {
  private container: HTMLElement;
  private onHudUpdate: (hud: HudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private isMobile: boolean;
  private qualityMode: QualityMode = 'medium';
  private hyperSettings: HyperQualitySettings = {
    resolutionScale: 1.0,
    shadowTier: '4k',
    reflectionsEnabled: true,
  };
  private language: Language = 'en';
  private shadowFrameCounter = 0;
  private streamRadius = 640;
  private pedCullDist = 200;
  private trafficCullDist = 300;

  private textures: ProceduralTextureSet;
  private world: WorldBuildResult;
  private interiors: InteriorsHandle;
  private player: PlayerController;
  private fpRig: FirstPersonViewmodel;
  private cameraCtrl: ThirdPersonCameraController;
  private vehicleMgr: VehicleManager;
  private explosions: ExplosionSystem;
  private traffic: TrafficSystem;
  private pedestrians: PedestrianSystem;
  private wanted: WantedSystem;
  private weapons: WeaponSystem;
  private missions: MissionSystem;
  private weatherTime: WeatherAndTimeSystem;
  private snowFootprints: SnowFootprintSystem;
  private gpsRenderer: GpsPathRenderer;
  public sound: SoundEngine;
  public multiplayer!: MultiplayerManager;
  private localSplit!: LocalSplitScreenManager;
  private activeSplitSlotForModal = 0;
  private splitSingleBackup: SinglePlayerSaveData | null = null;
  private _splitExtraDrivers: ExtraDriverEntry[] = [];
  private _splitStreamFocus: Array<{ x: number; z: number }> = [];
  private _splitTrafficFocus: Array<{ x: number; y: number; z: number; inVehicle: boolean; onImpact?: (intensity: number) => void }> = [];
  private _splitPedFocus: Array<{ x: number; y: number; z: number; speed: number; inVehicle: boolean; onVehicleHitPedestrian?: (killed: boolean) => void }> = [];
  private _splitSnowFocus: Array<{ x: number; y: number; z: number; heading: number; onGround: boolean; inInterior: boolean; isSwimming: boolean; inVehicle: boolean }> = [];
  private story!: StoryModeSystem;
  private dodge!: HighwayDodgeSystem;
  private shooter!: ShooterGunManager;
  private _shooterCamDir = new THREE.Vector3();
  private dodgeBestTimeSec = 0;
  private dodgeSteerDir: -1 | 0 | 1 = 0;
  private freeRoamBackup: SinglePlayerSaveData | null = null;
  private storyRewardAwarded = false;

  public phase: GamePhase = 'title';
  private activeVehicle: WorldVehicle | null = null;
  private activeInterior: InteriorPortalDef | null = null;
  private money = 1500;
  private ownedVehicles = new Set<VehicleClassId>();
  private ownedSkins = new Set<PlayerSkinId>(['classic']);
  private ownedHouses = new Set<string>();
  private customWaypoint: { x: number; z: number } | null = null;
  private isAutoFlightWaypoint = false;
  private autoFlightTargetKind: 'auroria' | 'mainland' | null = null;
  private gpsPath: GpsPoint[] = [];
  private gpsTargetPos: GpsPoint | null = null;
  private gpsLastCalcX = 9999;
  private gpsLastCalcZ = 9999;
  private gpsLastTargetKey = '';
  private missionBanner: HudSnapshot['missionBanner'] = null;
  private bannerTimer = 0;
  private wastedFailedMissionName: string | null = null;
  private worldBorderNoticeTimer = 0;
  private devCodeActivated = false;

  // Input state: held vs justPressed + Mobile virtual input
  private held = new Set<string>();
  private justPressed = new Set<string>();
  private firingActive = false;
  private virtualInput = {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    sprintBoost: false,
    jump: false,
    throttle: 0,
    steer: 0,
    handbrake: false,
    climb: 0,
  };
  private isDraggingCamera = false;
  private downPointerX = 0;
  private downPointerY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activeTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;
  private lastPinchDist = 0;
  private manualOrbitTimer = 0;

  // Loop & timing
  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();
  private simTime = 0;
  private hudAccum = 0;
  private streamAccum = 0;
  private autoSaveAccum = 0;
  private lastSavedAt: number | null = null;
  private hasSavedGame = false;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private envTexture: THREE.Texture | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private hyperEnvTexture: THREE.Texture | null = null;
  private hyperEnvScene: THREE.Scene | null = null;
  private hyperSkyMat: THREE.MeshBasicMaterial | null = null;
  private hyperGroundMat: THREE.MeshBasicMaterial | null = null;
  private hyperSunMesh: THREE.Mesh | null = null;
  private hyperSunMat: THREE.MeshBasicMaterial | null = null;
  private lastHyperEnvHour = -999;
  private _sunDirTmp = new THREE.Vector3(0.45, 0.78, 0.42).normalize();
  private _sunColTmp = new THREE.Color(0xfff5e4);
  private _skyColTmp = new THREE.Color(0x6cb4e8);
  private vehicleDoorTransition: {
    mode: 'enter' | 'exit';
    vehicle: WorldVehicle;
    elapsed: number;
    duration: number;
    startX: number;
    startY: number;
    startZ: number;
    endX: number;
    endY: number;
    endZ: number;
    heading: number;
    finalizeEnter?: () => void;
  } | null = null;
  private portalDoorTransition: {
    mode: 'enter' | 'exit';
    portal: InteriorPortalDef;
    elapsed: number;
    duration: number;
    startX: number;
    startY: number;
    startZ: number;
    endX: number;
    endY: number;
    endZ: number;
    heading: number;
  } | null = null;
  private readonly emptyRocketTargets: Array<{ x: number; y: number; z: number; radius: number }> = [];

  constructor(container: HTMLElement, onHudUpdate: (hud: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    this.isMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia('(pointer: coarse)').matches ||
        'ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        window.innerWidth < 768);

    // 1. Software WebGL detection
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer setup (Full visual fidelity preserved: highp shaders, antialiasing, crisp resolution, soft shadows)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.35));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = !this.isMobile;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    // 3. Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      60,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.25,
      1150
    );

    this.qualityMode = this.isMobile ? 'medium' : 'high';
    let savedLang: string | null = null;
    try {
      savedLang = typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem('cityworld_lang') : null;
    } catch {
      savedLang = null;
    }
    if (savedLang === 'ar' || savedLang === 'en') {
      this.language = savedLang;
    }

    // 4. Initialize Subsystems
    this.sound = new SoundEngine();
    this.weatherTime = new WeatherAndTimeSystem(this.scene, this.isSoftwareGl, this.isMobile);
    this.snowFootprints = new SnowFootprintSystem(this.scene);
    this.textures = createProceduralTextures(this.renderer);
    this.world = buildCityWorld(this.scene, this.textures, this.isMobile);
    this.interiors = buildInteriors(this.scene);

    this.player = new PlayerController(this.scene);
    this.fpRig = new FirstPersonViewmodel();
    this.scene.add(this.camera);
    this.camera.add(this.fpRig.root);
    this.cameraCtrl = new ThirdPersonCameraController();
    this.vehicleMgr = new VehicleManager(this.scene);
    this.vehicleMgr.spawnInitialFleet();
    this.explosions = new ExplosionSystem(this.scene);

    this.traffic = new TrafficSystem(this.scene, 44);
    this.pedestrians = new PedestrianSystem(this.scene, 42);
    this.wanted = new WantedSystem(this.scene);
    this.weapons = new WeaponSystem(this.scene);
    this.missions = new MissionSystem(this.scene);
    this.gpsRenderer = new GpsPathRenderer(this.scene);
    this.story = new StoryModeSystem(this.scene);
    this.dodge = new HighwayDodgeSystem(this.scene, this.dodgeBestTimeSec);
    this.shooter = new ShooterGunManager(this.scene);
    this.localSplit = new LocalSplitScreenManager(
      this.scene,
      this.player,
      this.camera,
      this.cameraCtrl,
      this.fpRig
    );
    this.multiplayer = new MultiplayerManager(this.scene, {
      getLanguage: () => this.language,
      getPlayerSkin: () => this.player.activeSkin,
      getPlayerWeapon: () => this.weapons.currentWeapon,
      getPlayerPose: () => ({
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        vx: this.player.vx,
        vz: this.player.vz,
        heading: this.player.heading,
        onGround: this.player.onGround,
        isSwimming: this.player.isSwimming,
        isSprinting: this.player.isSprinting,
        inInterior: this.player.inInterior,
      }),
      applyServerTeleport: (x, y, z, heading) => {
        this.cancelTransitions();
        if (this.player.inInterior && this.activeInterior) {
          this.exitInterior();
        }
        this.player.x = x;
        this.player.y = y;
        this.player.z = z;
        this.player.vx = 0;
        this.player.vy = 0;
        this.player.vz = 0;
        if (heading !== undefined) this.player.heading = heading;
        this.player.root.position.set(x, y, z);
        this.player.root.rotation.y = this.player.heading;
      },
      onRemoteFireEffect: (ox, oy, oz, dx, dy, dz, playAudio) => {
        this.weapons.spawnTracer(ox, oy, oz, dx, dy, dz, false);
        if (playAudio) this.sound.playGunshot(false);
      },
      onRemoteExplosionEffect: (x, y, z, playAudio) => {
        this.explosions.triggerExplosion(x, y, z, 1.1);
        if (playAudio) this.sound.playExplosion();
      },
      onRemoteHornEffect: (_x, _y, _z, playAudio) => {
        if (playAudio) this.sound.playHorn();
      },
      onBanner: (title, subtitle, kind) => {
        this.missionBanner = { title, subtitle, kind };
        this.bannerTimer = 4.0;
        this.pushHud();
      },
      onHudChanged: () => this.pushHud(),
      onForceExitVehicle: () => {
        if (this.activeVehicle) {
          this.activeVehicle.occupiedByPlayer = false;
          this.activeVehicle.rig.cabinGroup.visible = true;
          this.activeVehicle = null;
          this.clearAutoFlightWaypoint();
        }
        this.player.setRidingPose('none', 0, 0);
        this.player.root.visible = !this.cameraCtrl.firstPerson;
      },
      onSessionJoined: (isP2pHost) => {
        if (!isP2pHost && this.phase === 'multiplayer_lobby') {
          this.phase = 'playing';
        }
      },
    });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.loadSinglePlayerProgress();
    // 5% chance every time the game opens to start in snow weather
    if (Math.random() < 0.05) {
      this.weatherTime.setWeatherImmediate('snow');
    } else if (this.weatherTime.weather === 'snow') {
      this.weatherTime.setWeatherImmediate('snow');
    }
    this.world.updateLightsAndWater(
      this.simTime,
      this.weatherTime.isNight(),
      this.weatherTime.weather === 'rain',
      this.simTime,
      this.weatherTime.weather === 'snow',
      this.weatherTime.snowAmount
    );
    this.world.syncOwnedHouseSigns(this.ownedHouses);
    this.applyQualitySettings();
    this.bindEvents();
    this.pushHud();
    this.clock.start();
    this.tick();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.handleTouchEnd);
    canvas.addEventListener('touchcancel', this.handleTouchEnd);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('webglcontextlost', this.handleWebGlContextLost);
    window.addEventListener('pagehide', this.handlePageExitSave);
    window.addEventListener('beforeunload', this.handlePageExitSave);
    document.addEventListener('visibilitychange', this.handleVisibilitySave);
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pagehide', this.handlePageExitSave);
    window.removeEventListener('beforeunload', this.handlePageExitSave);
    document.removeEventListener('visibilitychange', this.handleVisibilitySave);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    canvas.removeEventListener('touchstart', this.handleTouchStart);
    canvas.removeEventListener('touchmove', this.handleTouchMove);
    canvas.removeEventListener('touchend', this.handleTouchEnd);
    canvas.removeEventListener('touchcancel', this.handleTouchEnd);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleWebGlContextLost);
  }

  private handlePageExitSave = () => {
    if (
      !this.multiplayer.isActive() &&
      !this.localSplit.active &&
      !this.story.active &&
      (this.phase === 'playing' || this.hasSavedGame)
    ) {
      this.saveSinglePlayerProgress(false);
    }
  };

  private handleVisibilitySave = () => {
    if (
      document.visibilityState === 'hidden' &&
      !this.multiplayer.isActive() &&
      !this.localSplit.active &&
      !this.story.active &&
      (this.phase === 'playing' || this.hasSavedGame)
    ) {
      this.saveSinglePlayerProgress(false);
    }
  };

  private handleContextMenu = (e: MouseEvent) => e.preventDefault();

  private handleWebGlContextLost = (e: Event) => {
    e.preventDefault();
  };

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (
      this.composer &&
      this.qualityMode === 'hyper' &&
      this.hyperSettings.reflectionsEnabled &&
      !this.isSoftwareGl &&
      !this.localSplit.active
    ) {
      this.composer.setSize(w, h);
      this.bloomPass?.setSize(w, h);
    }
  };

  private handleBlur = () => {
    this.held.clear();
    this.isDraggingCamera = false;
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
    ) {
      if (e.code === 'Escape') {
        target.blur();
      }
      return;
    }
    if (e.repeat) return;
    this.sound.init();
    if (e.code === 'Tab') e.preventDefault();
    this.held.add(e.code);
    this.justPressed.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent) => {
    this.sound.init();
    if (this.localSplit.active) return;
    if (this.phase === 'playing' && e.button === 0) {
      this.isDraggingCamera = true;
      this.downPointerX = e.clientX;
      this.downPointerY = e.clientY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (this.phase !== 'playing' || this.localSplit.active) return;
    if (document.pointerLockElement === this.renderer.domElement) {
      this.cameraCtrl.rotate(e.movementX, e.movementY);
      this.manualOrbitTimer = 2.5;
    } else if (this.isDraggingCamera) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.cameraCtrl.rotate(dx, dy);
      this.manualOrbitTimer = 2.5;
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (this.localSplit.active) {
      this.isDraggingCamera = false;
      return;
    }
    if (this.isDraggingCamera && e.button === 0 && this.phase === 'playing') {
      const moved = Math.hypot(e.clientX - this.downPointerX, e.clientY - this.downPointerY);
      const canRobotFire = Boolean(
        this.activeVehicle &&
          isRobotCarClass(this.activeVehicle.classId) &&
          this.activeVehicle.robotTransformed &&
          !this.activeVehicle.exploded
      );
      const allowInteriorFire = this.story.canShootInInterior();
      if (
        moved < 6 &&
        !this.story.isDialogueOpen() &&
        !this.story.zombiePhoneModalOpen &&
        !this.story.zombieExtractedModal &&
        (!this.player.inInterior || allowInteriorFire) &&
        (!this.activeVehicle || canRobotFire)
      ) {
        this.justPressed.add('FireWeapon');
      }
    }
    this.isDraggingCamera = false;
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.phase === 'playing' && !this.localSplit.active) {
      this.cameraCtrl.zoom(e.deltaY);
    }
  };

  private handleTouchStart = (e: TouchEvent) => {
    this.sound.init();
    if (this.phase !== 'playing' || this.localSplit.active) return;
    if (e.touches.length === 1) {
      const t = e.touches[0];
      this.activeTouchId = t.identifier;
      this.lastTouchX = t.clientX;
      this.lastTouchY = t.clientY;
    } else if (e.touches.length === 2) {
      this.activeTouchId = null;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      this.lastPinchDist = Math.hypot(dx, dy);
    }
  };

  private handleTouchMove = (e: TouchEvent) => {
    if (this.phase !== 'playing' || this.localSplit.active) return;
    e.preventDefault();
    if (e.touches.length === 1 && this.activeTouchId !== null) {
      const t = Array.from(e.touches).find((pt) => pt.identifier === this.activeTouchId);
      if (!t) return;
      const dx = t.clientX - this.lastTouchX;
      const dy = t.clientY - this.lastTouchY;
      this.lastTouchX = t.clientX;
      this.lastTouchY = t.clientY;
      this.cameraCtrl.rotate(dx * 1.4, dy * 1.4);
      this.manualOrbitTimer = 2.5;
    } else if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (this.lastPinchDist > 0) {
        this.cameraCtrl.zoom((this.lastPinchDist - dist) * 2.2);
      }
      this.lastPinchDist = dist;
    }
  };

  private handleTouchEnd = (e: TouchEvent) => {
    if (e.touches.length === 0) {
      this.activeTouchId = null;
      this.lastPinchDist = 0;
    }
  };

  public setVirtualInput(next: Partial<typeof this.virtualInput>): void {
    Object.assign(this.virtualInput, next);
  }

  public triggerEnterExitVehicle(): void {
    this.sound.init();
    this.justPressed.add('KeyF');
  }

  public triggerInteract(): void {
    this.sound.init();
    this.justPressed.add('KeyE');
  }

  public triggerHorn(): void {
    this.sound.init();
    this.justPressed.add('KeyH');
  }

  public triggerHeadlights(): void {
    this.sound.init();
    this.justPressed.add('KeyL');
  }

  public setFiring(active: boolean): void {
    this.sound.init();
    this.firingActive = active;
    if (active) {
      this.justPressed.add('FireWeapon');
    }
  }

  public triggerPunch(): void {
    this.sound.init();
    this.justPressed.add('PunchAction');
  }

  public cycleWeapon(): void {
    this.sound.init();
    this.weapons.cycleWeapon();
    this.pushHud();
  }

  public toggleVehicleWings(): void {
    if (!this.activeVehicle || !isFlyingCarClass(this.activeVehicle.classId)) return;
    this.sound.init();
    this.activeVehicle.wingsDeployed = !this.activeVehicle.wingsDeployed;
    this.sound.playDoorLatch();
    const deployed = this.activeVehicle.wingsDeployed;
    if (deployed) {
      this.activateAutoFlightWaypoint(this.activeVehicle);
    } else {
      this.clearAutoFlightWaypoint();
      this.missionBanner = {
        title: this.language === 'ar' ? 'تم طي الأجنحة (وضع السيارة)' : 'Wings Folded (Road Mode)',
        subtitle:
          this.language === 'ar'
            ? 'السيارة جاهزة للقيادة السريعة على الشوارع.'
            : 'Switched back to high-speed street driving mode.',
        kind: 'info',
      };
      this.bannerTimer = 3.0;
    }
    this.pushHud();
  }

  public toggleRobotTransform(): void {
    if (!this.activeVehicle || !isRobotCarClass(this.activeVehicle.classId) || this.activeVehicle.exploded) return;
    this.sound.init();
    this.activeVehicle.robotTransformed = !this.activeVehicle.robotTransformed;
    this.sound.playDoorLatch();
    const isRobot = this.activeVehicle.robotTransformed;
    this.missionBanner = {
      title: isRobot
        ? this.language === 'ar'
          ? '🤖 تم التحول إلى وضع الروبوت القتالي!'
          : '🤖 Transformed to Combat Robot Mode!'
        : this.language === 'ar'
          ? '🚗 تم العودة إلى وضع السيارة السريعة!'
          : '🚗 Transformed Back to Car Mode!',
      subtitle: isRobot
        ? this.language === 'ar'
          ? 'تحرك بـ WASD واقفز بـ Space وأطلق صواريخ RPG اللانهائية بالضغط أو زر G!'
          : 'Walk with WASD, Jump with Space, and fire Infinite RPG with Click or G!'
        : this.language === 'ar'
          ? 'السيارة جاهزة للانطلاق بأقصى سرعة في الشوارع.'
          : 'Vehicle ready for high-speed street driving.',
      kind: isRobot ? 'success' : 'info',
    };
    this.bannerTimer = 3.6;
    this.pushHud();
  }

  private activateAutoFlightWaypoint(veh: WorldVehicle): void {
    const isFlightReady =
      veh.classId === 'airplane' || (isFlyingCarClass(veh.classId) && veh.wingsDeployed);
    if (!isFlightReady) return;

    const inAuroria =
      veh.x >= RICH_COUNTRY_BOUNDS.minX &&
      veh.x <= RICH_COUNTRY_BOUNDS.maxX &&
      veh.z >= RICH_COUNTRY_BOUNDS.minZ &&
      veh.z <= RICH_COUNTRY_BOUNDS.maxZ;

    if (!inAuroria) {
      this.customWaypoint = { x: 805, z: -120 };
      this.isAutoFlightWaypoint = true;
      this.autoFlightTargetKind = 'auroria';
      this.gpsLastTargetKey = '';
      this.refreshGpsRoute(true);
      this.missionBanner = {
        title:
          this.language === 'ar'
            ? 'تم تحديد بلد الأثرياء (أوروريا) على الخريطة!'
            : 'Auroria Rich Country Marked on Map!',
        subtitle:
          this.language === 'ar'
            ? 'اتبع الخط السماوي شرقاً عبر البحر للوصول إلى أوروريا.'
            : 'Follow the sky marker east across the sea to Auroria Rich Country!',
        kind: 'success',
      };
    } else {
      this.customWaypoint = { x: 355, z: -310 };
      this.isAutoFlightWaypoint = true;
      this.autoFlightTargetKind = 'mainland';
      this.gpsLastTargetKey = '';
      this.refreshGpsRoute(true);
      this.missionBanner = {
        title:
          this.language === 'ar'
            ? 'تم تحديد المدينة الرئيسية والمطار للعودة!'
            : 'CityWorld Airport Marked for Return!',
        subtitle:
          this.language === 'ar'
            ? 'اتبع المسار غرباً عبر البحر للعودة إلى المدينة الرئيسية.'
            : 'Fly west across the strait to return to CityWorld mainland.',
        kind: 'success',
      };
    }
    this.bannerTimer = 4.5;
  }

  private clearAutoFlightWaypoint(): void {
    if (!this.isAutoFlightWaypoint) return;
    this.isAutoFlightWaypoint = false;
    this.autoFlightTargetKind = null;
    this.customWaypoint = null;
    this.gpsLastTargetKey = '';
    this.refreshGpsRoute(true);
  }

  private onBoardFlightVehicle(veh: WorldVehicle): void {
    if (!canFlyVehicle(veh.classId)) return;
    if (veh.classId === 'airplane' || (isFlyingCarClass(veh.classId) && veh.wingsDeployed)) {
      this.activateAutoFlightWaypoint(veh);
    }
  }

  public toggleFirstPerson(): void {
    if (this.dodge.active || this.shooter.active) return;
    this.sound.init();
    const fp = this.cameraCtrl.toggleFirstPerson(this.activeVehicle?.heading ?? this.player.heading);
    if (!fp && this.activeVehicle) {
      this.activeVehicle.rig.cabinGroup.visible = true;
    }
    this.missionBanner = {
      title:
        this.language === 'ar'
          ? fp
            ? 'منظور الشخص الأول'
            : 'منظور الشخص الثالث'
          : fp
            ? 'First-Person View'
            : 'Third-Person View',
      subtitle:
        this.language === 'ar'
          ? fp
            ? 'اضغط C أو زر الكاميرا للتبديل'
            : 'تمت العودة للمنظور الخارجي'
          : fp
            ? 'Press C or Camera icon anytime to toggle'
            : 'Switched back to chase camera',
      kind: 'info',
    };
    this.bannerTimer = 2.0;
    this.pushHud();
  }

  public setLanguage(lang: Language): void {
    this.language = lang;
    try {
      window.localStorage.setItem('cityworld_lang', lang);
    } catch {
      // ignore storage failure
    }
    this.pushHud();
  }

  public setQualityMode(mode: QualityMode): void {
    this.qualityMode = mode;
    this.applyQualitySettings();
    if (!this.multiplayer.isActive() && !this.localSplit.active && (this.phase !== 'title' || this.hasSavedGame)) {
      this.saveSinglePlayerProgress(false);
    } else {
      this.pushHud();
    }
  }

  public setHyperQualitySettings(patch: Partial<HyperQualitySettings>): void {
    this.hyperSettings = {
      resolutionScale:
        typeof patch.resolutionScale === 'number'
          ? THREE.MathUtils.clamp(patch.resolutionScale, 0.35, 1.0)
          : this.hyperSettings.resolutionScale,
      shadowTier: patch.shadowTier ?? this.hyperSettings.shadowTier,
      reflectionsEnabled:
        typeof patch.reflectionsEnabled === 'boolean'
          ? patch.reflectionsEnabled
          : this.hyperSettings.reflectionsEnabled,
    };
    if (this.qualityMode === 'hyper') {
      this.applyQualitySettings();
    }
    if (!this.multiplayer.isActive() && !this.localSplit.active && (this.phase !== 'title' || this.hasSavedGame)) {
      this.saveSinglePlayerProgress(false);
    } else {
      this.pushHud();
    }
  }

  private applyQualitySettings(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    let targetPr = 1.0;
    let shadowsOn = false;
    let shadowAuto = false;
    let farPlane = 950;
    let trafficCount = 28;
    let pedCount = 28;
    let useEnvIbl = true;
    let hyperShadowSize = this.isMobile ? 1024 : 2048;
    let hyperShadowFrustum = this.isMobile ? 95 : 125;
    let hyperShadowRadius = 1.0;

    switch (this.qualityMode) {
      case 'very_low':
        targetPr = Math.min(dpr, 0.9);
        shadowsOn = false;
        useEnvIbl = false;
        farPlane = 600;
        this.streamRadius = 480;
        this.trafficCullDist = 200;
        this.pedCullDist = 140;
        trafficCount = 16;
        pedCount = 14;
        break;
      case 'low':
        targetPr = Math.min(dpr, 1.15);
        shadowsOn = !this.isSoftwareGl;
        shadowAuto = false;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        farPlane = 780;
        this.streamRadius = 560;
        this.trafficCullDist = 250;
        this.pedCullDist = 175;
        trafficCount = 26;
        pedCount = 20;
        break;
      case 'medium':
        targetPr = Math.min(dpr, 1.35);
        shadowsOn = !this.isSoftwareGl;
        shadowAuto = false;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        farPlane = 950;
        this.streamRadius = 640;
        this.trafficCullDist = 300;
        this.pedCullDist = 200;
        trafficCount = 34;
        pedCount = 28;
        break;
      case 'high':
        targetPr = Math.min(dpr, 1.75);
        shadowsOn = !this.isSoftwareGl;
        shadowAuto = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        farPlane = 1150;
        this.streamRadius = 760;
        this.trafficCullDist = 360;
        this.pedCullDist = 250;
        trafficCount = 40;
        pedCount = 36;
        break;
      case 'ultra':
        targetPr = Math.min(dpr, 2.0);
        shadowsOn = !this.isSoftwareGl;
        shadowAuto = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        farPlane = 1350;
        this.streamRadius = 920;
        this.trafficCullDist = 420;
        this.pedCullDist = 290;
        trafficCount = 44;
        pedCount = 42;
        break;
      case 'hyper': {
        const hs = this.hyperSettings;
        const tNorm = THREE.MathUtils.clamp((hs.resolutionScale - 0.35) / 0.65, 0, 1);
        const maxTex = this.renderer.capabilities?.maxTextureSize || 4096;
        const safeCap = Math.max(1.0, (maxTex * 0.8) / Math.max(w, h, 640));
        const desiredPr = 1.0 + tNorm * Math.max(1.5, Math.min(dpr * 1.1, 1.75));
        targetPr = Math.min(desiredPr, safeCap, 2.75);
        shadowsOn = !this.isSoftwareGl && hs.shadowTier !== 'off';
        shadowAuto = hs.shadowTier !== 'off';
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        if (hs.shadowTier === 'medium') {
          hyperShadowSize = 1024;
          hyperShadowFrustum = 115;
          hyperShadowRadius = 1.2;
        } else if (hs.shadowTier === 'high') {
          hyperShadowSize = 2048;
          hyperShadowFrustum = 140;
          hyperShadowRadius = 1.8;
        } else {
          hyperShadowSize = 4096;
          hyperShadowFrustum = 165;
          hyperShadowRadius = 2.4;
        }
        farPlane = Math.round(1020 + tNorm * 780);
        this.streamRadius = Math.round(720 + tNorm * 430);
        this.trafficCullDist = Math.round(320 + tNorm * 200);
        this.pedCullDist = Math.round(220 + tNorm * 120);
        trafficCount = Math.round(34 + tNorm * 20);
        pedCount = Math.round(30 + tNorm * 20);
        break;
      }
    }

    // Automatic split-screen multi-camera performance scaling (2P, 3P, 4P)
    if (this.localSplit?.active) {
      const pCount = this.localSplit.playerCount;
      if (pCount === 2) {
        targetPr = Math.min(targetPr, 1.15);
        shadowAuto = false;
        farPlane = Math.min(farPlane, 820);
        this.streamRadius = Math.min(this.streamRadius, 520);
        this.trafficCullDist = Math.min(this.trafficCullDist, 230);
        this.pedCullDist = Math.min(this.pedCullDist, 160);
        trafficCount = Math.min(trafficCount, 26);
        pedCount = Math.min(pedCount, 22);
      } else {
        targetPr = Math.min(targetPr, 1.0);
        shadowsOn = false;
        shadowAuto = false;
        farPlane = Math.min(farPlane, 620);
        this.streamRadius = Math.min(this.streamRadius, 430);
        this.trafficCullDist = Math.min(this.trafficCullDist, 175);
        this.pedCullDist = Math.min(this.pedCullDist, 125);
        trafficCount = Math.min(trafficCount, 18);
        pedCount = Math.min(pedCount, 16);
      }
    }

    if (this.shooter?.active) {
      trafficCount = 0;
      pedCount = 0;
    }

    const isHyperMode = this.qualityMode === 'hyper' && !this.isSoftwareGl && !this.localSplit?.active;
    const isHyperReflections = isHyperMode && this.hyperSettings.reflectionsEnabled;

    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : targetPr);
    this.renderer.setSize(w, h, false);
    this.renderer.toneMappingExposure = isHyperReflections ? 1.16 : 1.08;

    this.renderer.shadowMap.enabled = shadowsOn;
    this.weatherTime.setShadowsEnabled(shadowsOn);
    this.weatherTime.setHyperBoost(isHyperReflections);
    this.weatherTime.setShadowConfig(
      isHyperMode ? hyperShadowSize : this.isMobile ? 1024 : 2048,
      isHyperMode ? hyperShadowFrustum : this.isMobile ? 95 : 125,
      isHyperMode ? hyperShadowRadius : 1.0
    );
    this.renderer.shadowMap.autoUpdate = shadowAuto;
    this.renderer.shadowMap.needsUpdate = true;

    this.world.setHyperRealism(isHyperReflections);
    this.vehicleMgr.setHyperMode(isHyperMode);
    this.dodge?.setHyperMode(isHyperMode);
    this.scene.environmentIntensity = isHyperReflections ? 1.48 : 1.0;

    if (isHyperReflections) {
      this.ensureHyperEnv(true);
      this.ensureComposer(w, h, targetPr);
    } else if (useEnvIbl && !this.isSoftwareGl) {
      if (!this.envTexture) {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      }
      this.scene.environment = this.envTexture;
    } else {
      this.scene.environment = null;
    }

    this.traffic.setActiveCount(trafficCount);
    this.pedestrians.setActiveCount(pedCount);

    this.camera.far = farPlane;
    this.camera.updateProjectionMatrix();
    if (this.localSplit?.active) {
      for (const s of this.localSplit.slots) {
        s.camera.far = farPlane;
        s.camera.updateProjectionMatrix();
      }
    }
  }

  private ensureHyperEnv(force = false): void {
    if (this.isSoftwareGl) return;
    const curHour = this.weatherTime.timeHours;
    if (!force && this.hyperEnvTexture && Math.abs(curHour - this.lastHyperEnvHour) < 0.65) {
      return;
    }
    if (!this.hyperEnvScene) {
      this.hyperEnvScene = new THREE.Scene();
      this.hyperSkyMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.BackSide });
      const skySphere = new THREE.Mesh(new THREE.SphereGeometry(28, 16, 12), this.hyperSkyMat);
      this.hyperGroundMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, side: THREE.DoubleSide });
      const groundDisc = new THREE.Mesh(new THREE.CircleGeometry(26, 20), this.hyperGroundMat);
      groundDisc.rotation.x = -Math.PI / 2;
      groundDisc.position.y = -1.5;
      this.hyperSunMat = new THREE.MeshBasicMaterial({ color: 0xfff5e4 });
      this.hyperSunMesh = new THREE.Mesh(new THREE.SphereGeometry(2.6, 12, 12), this.hyperSunMat);
      this.hyperEnvScene.add(skySphere, groundDisc, this.hyperSunMesh);
    }
    this.weatherTime.getSunDirection(this._sunDirTmp);
    this.weatherTime.getSunColor(this._sunColTmp);
    this.weatherTime.getSkyColor(this._skyColTmp);
    const daylight = this.weatherTime.getDaylightFactor();

    if (this.hyperSkyMat) {
      this.hyperSkyMat.color.copy(this._skyColTmp);
    }
    if (this.hyperGroundMat) {
      this.hyperGroundMat.color.setHex(daylight > 0.25 ? 0x475569 : 0x0b1120);
    }
    if (this.hyperSunMesh && this.hyperSunMat) {
      this.hyperSunMesh.position.copy(this._sunDirTmp).multiplyScalar(18);
      this.hyperSunMat.color.copy(this._sunColTmp).multiplyScalar(daylight > 0.15 ? 4.4 : 1.15);
    }

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const nextTex = pmrem.fromScene(this.hyperEnvScene, 0.028).texture;
    pmrem.dispose();
    this.hyperEnvTexture?.dispose();
    this.hyperEnvTexture = nextTex;
    this.scene.environment = nextTex;
    this.lastHyperEnvHour = curHour;
  }

  private ensureComposer(w: number, h: number, pr: number): void {
    if (this.isSoftwareGl) return;
    if (!this.composer) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.26, 0.48, 0.94);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass?.setSize(w, h);
  }

  private cancelTransitions(): void {
    if (this.vehicleDoorTransition) {
      this.vehicleDoorTransition.vehicle.targetDoorOpen = 0;
      this.vehicleDoorTransition = null;
    }
    if (this.portalDoorTransition) {
      this.world.setPortalDoorTarget(this.portalDoorTransition.portal.id, 0);
      this.portalDoorTransition = null;
    }
  }

  private enterPortalImmediate(portal: InteriorPortalDef): void {
    this.activeInterior = portal;
    this.interiors.setActiveInterior(portal.id);
    this.player.inInterior = true;
    this.player.interiorCenterX = portal.interiorCenter.x;
    this.player.interiorCenterZ = portal.interiorCenter.z;
    this.player.interiorFloorY = portal.interiorCenter.y;
    const isHouse = portal.kind === 'house';
    const isPs5Lounge = portal.kind === 'ps5_lounge';
    const tier = portal.houseSizeTier ?? 1;
    this.player.interiorHalfW = isHouse
      ? tier === 1
        ? 8
        : tier === 2
          ? 10
          : tier === 3
            ? 13
            : 16
      : isPs5Lounge
        ? 12
        : 11;
    this.player.interiorHalfD = isHouse ? (tier === 1 ? 8 : tier === 2 ? 10 : tier === 3 ? 12 : 14) : 11;
    this.player.x = portal.interiorCenter.x;
    this.player.y = portal.interiorCenter.y;
    this.player.z = portal.interiorCenter.z + (this.player.interiorHalfD - 3);
    this.player.heading = Math.PI;
    this.player.root.position.set(this.player.x, this.player.y, this.player.z);
    this.player.root.rotation.y = this.player.heading;
    this.cameraCtrl.snapTo(
      this.player.x,
      this.player.y,
      this.player.z,
      this.player.heading,
      true,
      {
        centerX: this.player.interiorCenterX,
        centerZ: this.player.interiorCenterZ,
        halfW: this.player.interiorHalfW + 0.25,
        halfD: this.player.interiorHalfD + 0.25,
      }
    );
    this.sound.playDoorLatch();
    this.pushHud();
  }

  private loadSinglePlayerProgress(): void {
    const saved = loadSinglePlayerSave();
    if (!saved) {
      this.hasSavedGame = false;
      this.lastSavedAt = null;
      return;
    }

    this.hasSavedGame = true;
    this.lastSavedAt = saved.savedAt;
    this.money = saved.money;
    this.devCodeActivated = saved.devCodeActivated;

    this.ownedVehicles = new Set<VehicleClassId>(saved.ownedVehicles);
    this.ownedSkins = new Set<PlayerSkinId>(saved.ownedSkins);
    this.ownedHouses = new Set<string>(saved.ownedHouses);
    this.missions.completedIds = new Set<string>(saved.completedMissionIds);
    this.dodgeBestTimeSec = saved.dodgeBestTimeSec ?? 0;
    this.dodge.syncBestTimeFromSave(this.dodgeBestTimeSec);

    this.player.x = saved.player.x;
    this.player.y = saved.player.y;
    this.player.z = saved.player.z;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.heading = saved.player.heading;
    this.player.health = saved.player.health;
    this.player.armor = saved.player.armor;
    this.player.stamina = saved.player.stamina;
    this.player.root.position.set(this.player.x, this.player.y, this.player.z);
    this.player.root.rotation.y = this.player.heading;
    this.player.applySkin(saved.player.activeSkin);
    this.fpRig.syncSkin(saved.player.activeSkin);

    this.weapons.ownedWeapons = new Set<WeaponId>(saved.weapons.ownedWeapons);
    this.weapons.ammoByWeapon = { ...saved.weapons.ammoByWeapon };
    this.weapons.currentWeapon = saved.weapons.currentWeapon;

    this.weatherTime.timeHours = saved.environment.timeHours;
    this.weatherTime.setWeatherImmediate(saved.environment.weather);
    this.qualityMode = saved.environment.qualityMode;
    if (saved.environment.hyperSettings) {
      this.hyperSettings = { ...saved.environment.hyperSettings };
    }
    this.sound.setMuted(saved.environment.muted);
  }

  private buildSaveSnapshot(): SinglePlayerSaveData {
    let sx = this.activeInterior ? this.activeInterior.exteriorPos.x : this.player.x;
    let sz = this.activeInterior ? this.activeInterior.exteriorPos.z + 3 : this.player.z;
    let sy = groundHeightAt(sx, sz);

    if (sy < -0.25) {
      sx = 0;
      sz = -20;
      sy = groundHeightAt(0, -20);
    }

    return {
      version: 1,
      savedAt: Date.now(),
      money: Math.max(0, Math.round(this.money)),
      devCodeActivated: this.devCodeActivated,
      player: {
        x: sx,
        y: sy,
        z: sz,
        heading: this.player.heading,
        health: Math.max(20, Math.round(this.player.health)),
        armor: Math.max(0, Math.round(this.player.armor)),
        stamina: Math.max(20, Math.round(this.player.stamina)),
        activeSkin: this.player.activeSkin,
      },
      weapons: {
        currentWeapon: this.weapons.currentWeapon,
        ownedWeapons: Array.from(this.weapons.ownedWeapons),
        ammoByWeapon: { ...this.weapons.ammoByWeapon },
      },
      ownedVehicles: Array.from(this.ownedVehicles),
      ownedSkins: Array.from(this.ownedSkins),
      ownedHouses: Array.from(this.ownedHouses),
      completedMissionIds: Array.from(this.missions.completedIds),
      dodgeBestTimeSec: this.dodgeBestTimeSec,
      environment: {
        timeHours: this.weatherTime.timeHours,
        weather: this.weatherTime.weather,
        qualityMode: this.qualityMode,
        hyperSettings: { ...this.hyperSettings },
        muted: this.sound.muted,
      },
    };
  }

  private persistDodgeProgress(): void {
    const snapshot: SinglePlayerSaveData = this.freeRoamBackup
      ? {
          ...this.freeRoamBackup,
          savedAt: Date.now(),
          money: Math.max(0, Math.round(this.money)),
          dodgeBestTimeSec: Math.max(this.freeRoamBackup.dodgeBestTimeSec ?? 0, this.dodgeBestTimeSec),
        }
      : this.buildSaveSnapshot();
    if (this.freeRoamBackup) {
      this.freeRoamBackup.money = snapshot.money;
      this.freeRoamBackup.dodgeBestTimeSec = snapshot.dodgeBestTimeSec;
    }
    if (saveSinglePlayerGame(snapshot)) {
      this.hasSavedGame = true;
      this.lastSavedAt = snapshot.savedAt;
    }
  }

  public saveSinglePlayerProgress(showBanner = true): boolean {
    if (this.multiplayer.isActive() || this.localSplit.active || this.story.active || this.dodge.active) {
      return false;
    }
    const snapshot = this.buildSaveSnapshot();
    const ok = saveSinglePlayerGame(snapshot);
    if (ok) {
      this.hasSavedGame = true;
      this.lastSavedAt = snapshot.savedAt;
      if (showBanner) {
        this.sound.playMissionCue('step');
        this.missionBanner = {
          title: this.language === 'ar' ? 'تم حفظ اللعبة' : 'Game Saved',
          subtitle:
            this.language === 'ar'
              ? `تم حفظ رصيدك ($${this.money.toLocaleString()}) ومهامك (${this.missions.completedIds.size}) وممتلكاتك.`
              : `Saved $${this.money.toLocaleString()}, ${this.missions.completedIds.size} missions & properties.`,
          kind: 'success',
        };
        this.bannerTimer = 3.2;
      }
      this.pushHud();
    }
    return ok;
  }

  public resetSinglePlayerProgress(): void {
    clearSinglePlayerSave();
    this.hasSavedGame = false;
    this.lastSavedAt = null;
    this.autoSaveAccum = 0;

    if (this.player.inInterior && this.activeInterior) {
      this.exitInterior();
    }
    if (this.activeVehicle) {
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
    }

    this.money = 1500;
    this.devCodeActivated = false;
    this.ownedVehicles.clear();
    this.ownedSkins = new Set<PlayerSkinId>(['classic']);
    this.ownedHouses.clear();
    this.world.syncOwnedHouseSigns(this.ownedHouses);
    this.missions.abortMission();
    this.missions.completedIds.clear();
    this.wanted.clearWanted();
    this.customWaypoint = null;
    this.clearAutoFlightWaypoint();

    this.weapons.ownedWeapons = new Set<WeaponId>(['fists', 'pistol']);
    this.weapons.ammoByWeapon = {
      fists: 999,
      pistol: 90,
      smg: 0,
      shotgun: 0,
      rifle: 0,
      rpg: 0,
    };
    this.weapons.currentWeapon = 'pistol';

    this.player.inInterior = false;
    this.player.setRidingPose('none', 0, 0);
    this.player.root.visible = !this.cameraCtrl.firstPerson;
    this.player.x = 0;
    this.player.z = -20;
    this.player.y = groundHeightAt(0, -20);
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.heading = Math.PI;
    this.player.health = this.player.maxHealth;
    this.player.armor = 50;
    this.player.stamina = this.player.maxStamina;
    this.player.root.position.set(this.player.x, this.player.y, this.player.z);
    this.player.root.rotation.y = this.player.heading;
    this.player.applySkin('classic');
    this.fpRig.syncSkin('classic');
    this.weatherTime.timeHours = 10.5;
    this.weatherTime.setWeatherImmediate(Math.random() < 0.05 ? 'snow' : 'clear');
    this.snowFootprints.clear();

    this.missionBanner = {
      title: this.language === 'ar' ? 'تم مسح الحفظ' : 'Save Cleared',
      subtitle:
        this.language === 'ar'
          ? 'بدأت مغامرة جديدة من الصفر في CityWorld.'
          : 'Started a fresh CityWorld adventure.',
      kind: 'info',
    };
    this.bannerTimer = 3.5;
    this.pushHud();
  }

  private getStoryCallbacks(): StoryCallbacks {
    return {
      playPhoneRing: () => this.sound.playPhoneRing(),
      playCashPickup: () => this.sound.playCashPickup(),
      playDoorLatch: () => this.sound.playDoorLatch(),
      playCue: (kind) => this.sound.playMissionCue(kind),
      spawnGetawayCar: (x, z, heading) =>
        this.vehicleMgr.spawnVehicle('story_getaway', 'sports', x, z, heading, 0x991b1b, true),
      removeGetawayCar: (veh) => {
        if (this.activeVehicle === veh) {
          this.activeVehicle.occupiedByPlayer = false;
          this.activeVehicle = null;
          this.player.setRidingPose('none', 0, 0);
        }
        const idx = this.vehicleMgr.vehicles.indexOf(veh);
        if (idx >= 0) {
          this.scene.remove(veh.rig.root);
          veh.rig.dispose();
          this.vehicleMgr.vehicles.splice(idx, 1);
        }
      },
      teleportPlayer: (opts) => {
        if (this.activeVehicle) {
          this.activeVehicle.occupiedByPlayer = false;
          this.activeVehicle.rig.cabinGroup.visible = true;
          this.activeVehicle = null;
        }
        this.activeInterior = null;
        this.interiors.setActiveInterior(null);
        this.player.setRidingPose('none', 0, 0);
        this.player.inInterior = opts.inInterior;
        this.player.interiorCenterX = opts.inInterior ? (opts.interiorCenterX ?? opts.x) : 0;
        this.player.interiorCenterZ = opts.inInterior ? (opts.interiorCenterZ ?? opts.z) : 0;
        this.player.interiorFloorY = opts.interiorFloorY;
        this.player.interiorHalfW = opts.halfW;
        this.player.interiorHalfD = opts.halfD;
        this.player.x = opts.x;
        this.player.y = opts.y;
        this.player.z = opts.z;
        this.player.vx = 0;
        this.player.vy = 0;
        this.player.vz = 0;
        this.player.heading = opts.heading;
        this.player.root.position.set(opts.x, opts.y, opts.z);
        this.player.root.rotation.y = opts.heading;
        this.player.root.visible = !this.cameraCtrl.firstPerson;
        this.cameraCtrl.snapTo(
          opts.x,
          opts.y,
          opts.z,
          opts.heading,
          opts.inInterior,
          opts.inInterior
            ? {
                centerX: this.player.interiorCenterX,
                centerZ: this.player.interiorCenterZ,
                halfW: opts.halfW + 0.25,
                halfD: opts.halfD + 0.25,
              }
            : undefined
        );
      },
      equipStoryPistol: () => {
        this.weapons.ownedWeapons.add('fists');
        this.weapons.ownedWeapons.add('pistol');
        this.weapons.ammoByWeapon.pistol = Math.max(this.weapons.ammoByWeapon.pistol, 90);
        this.weapons.currentWeapon = 'pistol';
      },
      setNightTime: () => {
        this.weatherTime.timeHours = 22.5;
        this.weatherTime.weather = 'clear';
      },
      triggerWantedStars: (stars) => this.wanted.setMinimumStars(stars),
      clearWanted: () => this.wanted.clearWanted(),
      onGuardFireAtPlayer: (ox, oy, oz, dx, dy, dz, hit) => {
        this.weapons.spawnTracer(ox, oy, oz, dx, dy, dz, true);
        this.sound.playGunshot(false);
        if (hit) {
          this.player.applyDamage(5);
          this.cameraCtrl.addShake(0.18);
        }
      },
      awardStoryReward: (amount) => {
        if (!this.storyRewardAwarded) {
          this.storyRewardAwarded = true;
          this.money += amount;
          this.pushHud();
        }
      },
      grantZombieWeaponGear: (weapon, ammo, armor) => {
        this.weapons.ownedWeapons.add('fists');
        this.weapons.ownedWeapons.add(weapon);
        this.weapons.ammoByWeapon[weapon] = (this.weapons.ammoByWeapon[weapon] || 0) + ammo;
        this.weapons.currentWeapon = weapon;
        if (armor > 0) {
          this.player.armor = Math.min(this.player.maxArmor, Math.max(this.player.armor, armor));
        }
        this.pushHud();
      },
      resupplyZombieAmmo: () => {
        if (this.weapons.ownedWeapons.has('pistol')) this.weapons.ammoByWeapon.pistol += 24;
        if (this.weapons.ownedWeapons.has('smg')) this.weapons.ammoByWeapon.smg += 45;
        if (this.weapons.ownedWeapons.has('shotgun')) this.weapons.ammoByWeapon.shotgun += 10;
        if (this.weapons.ownedWeapons.has('rifle')) this.weapons.ammoByWeapon.rifle += 40;
      },
      setZombieApocalypseAtmosphere: () => {
        this.weatherTime.timeHours = 1.4;
        this.weatherTime.weather = 'fog';
      },
      damagePlayerFromZombie: (dmg) => {
        this.sound.playImpact(0.55);
        this.cameraCtrl.addShake(0.35);
        this.player.applyDamage(dmg);
      },
      spawnZombieBloodImpact: (x, y, z) => {
        this.explosions.triggerDustBurst(x, y, z);
      },
      getWorldColliders: () => this.world.colliders,
      onShowBanner: (title, subtitle, kind) => {
        this.missionBanner = { title, subtitle, kind };
        this.bannerTimer = 4.2;
      },
      onHudChanged: () => this.pushHud(),
    };
  }

  private restoreFromStoryMode(awardMoney: boolean, zombieRewardCash = 0): void {
    const cb = this.getStoryCallbacks();
    this.story.abortAndHide(cb);
    const colIdx = this.world.colliders.indexOf(STORY_BANK_COLLIDER);
    if (colIdx >= 0) {
      this.world.colliders.splice(colIdx, 1);
    }
    if (this.activeVehicle) {
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.activeVehicle = null;
    }
    this.activeInterior = null;
    this.interiors.setActiveInterior(null);
    this.wanted.clearWanted();
    this.customWaypoint = null;

    const bonusAmount = awardMoney ? (zombieRewardCash > 0 ? zombieRewardCash : STORY_REWARD_AMOUNT) : 0;

    if (this.freeRoamBackup) {
      const b = this.freeRoamBackup;
      this.money = b.money + bonusAmount;
      this.devCodeActivated = b.devCodeActivated;
      this.ownedVehicles = new Set<VehicleClassId>(b.ownedVehicles);
      this.ownedSkins = new Set<PlayerSkinId>(b.ownedSkins);
      this.ownedHouses = new Set<string>(b.ownedHouses);
      this.missions.completedIds = new Set<string>(b.completedMissionIds);
      this.player.inInterior = false;
      this.player.interiorCenterX = 0;
      this.player.interiorCenterZ = 0;
      this.player.interiorFloorY = 0;
      this.player.interiorHalfW = 11;
      this.player.interiorHalfD = 11;
      this.player.x = b.player.x;
      this.player.y = b.player.y;
      this.player.z = b.player.z;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.vz = 0;
      this.player.heading = b.player.heading;
      this.player.health = this.player.maxHealth;
      this.player.armor = b.player.armor;
      this.player.stamina = this.player.maxStamina;
      this.player.root.position.set(this.player.x, this.player.y, this.player.z);
      this.player.root.rotation.y = this.player.heading;
      this.cameraCtrl.snapTo(this.player.x, this.player.y, this.player.z, this.player.heading, false);
      this.player.applySkin(b.player.activeSkin);
      this.fpRig.syncSkin(b.player.activeSkin);
      this.weapons.ownedWeapons = new Set<WeaponId>(b.weapons.ownedWeapons);
      this.weapons.ammoByWeapon = { ...b.weapons.ammoByWeapon };
      this.weapons.currentWeapon = b.weapons.currentWeapon;
      this.weatherTime.timeHours = b.environment.timeHours;
      this.weatherTime.weather = b.environment.weather;
      this.freeRoamBackup = null;
    } else if (awardMoney && !this.storyRewardAwarded) {
      this.money += bonusAmount;
    }
    this.storyRewardAwarded = false;
    this.world.syncOwnedHouseSigns(this.ownedHouses);
    this.setQualityMode(this.qualityMode);

    if (awardMoney) {
      this.saveSinglePlayerProgress(false);
    }
  }

  public startStoryMode(storyId: StoryId = 'bank_heist'): boolean {
    this.sound.init();
    if (storyId === 'shooter_gun') {
      this.openShooterGunLobby();
      return true;
    }
    if (storyId === 'bank_heist' && this.story.completed) {
      this.missionBanner = {
        title: this.language === 'ar' ? 'القصة مكتملة بالفعل' : 'Story Already Completed',
        subtitle:
          this.language === 'ar'
            ? 'لقد أنهيت طور القصة مسبقاً ولا يمكن إعادته.'
            : 'Story Mode can only be completed once.',
        kind: 'info',
      };
      this.bannerTimer = 3.5;
      this.pushHud();
      return false;
    }

    if (storyId === 'zombie_8095') {
      const remMs = this.story.zombieCooldownUntil - Date.now();
      if (remMs > 0) {
        const mins = Math.ceil(remMs / 60000);
        this.missionBanner = {
          title: this.language === 'ar' ? 'وضع الزومبي مقفل مؤقتاً' : 'Zombie Story on Cooldown',
          subtitle:
            this.language === 'ar'
              ? `يرجى الانتظار ${mins} دقيقة قبل إعادة الدخول لعام 8095.`
              : `Please wait ${mins} min before re-entering Year 8095.`,
          kind: 'info',
        };
        this.bannerTimer = 3.8;
        this.pushHud();
        return false;
      }
    }

    if (this.multiplayer.isActive()) {
      this.multiplayer.leaveSession();
    }
    this.freeRoamBackup = this.buildSaveSnapshot();
    this.storyRewardAwarded = false;
    this.wastedFailedMissionName = null;

    if (this.player.inInterior && this.activeInterior) {
      this.exitInterior();
    }
    if (this.activeVehicle) {
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
    }
    this.missions.abortMission();
    this.wanted.clearWanted();
    this.customWaypoint = null;

    if (storyId === 'bank_heist') {
      if (!this.world.colliders.includes(STORY_BANK_COLLIDER)) {
        this.world.colliders.push(STORY_BANK_COLLIDER);
      }
      this.setQualityMode(this.qualityMode);
    } else {
      // Desolate 8095 world: remove ordinary traffic & pedestrians
      this.traffic.setActiveCount(0);
      this.pedestrians.setActiveCount(0);
    }

    // Keep player's existing money balance visible throughout Story Mode
    this.money = this.freeRoamBackup.money;
    this.ownedVehicles.clear();
    this.ownedHouses.clear();
    this.world.syncOwnedHouseSigns(this.ownedHouses);
    this.missions.completedIds.clear();
    this.player.health = this.player.maxHealth;
    this.player.armor = storyId === 'zombie_8095' ? 0 : 25;
    this.player.stamina = this.player.maxStamina;
    this.player.isSwimming = false;
    this.weapons.ownedWeapons =
      storyId === 'zombie_8095' ? new Set<WeaponId>(['fists']) : new Set<WeaponId>(['fists', 'pistol']);
    this.weapons.ammoByWeapon = {
      fists: 999,
      pistol: storyId === 'zombie_8095' ? 0 : 90,
      smg: 0,
      shotgun: 0,
      rifle: 0,
      rpg: 0,
    };
    this.weapons.currentWeapon = storyId === 'zombie_8095' ? 'fists' : 'pistol';

    this.held.clear();
    this.firingActive = false;
    this.phase = 'playing';

    if (storyId === 'car_dodge') {
      this.dodgeSteerDir = 0;
      this.weatherTime.timeHours = 11.5;
      this.weatherTime.setWeatherImmediate('clear');
      this.dodge.syncBestTimeFromSave(this.dodgeBestTimeSec);
      this.dodge.start(this.camera);
      this.sound.playMissionCue('start');
      this.pushHud();
      return true;
    }

    return this.story.startStory(this.getStoryCallbacks(), this.language, storyId);
  }

  private restartStoryFromBeginning(): void {
    // Keep freeRoamBackup intact so player's Free Roam balance/assets remain safe
    this.storyRewardAwarded = false;
    this.wastedFailedMissionName = null;
    if (this.freeRoamBackup) {
      this.money = this.freeRoamBackup.money;
    }
    if (this.activeVehicle) {
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
    }
    this.activeInterior = null;
    this.interiors.setActiveInterior(null);
    this.missions.abortMission();
    this.wanted.clearWanted();
    this.customWaypoint = null;

    if (!this.world.colliders.includes(STORY_BANK_COLLIDER)) {
      this.world.colliders.push(STORY_BANK_COLLIDER);
    }

    this.player.health = this.player.maxHealth;
    this.player.armor = 25;
    this.player.stamina = this.player.maxStamina;
    this.player.isSwimming = false;
    this.player.setRidingPose('none', 0, 0);
    this.weapons.ownedWeapons = new Set<WeaponId>(['fists', 'pistol']);
    this.weapons.ammoByWeapon = {
      fists: 999,
      pistol: 90,
      smg: 0,
      shotgun: 0,
      rifle: 0,
      rpg: 0,
    };
    this.weapons.currentWeapon = 'pistol';

    this.held.clear();
    this.firingActive = false;
    this.phase = 'playing';
    this.story.handlePlayerWastedInStory(this.getStoryCallbacks(), this.language);
    this.pushHud();
  }

  public advanceStoryDialogue(): void {
    this.sound.init();
    this.story.advanceDialogue(this.getStoryCallbacks());
  }

  public finishStoryToMenu(): void {
    this.restoreFromStoryMode(true);
    this.phase = 'title';
    this.pushHud();
  }

  public finishStoryToFreeRoam(): void {
    this.restoreFromStoryMode(true);
    this.phase = 'playing';
    this.missionBanner = {
      title: this.language === 'ar' ? '+$10,000 مكافأة القصة!' : '+$10,000 Story Reward!',
      subtitle:
        this.language === 'ar'
          ? 'تم إضافة 10,000 دولار إلى رصيدك في اللعب الحر بنجاح.'
          : '$10,000 has been added to your Free Roam balance!',
      kind: 'success',
    };
    this.bannerTimer = 4.5;
    this.pushHud();
  }

  public checkZombiePhoneCalendar(): void {
    this.sound.init();
    this.story.checkZombieCalendar(this.getStoryCallbacks());
  }

  public finishZombiePhoneCutscene(): void {
    this.sound.init();
    this.story.finishZombiePhoneCutscene(this.getStoryCallbacks(), this.language);
  }

  public extractZombieStory(): void {
    this.sound.init();
    this.story.extractZombieRun(this.getStoryCallbacks(), this.language);
  }

  public finishZombieRunToFreeRoam(): void {
    const reward = this.story.zombieExtractedRewardPending;
    this.restoreFromStoryMode(reward > 0, reward);
    this.phase = 'playing';
    this.missionBanner = {
      title: this.language === 'ar' ? `+$${reward.toLocaleString()} غنائم الزومبي!` : `+$${reward.toLocaleString()} Zombie Loot!`,
      subtitle:
        this.language === 'ar'
          ? 'تمت إضافة أموالك إلى رصيد اللعب الحر! وضع الزومبي متاح مجدداً بعد ساعة.'
          : 'Cash added to your Free Roam balance! Zombie Story cools down for 1 hour.',
      kind: 'success',
    };
    this.bannerTimer = 4.5;
    this.pushHud();
  }

  public finishZombieRunToMenu(): void {
    const reward = this.story.zombieExtractedRewardPending;
    this.restoreFromStoryMode(reward > 0, reward);
    this.phase = 'title';
    this.pushHud();
  }

  public exitStoryToMenu(): void {
    this.wastedFailedMissionName = null;
    this.restoreFromStoryMode(false);
    this.phase = 'title';
    this.pushHud();
  }

  public setDodgeSteer(dir: -1 | 0 | 1): void {
    this.dodgeSteerDir = dir;
  }

  public retryDodgeMode(): void {
    if (!this.dodge.active) return;
    this.sound.init();
    this.dodgeSteerDir = 0;
    this.held.clear();
    this.dodge.retry(this.camera);
    this.phase = 'playing';
    this.pushHud();
  }

  public exitDodgeToMenu(): void {
    if (this.freeRoamBackup) {
      this.freeRoamBackup.money = Math.max(this.freeRoamBackup.money, this.money);
      this.freeRoamBackup.dodgeBestTimeSec = Math.max(
        this.freeRoamBackup.dodgeBestTimeSec ?? 0,
        this.dodgeBestTimeSec
      );
    }
    this.dodge.stop();
    this.dodgeSteerDir = 0;
    this.held.clear();
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();
    this.restoreFromStoryMode(false);
    this.phase = 'title';
    this.pushHud();
  }

  public startNewSinglePlayerGame(): void {
    this.sound.init();
    this.wastedFailedMissionName = null;
    if (this.shooter.active) this.exitShooterGunToMenu(false);
    if (this.localSplit.active) this.teardownLocalSplitScreen();
    if (this.dodge.active) {
      this.dodge.stop();
      this.camera.fov = 60;
      this.camera.updateProjectionMatrix();
    }
    if (this.story.active) this.restoreFromStoryMode(false);
    this.resetSinglePlayerProgress();
    this.startGame();
  }

  public startGame(): void {
    this.sound.init();
    this.wastedFailedMissionName = null;
    if (this.shooter.active) this.exitShooterGunToMenu(false);
    if (this.localSplit.active) this.teardownLocalSplitScreen();
    if (this.dodge.active) {
      this.dodge.stop();
      this.camera.fov = 60;
      this.camera.updateProjectionMatrix();
    }
    if (this.story.active) this.restoreFromStoryMode(false);
    const resumed = this.hasSavedGame;
    this.phase = 'playing';
    this.missionBanner = {
      title: resumed
        ? this.language === 'ar'
          ? 'تم استكمال لعبتك المحفوظة'
          : 'Saved Game Loaded'
        : this.language === 'ar'
          ? 'أهلاً بك في CityWorld'
          : 'Welcome to CityWorld',
      subtitle: resumed
        ? this.language === 'ar'
          ? `مرحباً بعودتك! الرصيد $${this.money.toLocaleString()} · المهام المكتملة ${this.missions.completedIds.size}`
          : `Welcome back! $${this.money.toLocaleString()} · ${this.missions.completedIds.size} missions completed.`
        : this.language === 'ar'
          ? 'اسرق أي سيارة في الشارع أو الشرطة، أو استخدم زر البوكس والأسلحة!'
          : 'Steal any street or police car, use the Punch button near people, or fire weapons.',
      kind: resumed ? 'success' : 'info',
    };
    this.bannerTimer = 5.5;
    if (!this.hasSavedGame && !this.multiplayer.isActive()) {
      this.saveSinglePlayerProgress(false);
    } else {
      this.pushHud();
    }
  }

  public openShooterGunLobby(): void {
    this.sound.init();
    if (this.shooter.active) {
      this.exitShooterGunToMenu(false);
    }
    this.shooter.lobbyOpen = true;
    this.shooter.wheelOpen = false;
    this.shooter.finished = false;
    this.pushHud();
  }

  public closeShooterGunLobby(): void {
    this.shooter.lobbyOpen = false;
    this.shooter.wheelOpen = false;
    this.pushHud();
  }

  public setShooterPlayerCount(count: 2 | 3 | 4): void {
    this.shooter.selectedCount = count;
    this.pushHud();
  }

  public startShooterGunWheel(): void {
    this.sound.init();
    const chosenIdx = Math.floor(Math.random() * SHOOTER_MAPS_ORDER.length);
    this.shooter.wheelSpinTarget = SHOOTER_MAPS_ORDER[chosenIdx];
    this.shooter.lobbyOpen = false;
    this.shooter.wheelOpen = true;
    this.sound.playMissionCue('start');
    this.pushHud();
  }

  public launchShooterGunMatch(mapId?: ShooterMapId): void {
    this.cancelTransitions();
    this.sound.init();
    this.wastedFailedMissionName = null;
    if (this.story.active) this.restoreFromStoryMode(false);
    if (this.dodge.active) {
      this.dodge.stop();
      this.camera.fov = 60;
      this.camera.updateProjectionMatrix();
    }
    if (this.multiplayer.isActive()) this.multiplayer.leaveSession();
    if (this.player.inInterior && this.activeInterior) this.exitInterior();
    if (this.activeVehicle) {
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
    }
    this.missions.abortMission();
    this.wanted.clearWanted();
    this.customWaypoint = null;

    if (!this.localSplit.active && !this.splitSingleBackup) {
      this.splitSingleBackup = this.buildSaveSnapshot();
    }

    const chosenMap = mapId ?? this.shooter.wheelSpinTarget;
    const count = this.shooter.selectedCount;

    this.traffic.setActiveCount(0);
    this.pedestrians.setActiveCount(0);

    this.shooter.lobbyOpen = false;
    this.shooter.wheelOpen = false;
    this.shooter.active = true;
    this.shooter.initPlayersForMatch(count);
    this.shooter.loadMap(chosenMap);

    const accent = SHOOTER_MAP_ACCENTS[chosenMap];
    this.weatherTime.timeHours = accent.timeHours;
    this.weatherTime.setWeatherImmediate('clear');

    this.activeSplitSlotForModal = 0;
    this.activeInterior = null;
    this.interiors.setActiveInterior(null);
    this.world.syncOwnedHouseSigns(new Set());
    this.held.clear();
    this.firingActive = false;

    this.localSplit.startSession(count);
    this.configureSlotsForShooterArena();

    this.phase = 'playing';
    this.applyQualitySettings();
    this.sound.playMissionCue('start');
    this.pushHud();
  }

  private configureSlotsForShooterArena(): void {
    const startStage = SHOOTER_WEAPON_LADDER[0];
    const bounds = {
      minX: SHOOTER_ARENA_CX - SHOOTER_ARENA_HALF + 0.5,
      maxX: SHOOTER_ARENA_CX + SHOOTER_ARENA_HALF - 0.5,
      minZ: SHOOTER_ARENA_CZ - SHOOTER_ARENA_HALF + 0.5,
      maxZ: SHOOTER_ARENA_CZ + SHOOTER_ARENA_HALF - 0.5,
      floorY: SHOOTER_ARENA_Y,
      colliders: this.shooter.colliders,
    };

    for (let i = 0; i < this.localSplit.slots.length; i++) {
      const s = this.localSplit.slots[i];
      const sp = this.shooter.spawns[i % Math.max(1, this.shooter.spawns.length)];
      s.dead = false;
      s.respawnTimer = 0;
      s.activeVehicle = null;
      s.passengerOfVehicle = null;
      s.passengerSeatIndex = -1;
      s.activeInterior = null;
      s.customWaypoint = null;
      s.interactionPrompt = null;
      s.interactionKind = null;
      s.wantedStars = 0;
      s.fireCooldown = 0.25;
      s.firingActive = false;
      s.weaponId = startStage.id;

      s.player.arenaBounds = bounds;
      s.player.inInterior = false;
      s.player.isSwimming = false;
      s.player.x = sp.x;
      s.player.y = SHOOTER_ARENA_Y;
      s.player.z = sp.z;
      s.player.vx = 0;
      s.player.vy = 0;
      s.player.vz = 0;
      s.player.heading = sp.heading;
      s.player.health = s.player.maxHealth;
      s.player.armor = 0;
      s.player.stamina = s.player.maxStamina;
      s.player.setRidingPose('none', 0, 0);
      s.player.setHeldWeaponVisual(startStage.id, false);
      s.player.root.position.set(sp.x, SHOOTER_ARENA_Y, sp.z);
      s.player.root.rotation.y = sp.heading;
      s.player.root.visible = true;

      s.camera.near = 0.08;
      s.camera.updateProjectionMatrix();
      s.cameraCtrl.firstPerson = true;
      s.cameraCtrl.snapTo(sp.x, SHOOTER_ARENA_Y, sp.z, sp.heading, false);
      s.cameraCtrl.pitch = 0.0;
      s.fpRig.triggerEquip();
    }
  }

  public rematchShooterGun(): void {
    if (!this.shooter.active) return;
    this.launchShooterGunMatch(this.shooter.mapId);
  }

  public spinNewShooterGunMatch(): void {
    this.shooter.finished = false;
    this.shooter.active = false;
    this.shooter.disposeArena();
    for (const s of this.localSplit.slots) {
      s.player.arenaBounds = null;
    }
    this.teardownLocalSplitScreen();
    this.phase = 'title';
    this.startShooterGunWheel();
  }

  public exitShooterGunToMenu(goTitle = true): void {
    this.shooter.active = false;
    this.shooter.lobbyOpen = false;
    this.shooter.wheelOpen = false;
    this.shooter.finished = false;
    this.shooter.disposeArena();
    for (const s of this.localSplit.slots) {
      s.player.arenaBounds = null;
    }
    this.player.arenaBounds = null;
    this.teardownLocalSplitScreen();
    if (goTitle) {
      this.phase = 'title';
    }
    this.pushHud();
  }

  public startLocalSplitScreen(count: 2 | 3 | 4): void {
    if (this.shooter.active) this.exitShooterGunToMenu(false);
    this.cancelTransitions();
    this.sound.init();
    this.wastedFailedMissionName = null;
    if (this.story.active) this.restoreFromStoryMode(false);
    if (this.multiplayer.isActive()) this.multiplayer.leaveSession();
    if (this.player.inInterior && this.activeInterior) this.exitInterior();
    if (this.activeVehicle) {
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
    }
    this.missions.abortMission();
    this.wanted.clearWanted();
    this.customWaypoint = null;

    if (!this.localSplit.active) {
      this.splitSingleBackup = this.buildSaveSnapshot();
    }

    this.activeSplitSlotForModal = 0;
    this.activeInterior = null;
    this.interiors.setActiveInterior(null);
    this.world.syncOwnedHouseSigns(new Set());
    this.held.clear();
    this.firingActive = false;
    this.localSplit.startSession(count);
    this.phase = 'playing';
    this.applyQualitySettings();
    this.pushHud();
  }

  private teardownLocalSplitScreen(): void {
    if (!this.localSplit.active) return;
    for (const s of this.localSplit.slots) {
      s.player.arenaBounds = null;
    }
    this.player.arenaBounds = null;
    this.localSplit.stopSession();
    this.activeSplitSlotForModal = 0;
    this.activeVehicle = null;
    this.activeInterior = null;
    this.interiors.setActiveInterior(null);
    this.wanted.clearWanted();
    this.held.clear();
    this.firingActive = false;

    const b = this.splitSingleBackup;
    if (b) {
      this.money = b.money;
      this.ownedVehicles = new Set<VehicleClassId>(b.ownedVehicles);
      this.ownedSkins = new Set<PlayerSkinId>(b.ownedSkins);
      this.ownedHouses = new Set<string>(b.ownedHouses);
      this.missions.completedIds = new Set<string>(b.completedMissionIds);
      this.player.inInterior = false;
      this.player.interiorCenterX = 0;
      this.player.interiorCenterZ = 0;
      this.player.interiorFloorY = 0;
      this.player.interiorHalfW = 11;
      this.player.interiorHalfD = 11;
      this.player.isSwimming = false;
      this.player.x = b.player.x;
      this.player.y = b.player.y;
      this.player.z = b.player.z;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.vz = 0;
      this.player.heading = b.player.heading;
      this.player.health = this.player.maxHealth;
      this.player.armor = b.player.armor;
      this.player.stamina = this.player.maxStamina;
      this.player.setRidingPose('none', 0, 0);
      this.player.root.position.set(this.player.x, this.player.y, this.player.z);
      this.player.root.rotation.y = this.player.heading;
      this.player.root.visible = true;
      this.player.applySkin(b.player.activeSkin);
      this.fpRig.syncSkin(b.player.activeSkin);
      this.weapons.ownedWeapons = new Set<WeaponId>(b.weapons.ownedWeapons);
      this.weapons.ammoByWeapon = { ...b.weapons.ammoByWeapon };
      this.weapons.currentWeapon = b.weapons.currentWeapon;
      this.weatherTime.timeHours = b.environment.timeHours;
      this.weatherTime.weather = b.environment.weather;
      this.cameraCtrl.firstPerson = false;
      this.cameraCtrl.snapTo(this.player.x, this.player.y, this.player.z, this.player.heading, false);
      this.splitSingleBackup = null;
    }

    this.world.syncOwnedHouseSigns(this.ownedHouses);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.applyQualitySettings();
  }

  public exitLocalSplitScreen(): void {
    this.teardownLocalSplitScreen();
    this.phase = 'title';
    this.pushHud();
  }

  public setLocalPlayerNames(names: [string, string, string, string]): void {
    this.localSplit.setNames(names);
    this.pushHud();
  }

  public setSplitVirtualInput(slotIdx: number, patch: Partial<LocalSplitPaneInput>): void {
    const slot = this.localSplit.slots[slotIdx];
    if (!slot) return;
    Object.assign(slot.input, patch);
  }

  public rotateSplitCamera(slotIdx: number, dx: number, dy: number): void {
    const slot = this.localSplit.slots[slotIdx];
    if (!slot) return;
    slot.cameraCtrl.rotate(dx, dy);
    slot.manualOrbitTimer = 2.5;
  }

  public zoomSplitCamera(slotIdx: number, deltaY: number): void {
    const slot = this.localSplit.slots[slotIdx];
    if (!slot) return;
    slot.cameraCtrl.zoom(deltaY);
  }

  public setSplitFiring(slotIdx: number, active: boolean): void {
    this.sound.init();
    const slot = this.localSplit.slots[slotIdx];
    if (!slot) return;
    slot.firingActive = active;
    if (active) {
      this.triggerSplitAction(slotIdx, 'fire');
    }
  }

  public openSplitMap(slotIdx = 0): void {
    if (this.shooter.active) return;
    if (!this.localSplit.active) {
      this.toggleMap();
      return;
    }
    this.sound.init();
    const clamped = Math.max(0, Math.min(this.localSplit.slots.length - 1, slotIdx));
    this.activeSplitSlotForModal = clamped;
    this.held.clear();
    this.firingActive = false;
    this.gpsLastTargetKey = '';
    this.refreshGpsRoute(true);
    this.phase = 'map';
    this.pushHud();
  }

  public setActiveSplitSlotForMap(slotIdx: number): void {
    if (!this.localSplit.active || this.shooter.active) return;
    const clamped = Math.max(0, Math.min(this.localSplit.slots.length - 1, slotIdx));
    this.activeSplitSlotForModal = clamped;
    this.gpsLastTargetKey = '';
    this.refreshGpsRoute(true);
    this.pushHud();
  }

  public triggerSplitAction(
    slotIdx: number,
    action:
      | 'jump'
      | 'enter_exit'
      | 'interact'
      | 'punch'
      | 'fire'
      | 'reload'
      | 'cycle_weapon'
      | 'toggle_camera'
      | 'lights'
      | 'horn'
      | 'wings'
      | 'robot'
  ): void {
    this.sound.init();
    const slot = this.localSplit.slots[slotIdx];
    if (!slot || slot.dead || this.phase !== 'playing') return;

    if (this.shooter.active) {
      if (this.shooter.finished) return;
      if (action === 'jump') {
        slot.jumpJustPressed = true;
      } else if (action === 'reload') {
        if (this.shooter.triggerReload(slotIdx)) {
          this.sound.playDoorLatch();
          this.pushHud();
        }
      } else if (action === 'fire' || action === 'punch') {
        this.handleShooterSplitFire(slot);
      }
      return;
    }

    if (action === 'jump') {
      slot.jumpJustPressed = true;
    } else if (action === 'toggle_camera') {
      slot.cameraCtrl.toggleFirstPerson(slot.player.heading);
      this.pushHud();
    } else if (action === 'cycle_weapon') {
      this.localSplit.cycleWeapon(slotIdx);
      this.pushHud();
    } else if (action === 'enter_exit') {
      this.handleSplitEnterExitVehicle(slot);
    } else if (action === 'interact') {
      this.handleSplitInteract(slot);
    } else if (action === 'punch') {
      this.handleSplitPunch(slot);
    } else if (action === 'fire') {
      this.handleSplitFire(slot);
    } else if (action === 'lights' && slot.activeVehicle) {
      slot.activeVehicle.headlightsOn = !slot.activeVehicle.headlightsOn;
      slot.activeVehicle.headlightsManualOverride = true;
      this.sound.playDoorLatch();
    } else if (action === 'horn' && slot.activeVehicle) {
      if (isBicycleClass(slot.activeVehicle.classId)) this.sound.playBikeBell();
      else this.sound.playHorn();
      this.pedestrians.triggerPanicNear(slot.activeVehicle.x, slot.activeVehicle.z, 18);
    } else if (action === 'wings' && slot.activeVehicle && isFlyingCarClass(slot.activeVehicle.classId)) {
      slot.activeVehicle.wingsDeployed = !slot.activeVehicle.wingsDeployed;
      this.sound.playDoorLatch();
    } else if (action === 'robot' && slot.activeVehicle && isRobotCarClass(slot.activeVehicle.classId) && !slot.activeVehicle.exploded) {
      slot.activeVehicle.robotTransformed = !slot.activeVehicle.robotTransformed;
      this.sound.playDoorLatch();
    }
  }

  public openMultiplayerLobby(): void {
    this.sound.init();
    if (this.shooter.active) this.exitShooterGunToMenu(false);
    if (this.localSplit.active) this.teardownLocalSplitScreen();
    if (this.story.active) this.restoreFromStoryMode(false);
    this.phase = 'multiplayer_lobby';
    this.held.clear();
    this.firingActive = false;
    this.pushHud();
    void this.multiplayer.refreshSessions();
  }

  public async refreshMultiplayerSessions(): Promise<void> {
    await this.multiplayer.refreshSessions();
  }

  public async setMultiplayerServerUrl(url: string): Promise<boolean> {
    return this.multiplayer.setServerUrl(url);
  }

  public async startP2PHost(sessionName: string, maxPlayers: number): Promise<{ ok: boolean; inviteCode: string }> {
    this.sound.init();
    return this.multiplayer.startP2PHost(sessionName, maxPlayers);
  }

  public async createP2PExtraInvite(): Promise<string> {
    return this.multiplayer.createP2PExtraInvite();
  }

  public async acceptP2PReply(replyCode: string): Promise<{ ok: boolean; error?: string }> {
    return this.multiplayer.acceptP2PReply(replyCode);
  }

  public async joinP2PWithInvite(inviteCode: string): Promise<{ ok: boolean; replyCode: string; error?: string }> {
    this.sound.init();
    return this.multiplayer.joinP2PWithInvite(inviteCode);
  }

  public async createMultiplayerSession(sessionName: string, maxPlayers: number): Promise<boolean> {
    this.sound.init();
    const ok = await this.multiplayer.createSession(sessionName, maxPlayers);
    if (ok) {
      this.phase = 'playing';
      this.pushHud();
    }
    return ok;
  }

  public async joinMultiplayerSession(options: { sessionId?: string; sessionCode?: string }): Promise<boolean> {
    this.sound.init();
    const ok = await this.multiplayer.joinSession(options);
    if (ok) {
      this.phase = 'playing';
      this.pushHud();
    }
    return ok;
  }

  public leaveMultiplayerSession(): void {
    this.multiplayer.leaveSession();
    this.phase = 'playing';
    this.missionBanner = {
      title: this.language === 'ar' ? 'تمت العودة للعب الفردي' : 'Returned to Single Player',
      subtitle:
        this.language === 'ar'
          ? 'أنت الآن تلعب أوفلاين بالكامل.'
          : 'You are now back in Offline Single Player mode.',
      kind: 'info',
    };
    this.bannerTimer = 3.2;
    this.pushHud();
  }

  public changeMultiplayerName(name: string): void {
    this.multiplayer.changeName(name);
  }

  public setMultiplayerSettings(patch: {
    networkQuality?: NetworkQualityMode;
    region?: ServerRegionId;
    mpAudioEnabled?: boolean;
  }): void {
    this.multiplayer.updateSettings(patch);
  }

  public setPhase(next: GamePhase): void {
    if (next === 'title') {
      this.cancelTransitions();
    }
    this.phase = next;
    this.held.clear();
    this.firingActive = false;
    this.dodgeSteerDir = 0;
    if (this.localSplit.active) {
      for (const s of this.localSplit.slots) {
        s.firingActive = false;
        s.jumpJustPressed = false;
        s.input.moveX = 0;
        s.input.moveY = 0;
        s.input.throttle = 0;
        s.input.steer = 0;
        s.input.climb = 0;
        s.input.handbrake = false;
      }
    }
    this.pushHud();
  }

  public togglePause(): void {
    if (this.phase === 'playing') this.setPhase('paused');
    else if (
      this.phase === 'paused' ||
      this.phase === 'map' ||
      this.phase === 'interior_shop' ||
      this.phase === 'phone' ||
      this.phase === 'backpack' ||
      this.phase === 'multiplayer_lobby' ||
      this.phase === 'ps5_console'
    ) {
      this.setPhase('playing');
    }
  }

  public toggleMap(): void {
    if (this.dodge.active || this.shooter.active) return;
    if (this.phase === 'playing') this.setPhase('map');
    else if (this.phase === 'map') this.setPhase('playing');
  }

  public togglePhone(): void {
    if (this.story.active || this.dodge.active || this.shooter.active) return;
    if (this.phase === 'playing') this.setPhase('phone');
    else if (this.phase === 'phone') this.setPhase('playing');
  }

  public toggleBackpack(): void {
    if (this.story.active || this.dodge.active || this.shooter.active) return;
    if (this.phase === 'playing') this.setPhase('backpack');
    else if (this.phase === 'backpack') this.setPhase('playing');
  }

  public equipSkin(skinId: PlayerSkinId): void {
    if (!this.ownedSkins.has(skinId)) return;
    this.player.applySkin(skinId);
    this.fpRig.syncSkin(skinId);
    this.sound.playMissionCue('step');
    const skin = PLAYER_SKINS[skinId];
    this.missionBanner = {
      title: this.language === 'ar' ? skin.nameAr : skin.name,
      subtitle: this.language === 'ar' ? 'تم ارتداء السكن الجديد!' : 'Skin equipped!',
      kind: 'success',
    };
    this.bannerTimer = 2.8;
    this.saveSinglePlayerProgress(false);
    this.pushHud();
  }

  public summonOwnedVehicle(classId: VehicleClassId): void {
    if (!this.ownedVehicles.has(classId)) return;
    this.sound.init();

    if (this.player.inInterior && this.activeInterior) {
      this.exitInterior();
    }

    if (this.multiplayer.passenger.role === 'passenger') {
      this.multiplayer.exitPassengerVehicle();
    }
    if (this.activeVehicle) {
      const exitedVehId = this.activeVehicle.id;
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.player.setRidingPose('none', 0, 0);
      this.player.root.visible = !this.cameraCtrl.firstPerson;
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
      this.multiplayer.notifyVehicleExited(exitedVehId, this.player.x, this.player.y, this.player.z);
    }

    // Keep at most 3 previously delivered phone vehicles
    const summoned = this.vehicleMgr.vehicles.filter((v) => v.id.startsWith('phone_') && !v.occupiedByPlayer);
    if (summoned.length >= 3) {
      const oldest = summoned[0];
      const idx = this.vehicleMgr.vehicles.indexOf(oldest);
      if (idx >= 0) {
        this.scene.remove(oldest.rig.root);
        oldest.rig.dispose();
        this.vehicleMgr.vehicles.splice(idx, 1);
      }
    }

    const safe = findSafeVehicleSpawnNearPlayer(
      this.player.x,
      this.player.y,
      this.player.z,
      this.player.heading,
      classId,
      this.world.colliders,
      this.vehicleMgr.vehicles,
      this.traffic.agents
    );

    this.vehicleMgr.spawnVehicle(`phone_${Date.now()}`, classId, safe.x, safe.z, safe.heading);
    const spec = VEHICLE_CATALOG[classId];
    this.sound.playMissionCue('step');
    this.phase = 'playing';
    this.missionBanner = {
      title: this.language === 'ar' ? spec.nameAr : spec.name,
      subtitle:
        this.language === 'ar'
          ? 'تم إحضار سيارتك في مكان آمن قريب منك!'
          : 'Your vehicle has been safely delivered nearby!',
      kind: 'success',
    };
    this.bannerTimer = 3.5;
    this.pushHud();
  }

  public redeemSecretCode(rawCode: string): { ok: boolean; message: string } {
    const code = rawCode.trim();
    if (code !== 'MUHAMMD8') {
      return {
        ok: false,
        message: this.language === 'ar' ? 'الكود غير صحيح! جرب الكود المخصص.' : 'Invalid code! Access denied.',
      };
    }

    this.sound.init();
    this.devCodeActivated = true;
    this.money = Math.max(this.money, 1_000_000);
    this.player.health = this.player.maxHealth;
    this.player.armor = this.player.maxArmor;
    this.player.stamina = this.player.maxStamina;

    (['pistol', 'smg', 'shotgun', 'rifle', 'rpg'] as WeaponId[]).forEach((w) => {
      this.weapons.ownedWeapons.add(w);
      this.weapons.ammoByWeapon[w] = w === 'rpg' ? 99 : 999;
    });
    this.weapons.ownedWeapons.add('fists');

    PLAYER_SKIN_LIST.forEach((s) => this.ownedSkins.add(s.id));
    INTERIOR_PORTALS.filter((p) => p.kind === 'house').forEach((p) => this.ownedHouses.add(p.id));
    this.world.syncOwnedHouseSigns(this.ownedHouses);
    (Object.keys(VEHICLE_CATALOG) as VehicleClassId[]).forEach((v) => this.ownedVehicles.add(v));

    this.sound.playMissionCue('success');
    this.missionBanner = {
      title: this.language === 'ar' ? 'تم تفعيل كود المطورين MUHAMMD8!' : 'Developer Code MUHAMMD8 Activated!',
      subtitle:
        this.language === 'ar'
          ? 'تم منحك $1,000,000 وفتح جميع السيارات والطائرات والأسلحة والسكنات والبيوت!'
          : '$1,000,000 added & all vehicles, weapons, skins, and houses unlocked!',
      kind: 'success',
    };
    this.bannerTimer = 5.0;
    this.saveSinglePlayerProgress(false);
    this.pushHud();

    return {
      ok: true,
      message:
        this.language === 'ar'
          ? 'تم التفعيل بنجاح! لديك الآن $1,000,000 وكل شيء مفتوح في الهاتف والحقيبة.'
          : 'Unlocked! $1,000,000 & all vehicles, skins, weapons, and houses are yours.',
    };
  }

  public teleportToHouse(houseId: string): void {
    if (!this.ownedHouses.has(houseId)) return;
    const portal = INTERIOR_PORTALS.find((p) => p.id === houseId && p.kind === 'house');
    if (!portal) return;

    this.sound.init();
    if (this.player.inInterior && this.activeInterior) {
      this.exitInterior();
    }
    if (this.multiplayer.passenger.role === 'passenger') {
      this.multiplayer.exitPassengerVehicle();
    }
    if (this.activeVehicle) {
      const exitedVehId = this.activeVehicle.id;
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
      this.multiplayer.notifyVehicleExited(exitedVehId, this.player.x, this.player.y, this.player.z);
    }

    this.player.inInterior = false;
    this.player.setRidingPose('none', 0, 0);
    this.player.root.visible = !this.cameraCtrl.firstPerson;
    this.player.x = portal.exteriorPos.x;
    this.player.z = portal.exteriorPos.z + 2.8;
    this.player.y = groundHeightAt(this.player.x, this.player.z);
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.heading = Math.PI;
    this.cameraCtrl.yaw = this.cameraCtrl.firstPerson ? 0 : 0;

    if (
      this.customWaypoint &&
      Math.hypot(this.customWaypoint.x - portal.exteriorPos.x, this.customWaypoint.z - portal.exteriorPos.z) < 20
    ) {
      this.customWaypoint = null;
    }

    this.phase = 'playing';
    this.sound.playMissionCue('step');
    const hName = this.language === 'ar' ? portal.nameAr : portal.name;
    this.missionBanner = {
      title: hName,
      subtitle:
        this.language === 'ar'
          ? 'تم الانتقال الفوري إلى منزلك! اضغط E للدخول.'
          : 'Teleported to your home! Press E to step inside.',
      kind: 'success',
    };
    this.bannerTimer = 3.5;
    this.pushHud();
  }

  public setCustomWaypoint(pt: { x: number; z: number } | null): void {
    if (this.localSplit.active) {
      const slot = this.localSplit.slots[this.activeSplitSlotForModal] ?? this.localSplit.slots[0];
      if (slot) {
        slot.customWaypoint = pt;
      }
      this.gpsLastTargetKey = '';
      this.refreshGpsRoute(true);
      this.pushHud();
      return;
    }
    this.customWaypoint = pt;
    this.isAutoFlightWaypoint = false;
    this.autoFlightTargetKind = null;
    this.gpsLastTargetKey = '';
    this.refreshGpsRoute(true);
    this.pushHud();
  }

  public cycleWeather(): void {
    this.weatherTime.cycleWeather();
    if (!this.multiplayer.isActive() && this.hasSavedGame) this.saveSinglePlayerProgress(false);
    else this.pushHud();
  }

  public advanceTimePreset(): void {
    this.weatherTime.advanceTimePreset();
    if (!this.multiplayer.isActive() && this.hasSavedGame) this.saveSinglePlayerProgress(false);
    else this.pushHud();
  }

  public toggleMute(): void {
    this.sound.init();
    this.sound.toggleMute();
    if (!this.multiplayer.isActive() && this.hasSavedGame) this.saveSinglePlayerProgress(false);
    else this.pushHud();
  }

  public startMissionById(id: string): void {
    this.sound.init();
    this.wastedFailedMissionName = null;
    if (this.missions.activeMission) {
      this.missions.abortMission();
    }
    const ok = this.missions.startMission(
      id,
      (stars) => this.wanted.addCrimeHeat(stars * 95),
      () => this.sound.playMissionCue('start')
    );
    if (ok && this.missions.activeMission) {
      const m = this.missions.activeMission;
      this.missionBanner = {
        title: this.language === 'ar' ? m.titleAr : m.title,
        subtitle: this.language === 'ar' ? m.steps[0].descriptionAr : m.steps[0].description,
        kind: 'info',
      };
      this.bannerTimer = 4.5;
      if (this.phase !== 'playing') this.phase = 'playing';
      this.pushHud();
    }
  }

  public abortActiveMission(): void {
    this.missions.abortMission();
    this.pushHud();
  }

  private isSleepBlockedByPoliceMission(): boolean {
    const active = this.missions.activeMission;
    if (!active) return false;
    return active.id === 'heatwave_escape' || active.steps.some((s) => s.type === 'evade_police');
  }

  private syncSplitHouseSigns(): void {
    const combined = new Set<string>();
    for (const s of this.localSplit.slots) {
      s.ownedHouses.forEach((id) => combined.add(id));
    }
    this.world.syncOwnedHouseSigns(combined);
  }

  public executeInteriorAction(actionId: string): void {
    const splitSlot = this.localSplit.active
      ? (this.localSplit.slots[this.activeSplitSlotForModal] ?? null)
      : null;
    const currentInterior = splitSlot ? splitSlot.activeInterior : this.activeInterior;
    if (!currentInterior) return;
    const action = currentInterior.shopActions.find((a) => a.id === actionId);
    if (!action) return;

    const targetPlayer = splitSlot ? splitSlot.player : this.player;
    const targetOwnedSkins = splitSlot ? splitSlot.ownedSkins : this.ownedSkins;
    const targetOwnedHouses = splitSlot ? splitSlot.ownedHouses : this.ownedHouses;
    const targetOwnedVehicles = splitSlot ? splitSlot.ownedVehicles : this.ownedVehicles;
    const targetOwnedWeapons = splitSlot ? splitSlot.ownedWeapons : this.weapons.ownedWeapons;
    const targetAmmo = splitSlot ? splitSlot.ammoByWeapon : this.weapons.ammoByWeapon;
    const getBalance = () => (splitSlot ? splitSlot.money : this.money);
    const addBalance = (delta: number) => {
      if (splitSlot) splitSlot.money += delta;
      else this.money += delta;
    };

    if (actionId === 'play_ps5') {
      this.startPs5Session();
      return;
    }

    // Check if buying a skin already owned -> free equip without charging
    if (actionId.startsWith('buy_skin_')) {
      const skinId = actionId.replace('buy_skin_', '') as PlayerSkinId;
      if (targetOwnedSkins.has(skinId)) {
        targetPlayer.applySkin(skinId);
        if (splitSlot) splitSlot.fpRig.syncSkin(skinId);
        else this.fpRig.syncSkin(skinId);
        this.sound.playMissionCue('step');
        this.missionBanner = {
          title: this.language === 'ar' ? action.labelAr : action.label,
          subtitle: this.language === 'ar' ? 'تم تجهيز السكن المملوك!' : 'Owned skin equipped!',
          kind: 'success',
        };
        this.bannerTimer = 3.0;
        this.pushHud();
        return;
      }
    }

    if (actionId === 'buy_house') {
      if (targetOwnedHouses.has(currentInterior.id)) {
        this.missionBanner = {
          title: this.language === 'ar' ? currentInterior.nameAr : currentInterior.name,
          subtitle: this.language === 'ar' ? 'أنت تمتلك هذا المنزل بالفعل!' : 'You already own this home!',
          kind: 'info',
        };
        this.bannerTimer = 2.8;
        this.pushHud();
        return;
      }
    }

    if ((actionId === 'house_eat' || actionId === 'house_sleep') && !targetOwnedHouses.has(currentInterior.id)) {
      this.missionBanner = {
        title: this.language === 'ar' ? 'يجب شراء المنزل أولاً' : 'Home Ownership Required',
        subtitle:
          this.language === 'ar'
            ? 'قم بشراء هذا المنزل أولاً لتتمكن من الأكل والنوم بداخله.'
            : 'Buy this house first to eat and sleep inside.',
        kind: 'fail',
      };
      this.bannerTimer = 3.2;
      this.pushHud();
      return;
    }

    if (actionId === 'house_sleep' && !this.localSplit.active && this.isSleepBlockedByPoliceMission()) {
      this.missionBanner = {
        title: this.language === 'ar' ? 'لا يمكنك النوم الآن!' : 'Cannot Sleep Now!',
        subtitle:
          this.language === 'ar'
            ? 'لا يمكنك النوم أثناء مهمة مطاردة الشرطة — اهرب من الشرطة أولاً!'
            : 'Cannot sleep during the Police Chase mission — lose the cops first!',
        kind: 'fail',
      };
      this.bannerTimer = 3.4;
      this.pushHud();
      return;
    }

    if (getBalance() < action.cost) {
      this.missionBanner = {
        title: this.language === 'ar' ? 'الرصيد غير كافٍ' : 'Insufficient Funds',
        subtitle: this.language === 'ar' ? `يتطلب $${action.cost}` : `Requires $${action.cost}`,
        kind: 'fail',
      };
      this.bannerTimer = 3.0;
      this.pushHud();
      return;
    }

    addBalance(-action.cost);
    if (actionId === 'buy_house') {
      targetOwnedHouses.add(currentInterior.id);
      if (splitSlot) this.syncSplitHouseSigns();
      else this.world.syncOwnedHouseSigns(this.ownedHouses);
    } else if (actionId === 'house_eat') {
      targetPlayer.health = Math.min(targetPlayer.maxHealth, targetPlayer.health + 60);
      targetPlayer.stamina = targetPlayer.maxStamina;
    } else if (actionId === 'house_sleep') {
      targetPlayer.health = targetPlayer.maxHealth;
      targetPlayer.stamina = targetPlayer.maxStamina;
      if (splitSlot) {
        splitSlot.wantedStars = 0;
        if (this.localSplit.slots.every((sl) => sl.wantedStars === 0)) {
          this.wanted.clearWanted();
        }
      } else {
        this.wanted.clearWanted();
      }
      this.weatherTime.sleepAdvanceHours(7);
    } else if (actionId === 'repair_armor' || actionId === 'buy_armor') {
      targetPlayer.health = targetPlayer.maxHealth;
      targetPlayer.armor = targetPlayer.maxArmor;
    } else if (actionId === 'buy_energy_drink') {
      targetPlayer.stamina = targetPlayer.maxStamina;
    } else if (actionId.startsWith('ps5_snack_') || actionId.startsWith('ps5_drink_')) {
      targetPlayer.health = Math.min(targetPlayer.maxHealth, targetPlayer.health + 20);
      targetPlayer.stamina = Math.min(targetPlayer.maxStamina, targetPlayer.stamina + 20);
    } else if (actionId === 'buy_hot_meal') {
      targetPlayer.health = Math.min(targetPlayer.maxHealth, targetPlayer.health + 45);
    } else if (actionId === 'buy_medkit') {
      targetPlayer.health = targetPlayer.maxHealth;
    } else if (actionId === 'buy_light_vest') {
      targetPlayer.armor = Math.min(targetPlayer.maxArmor, targetPlayer.armor + 60);
    } else if (actionId === 'buy_ammo_rpg' || actionId === 'buy_weapon_ammo_crate') {
      if (splitSlot) {
        targetAmmo.pistol = Math.max(targetAmmo.pistol, 120) + 45;
        targetAmmo.smg = Math.max(targetAmmo.smg, 120) + 90;
        targetAmmo.shotgun = Math.max(targetAmmo.shotgun, 24) + 18;
        targetAmmo.rifle = Math.max(targetAmmo.rifle, 90) + 60;
        targetAmmo.rpg += 6;
      } else {
        this.weapons.addSupermarketAmmoPack();
      }
    } else if (actionId === 'buy_weapon_pistol') {
      if (splitSlot) {
        targetOwnedWeapons.add('pistol');
        targetAmmo.pistol += 90;
        splitSlot.weaponId = 'pistol';
      } else {
        this.weapons.unlockOrRefillWeapon('pistol', 90);
      }
    } else if (actionId === 'buy_weapon_smg') {
      if (splitSlot) {
        targetOwnedWeapons.add('smg');
        targetAmmo.smg += 180;
        splitSlot.weaponId = 'smg';
      } else {
        this.weapons.unlockOrRefillWeapon('smg', 180);
      }
    } else if (actionId === 'buy_weapon_shotgun') {
      if (splitSlot) {
        targetOwnedWeapons.add('shotgun');
        targetAmmo.shotgun += 36;
        splitSlot.weaponId = 'shotgun';
      } else {
        this.weapons.unlockOrRefillWeapon('shotgun', 36);
      }
    } else if (actionId === 'buy_weapon_rifle') {
      if (splitSlot) {
        targetOwnedWeapons.add('rifle');
        targetAmmo.rifle += 150;
        splitSlot.weaponId = 'rifle';
      } else {
        this.weapons.unlockOrRefillWeapon('rifle', 150);
      }
    } else if (actionId === 'buy_weapon_rpg') {
      if (splitSlot) {
        targetOwnedWeapons.add('rpg');
        targetAmmo.rpg += 6;
        splitSlot.weaponId = 'rpg';
      } else {
        this.weapons.unlockOrRefillWeapon('rpg', 6);
      }
    } else if (actionId.startsWith('buy_skin_')) {
      const skinId = actionId.replace('buy_skin_', '') as PlayerSkinId;
      targetOwnedSkins.add(skinId);
      targetPlayer.applySkin(skinId);
      if (splitSlot) splitSlot.fpRig.syncSkin(skinId);
      else this.fpRig.syncSkin(skinId);
    } else if (actionId === 'collect_dividend') {
      addBalance(350);
    } else if (actionId === 'clear_wanted') {
      if (splitSlot) {
        splitSlot.wantedStars = 0;
        if (this.localSplit.slots.every((sl) => sl.wantedStars === 0)) {
          this.wanted.clearWanted();
        }
      } else {
        this.wanted.clearWanted();
      }
    } else if (actionId === 'rest_heal') {
      targetPlayer.health = targetPlayer.maxHealth;
      targetPlayer.stamina = targetPlayer.maxStamina;
      if (splitSlot) {
        splitSlot.wantedStars = 0;
        if (this.localSplit.slots.every((sl) => sl.wantedStars === 0)) {
          this.wanted.clearWanted();
        }
      } else {
        this.wanted.clearWanted();
      }
    } else if (actionId.startsWith('spawn_') || actionId.startsWith('buy_car_')) {
      const clsMap: Record<string, VehicleClassId> = {
        spawn_supercar: 'supercar',
        spawn_sports: 'sports',
        spawn_luxury: 'luxury',
        spawn_moto: 'motorcycle',
        spawn_suv: 'suv',
        spawn_speed_bike: 'speed_bicycle',
        buy_car_compact: 'compact',
        buy_car_sedan: 'sedan',
        buy_car_suv: 'suv',
        buy_car_city_kei: 'city_kei',
        buy_car_classic_beetle: 'classic_beetle',
        buy_car_estate_wagon: 'estate_wagon',
        buy_car_family_minivan: 'family_minivan',
        buy_car_offroad_jeep: 'offroad_jeep',
        buy_car_executive_limo: 'executive_limo',
        buy_car_utility_camper: 'utility_camper',
        buy_car_motorcycle: 'motorcycle',
        buy_car_muscle: 'muscle',
        buy_car_sports: 'sports',
        buy_car_luxury: 'luxury',
        buy_car_supercar: 'supercar',
        buy_car_hyper_viper: 'hyper_viper',
        buy_car_track_phantom: 'track_phantom',
        buy_car_nova_x: 'nova_x',
        buy_car_voxel_bugatti_vgt: 'voxel_bugatti_vgt',
        buy_car_voxel_jesko: 'voxel_jesko',
        buy_car_voxel_bolide: 'voxel_bolide',
        buy_car_voxel_revuelto: 'voxel_revuelto',
        buy_car_voxel_centenario: 'voxel_centenario',
        buy_car_voxel_sesto: 'voxel_sesto',
        buy_car_airplane: 'airplane',
        buy_car_gold_wing_coupe: 'gold_wing_coupe',
        buy_car_gold_wing_hyper: 'gold_wing_hyper',
        buy_car_gold_wing_sovereign: 'gold_wing_sovereign',
        buy_car_mech_titan: 'mech_titan',
        buy_car_mech_viper: 'mech_viper',
        buy_car_mech_striker: 'mech_striker',
        buy_car_mech_phantom: 'mech_phantom',
        buy_car_mech_omega: 'mech_omega',
      };
      const cls = clsMap[actionId] ?? 'sports';
      targetOwnedVehicles.add(cls);
      const ext = currentInterior.exteriorPos;
      const spawnZOffset = currentInterior.kind === 'garage' || currentInterior.kind === 'supermarket' ? 6 : -6;
      if (splitSlot) {
        this.exitSplitInterior(splitSlot);
      } else {
        this.exitInterior();
      }
      const safe = findSafeVehicleSpawnNearPlayer(
        ext.x,
        ext.y,
        ext.z + spawnZOffset,
        Math.PI,
        cls,
        this.world.colliders,
        this.vehicleMgr.vehicles,
        this.traffic.agents
      );
      this.vehicleMgr.spawnVehicle(`bought_${Date.now()}`, cls, safe.x, safe.z, safe.heading);
    }

    this.sound.playMissionCue('step');
    this.missionBanner = {
      title: this.language === 'ar' ? action.labelAr : action.label,
      subtitle:
        actionId === 'buy_house'
          ? this.language === 'ar'
            ? 'أصبح المنزل ملكك! يمكنك الأكل والنوم بداخله في أي وقت.'
            : 'Property purchased! Eat and sleep inside anytime.'
          : actionId === 'house_eat'
            ? this.language === 'ar'
              ? 'تناولت وجبة شهية! تم شحن الصحة والطاقة.'
              : 'Meal enjoyed! Health & stamina restored.'
            : actionId === 'house_sleep'
              ? this.language === 'ar'
                ? 'نمت جيداً (+7 ساعات)! صحة كاملة وإزالة الشرطة.'
                : 'Slept 7 hours! Full health & wanted cleared.'
              : actionId.startsWith('buy_skin_')
                ? this.language === 'ar'
                  ? 'تم الشراء! يمكنك التبديل بين السكنات من الحقيبة.'
                  : 'Purchased! Swap skins anytime in your Backpack.'
                : actionId.startsWith('ps5_snack_') || actionId.startsWith('ps5_drink_')
                  ? this.language === 'ar'
                    ? 'تم الشراء ($1)! +20 صحة و +20 طاقة.'
                    : 'Purchased ($1)! +20 Health & +20 Stamina.'
                  : actionId.startsWith('buy_car_') || actionId.startsWith('spawn_')
                    ? this.language === 'ar'
                      ? 'تم الشراء بنجاح! السيارة جاهزة أمام الباب.'
                      : 'Purchased! Your new vehicle is parked outside.'
                    : this.language === 'ar'
                      ? 'تمت العملية بنجاح!'
                      : 'Transaction complete!',
      kind: 'success',
    };
    this.bannerTimer = 3.4;
    if (!splitSlot) {
      this.saveSinglePlayerProgress(false);
    }
    this.pushHud();
  }

  public exitInterior(): void {
    if (this.localSplit.active) {
      const slot = this.localSplit.slots[this.activeSplitSlotForModal];
      if (slot) this.exitSplitInterior(slot);
      return;
    }
    if (!this.activeInterior) return;
    const exitedPortal = this.activeInterior;
    const ext = exitedPortal.exteriorPos;
    const kind = exitedPortal.kind;
    const exitOffsetZ = kind === 'gunshop' || kind === 'skins' || kind === 'dealership' ? -3.2 : 3.2;
    const doorStepZ = kind === 'gunshop' || kind === 'skins' || kind === 'dealership' ? 1.1 : -1.1;
    const useHyperDoorAnim =
      this.qualityMode === 'hyper' && !this.story.active && !this.portalDoorTransition;

    this.player.inInterior = false;
    this.player.interiorCenterX = 0;
    this.player.interiorCenterZ = 0;
    this.player.interiorFloorY = 0;
    this.player.interiorHalfW = 11;
    this.player.interiorHalfD = 11;
    this.activeInterior = null;
    this.interiors.setActiveInterior(null);
    this.phase = 'playing';
    this.sound.playDoorLatch();

    if (useHyperDoorAnim) {
      const exitHeading = exitOffsetZ >= 0 ? 0 : Math.PI;
      this.player.x = ext.x;
      this.player.y = ext.y;
      this.player.z = ext.z + doorStepZ;
      this.player.heading = exitHeading;
      this.player.root.position.set(this.player.x, this.player.y, this.player.z);
      this.player.root.rotation.y = exitHeading;
      this.cameraCtrl.snapTo(this.player.x, this.player.y, this.player.z, exitHeading, false);
      this.world.setPortalDoorTarget(exitedPortal.id, 1);
      this.portalDoorTransition = {
        mode: 'exit',
        portal: exitedPortal,
        elapsed: 0,
        duration: 0.42,
        startX: this.player.x,
        startY: this.player.y,
        startZ: this.player.z,
        endX: ext.x,
        endY: ext.y,
        endZ: ext.z + exitOffsetZ,
        heading: exitHeading,
      };
    } else {
      this.player.x = ext.x;
      this.player.y = ext.y;
      this.player.z = ext.z + exitOffsetZ;
      this.player.root.position.set(this.player.x, this.player.y, this.player.z);
      this.cameraCtrl.snapTo(this.player.x, this.player.y, this.player.z, this.player.heading, false);
    }
    this.pushHud();
  }

  public startPs5Session(): boolean {
    const splitSlot = this.localSplit.active
      ? (this.localSplit.slots[this.activeSplitSlotForModal] ?? null)
      : null;
    const entryCost = 5;
    const balance = splitSlot ? splitSlot.money : this.money;
    if (balance < entryCost) {
      this.missionBanner = {
        title: this.language === 'ar' ? 'الرصيد غير كافٍ' : 'Insufficient Funds',
        subtitle:
          this.language === 'ar'
            ? `اللعب على جهاز بلاي ستيشن 5 يتطلب $${entryCost} فقط.`
            : `Playing on PlayStation 5 requires $${entryCost}.`,
        kind: 'fail',
      };
      this.bannerTimer = 3.2;
      this.pushHud();
      return false;
    }

    if (splitSlot) splitSlot.money -= entryCost;
    else this.money -= entryCost;
    this.held.clear();
    this.firingActive = false;
    this.phase = 'ps5_console';
    this.sound.playMissionCue('step');
    if (!splitSlot) {
      this.saveSinglePlayerProgress(false);
    }
    this.pushHud();
    return true;
  }

  public awardPs5Money(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (this.localSplit.active) {
      const slot = this.localSplit.slots[this.activeSplitSlotForModal];
      if (slot) slot.money += Math.round(amount);
      this.sound.playMissionCue('step');
      this.pushHud();
      return;
    }
    this.money += Math.round(amount);
    this.sound.playMissionCue('step');
    this.saveSinglePlayerProgress(false);
    this.pushHud();
  }

  public exitPs5Console(): void {
    if (this.phase !== 'ps5_console') return;
    this.held.clear();
    this.firingActive = false;
    this.sound.playDoorLatch();
    this.phase = 'playing';
    this.pushHud();
  }

  private handlePlayerDeath(): void {
    this.cancelTransitions();
    this.held.clear();
    this.firingActive = false;
    if (this.activeVehicle) {
      const exitedVehId = this.activeVehicle.id;
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.multiplayer.notifyVehicleExited(exitedVehId, this.player.x, this.player.y, this.player.z);
      this.activeVehicle = null;
      this.clearAutoFlightWaypoint();
      this.player.setRidingPose('none', 0, 0);
    }

    if (this.story.active) {
      this.wastedFailedMissionName = null;
      this.story.onPlayerWasted(this.getStoryCallbacks(), this.language);
    } else if (this.missions.activeMission) {
      const failed = this.missions.activeMission;
      const failedTitle = this.language === 'ar' ? failed.titleAr : failed.title;
      this.missions.abortMission();
      this.wastedFailedMissionName = failedTitle;
      this.sound.playMissionCue('fail');
      this.missionBanner = {
        title: this.language === 'ar' ? 'فشلت المهمة' : 'Mission Failed',
        subtitle:
          this.language === 'ar'
            ? `${failedTitle} — لقد متّ أثناء المهمة`
            : `${failedTitle} — You died during the mission`,
        kind: 'fail',
      };
      this.bannerTimer = 5.0;
    } else {
      this.wastedFailedMissionName = null;
    }

    this.phase = 'wasted';
    this.pushHud();
  }

  public respawnAfterWasted(): void {
    if (this.story.active) {
      if (this.story.storyId === 'zombie_8095') {
        this.exitStoryToMenu();
        return;
      }
      this.restartStoryFromBeginning();
      return;
    }
    if (this.missions.activeMission) {
      this.missions.abortMission();
    }
    this.wastedFailedMissionName = null;
    this.player.respawnAtHospital();
    this.player.isSwimming = false;
    this.player.interiorCenterX = 0;
    this.player.interiorCenterZ = 0;
    this.player.interiorFloorY = 0;
    this.player.interiorHalfW = 11;
    this.player.interiorHalfD = 11;
    this.cameraCtrl.snapTo(this.player.x, this.player.y, this.player.z, this.player.heading, false);
    this.weapons.refillAmmo();
    this.wanted.clearWanted();
    if (this.multiplayer.passenger.role === 'passenger') {
      this.multiplayer.exitPassengerVehicle();
    }
    if (this.activeVehicle) {
      const exitedVehId = this.activeVehicle.id;
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.rig.cabinGroup.visible = true;
      this.multiplayer.notifyVehicleExited(exitedVehId, this.player.x, this.player.y, this.player.z);
    }
    this.activeVehicle = null;
    this.clearAutoFlightWaypoint();
    this.activeInterior = null;
    this.interiors.setActiveInterior(null);
    this.held.clear();
    this.firingActive = false;
    this.phase = 'playing';
    this.missionBanner = {
      title: this.language === 'ar' ? 'مستشفى CityWorld العام' : 'CityWorld General Hospital',
      subtitle:
        this.language === 'ar'
          ? 'تم علاجك وإعادة تعبئة أسلحتك وإزالة الملاحقة.'
          : 'Treated & discharged outside Downtown Hospital. Weapons restocked.',
      kind: 'info',
    };
    this.bannerTimer = 4.5;
    this.saveSinglePlayerProgress(false);
    this.pushHud();
  }

  private getInteractionContext(): {
    prompt: string | null;
    nearVehicle: WorldVehicle | null;
    nearRemoteVehicle: NearbySharedVehicleCandidate | null;
    nearTrafficAgent: TrafficAgent | null;
    nearPoliceUnit: PoliceUnit | null;
    nearMissionId: string | null;
    nearPortal: InteriorPortalDef | null;
    nearInteriorExit: boolean;
    nearHouseFood: boolean;
    nearHouseBed: boolean;
    nearPs5Station: number | null;
    nearVendingMachine: boolean;
  } {
    if (this.activeVehicle || this.multiplayer.passenger.role === 'passenger') {
      return {
        prompt: null,
        nearVehicle: null,
        nearRemoteVehicle: null,
        nearTrafficAgent: null,
        nearPoliceUnit: null,
        nearMissionId: null,
        nearPortal: null,
        nearInteriorExit: false,
        nearHouseFood: false,
        nearHouseBed: false,
        nearPs5Station: null,
        nearVendingMachine: false,
      };
    }

    if (this.story.active) {
      const sCtx = this.story.getInteractionContext(
        this.player.x,
        this.player.z,
        this.player.inInterior,
        Boolean(this.activeVehicle),
        this.language
      );
      if (sCtx.prompt) {
        return {
          prompt: sCtx.prompt,
          nearVehicle: sCtx.nearGetawayCar,
          nearRemoteVehicle: null,
          nearTrafficAgent: null,
          nearPoliceUnit: null,
          nearMissionId: null,
          nearPortal: null,
          nearInteriorExit: false,
          nearHouseFood: false,
          nearHouseBed: false,
          nearPs5Station: null,
          nearVendingMachine: false,
        };
      }
      if (this.player.inInterior) {
        return {
          prompt: null,
          nearVehicle: null,
          nearRemoteVehicle: null,
          nearTrafficAgent: null,
          nearPoliceUnit: null,
          nearMissionId: null,
          nearPortal: null,
          nearInteriorExit: false,
          nearHouseFood: false,
          nearHouseBed: false,
          nearPs5Station: null,
          nearVendingMachine: false,
        };
      }
    }

    if (this.player.inInterior && this.activeInterior) {
      const cx = this.activeInterior.interiorCenter.x;
      const shopName = this.language === 'ar' ? this.activeInterior.nameAr : this.activeInterior.name;

      if (this.activeInterior.kind === 'ps5_lounge') {
        const cz = this.activeInterior.interiorCenter.z;
        for (let i = 0; i < PS5_STATION_OFFSETS.length; i++) {
          const st = PS5_STATION_OFFSETS[i];
          const ringX = cx + st.x + Math.sin(st.rotY) * 1.65;
          const ringZ = cz + st.z + Math.cos(st.rotY) * 1.65;
          if (Math.hypot(this.player.x - ringX, this.player.z - ringZ) < 2.35) {
            return {
              prompt:
                this.language === 'ar'
                  ? `[E] اللعب على جهاز PS5 #${i + 1} ($5)`
                  : `[E] Play PS5 Station #${i + 1} ($5)`,
              nearVehicle: null,
              nearRemoteVehicle: null,
              nearTrafficAgent: null,
              nearPoliceUnit: null,
              nearMissionId: null,
              nearPortal: null,
              nearInteriorExit: false,
              nearHouseFood: false,
              nearHouseBed: false,
              nearPs5Station: i + 1,
              nearVendingMachine: false,
            };
          }
        }
        for (let i = 0; i < PS5_VENDING_OFFSETS.length; i++) {
          const vm = PS5_VENDING_OFFSETS[i];
          const ringX = cx + vm.x + Math.sin(vm.rotY) * 1.65;
          const ringZ = cz + vm.z + Math.cos(vm.rotY) * 1.65;
          if (Math.hypot(this.player.x - ringX, this.player.z - ringZ) < 2.35) {
            return {
              prompt:
                this.language === 'ar'
                  ? '[E] آلة البسكويت والعصير ($1 · +20 صحة وطاقة)'
                  : '[E] Snack & Juice Vending Machine ($1 · +20 HP & Stamina)',
              nearVehicle: null,
              nearRemoteVehicle: null,
              nearTrafficAgent: null,
              nearPoliceUnit: null,
              nearMissionId: null,
              nearPortal: null,
              nearInteriorExit: false,
              nearHouseFood: false,
              nearHouseBed: false,
              nearPs5Station: null,
              nearVendingMachine: true,
            };
          }
        }
        if (Math.abs(this.player.x - cx) < 3.4 && Math.abs(this.player.z - (cz - 10.2)) < 2.8) {
          return {
            prompt: this.language === 'ar' ? `[E] قائمة ${shopName}` : `[E] ${shopName} Menu`,
            nearVehicle: null,
            nearRemoteVehicle: null,
            nearTrafficAgent: null,
            nearPoliceUnit: null,
            nearMissionId: null,
            nearPortal: null,
            nearInteriorExit: false,
            nearHouseFood: false,
            nearHouseBed: false,
            nearPs5Station: null,
            nearVendingMachine: false,
          };
        }
        if (this.player.z > cz + 8.5) {
          return {
            prompt: this.language === 'ar' ? '[E] الخروج إلى المدينة' : '[E] Exit to CityWorld',
            nearVehicle: null,
            nearRemoteVehicle: null,
            nearTrafficAgent: null,
            nearPoliceUnit: null,
            nearMissionId: null,
            nearPortal: null,
            nearInteriorExit: true,
            nearHouseFood: false,
            nearHouseBed: false,
            nearPs5Station: null,
            nearVendingMachine: false,
          };
        }
        return {
          prompt: null,
          nearVehicle: null,
          nearRemoteVehicle: null,
          nearTrafficAgent: null,
          nearPoliceUnit: null,
          nearMissionId: null,
          nearPortal: null,
          nearInteriorExit: false,
          nearHouseFood: false,
          nearHouseBed: false,
          nearPs5Station: null,
          nearVendingMachine: false,
        };
      }

      if (this.activeInterior.kind === 'house') {
        const tier = this.activeInterior.houseSizeTier ?? 1;
        const halfW = tier === 1 ? 9 : tier === 2 ? 11 : tier === 3 ? 14 : 17;
        const halfD = tier === 1 ? 9 : tier === 2 ? 11 : tier === 3 ? 13 : 15;
        const foodX = cx - halfW * 0.48;
        const bedX = cx + halfW * 0.48;
        const owned = this.ownedHouses.has(this.activeInterior.id);

        if (Math.hypot(this.player.x - foodX, this.player.z - -1.5) < 3.0) {
          return {
            prompt: owned
              ? this.language === 'ar'
                ? '[E] تناول الطعام في البيت (+60 صحة)'
                : '[E] Eat Home Food (+60 HP)'
              : this.language === 'ar'
                ? `[E] شراء البيت أولاً ($${this.activeInterior.housePrice ?? 5500})`
                : `[E] Buy House First ($${this.activeInterior.housePrice ?? 5500})`,
            nearVehicle: null,
            nearRemoteVehicle: null,
            nearTrafficAgent: null,
            nearPoliceUnit: null,
            nearMissionId: null,
            nearPortal: null,
            nearInteriorExit: false,
            nearHouseFood: owned,
            nearHouseBed: false,
            nearPs5Station: null,
          nearVendingMachine: false,
          };
        }

        if (Math.hypot(this.player.x - bedX, this.player.z - -1.5) < 3.2) {
          const sleepBlocked = owned && this.isSleepBlockedByPoliceMission();
          return {
            prompt: sleepBlocked
              ? this.language === 'ar'
                ? 'لا يمكنك النوم أثناء مهمة مطاردة الشرطة!'
                : 'Cannot sleep during Police Chase mission!'
              : owned
                ? this.language === 'ar'
                  ? '[E] النوم على السرير (+7 ساعات وشفاء كامل)'
                  : '[E] Sleep in Bed (+7h & Full Heal)'
                : this.language === 'ar'
                  ? `[E] شراء البيت أولاً ($${this.activeInterior.housePrice ?? 5500})`
                  : `[E] Buy House First ($${this.activeInterior.housePrice ?? 5500})`,
            nearVehicle: null,
            nearRemoteVehicle: null,
            nearTrafficAgent: null,
            nearPoliceUnit: null,
            nearMissionId: null,
            nearPortal: null,
            nearInteriorExit: false,
            nearHouseFood: false,
            nearHouseBed: owned,
            nearPs5Station: null,
          nearVendingMachine: false,
          };
        }

        const deskZ = -halfD + 3.2;
        if (Math.abs(this.player.x - cx) < 3.6 && Math.abs(this.player.z - deskZ) < 3.4) {
          return {
            prompt: this.language === 'ar' ? `[E] قائمة ${shopName}` : `[E] ${shopName} Menu`,
            nearVehicle: null,
            nearRemoteVehicle: null,
            nearTrafficAgent: null,
            nearPoliceUnit: null,
            nearMissionId: null,
            nearPortal: null,
            nearInteriorExit: false,
            nearHouseFood: false,
            nearHouseBed: false,
            nearPs5Station: null,
          nearVendingMachine: false,
          };
        }

        if (this.player.z > halfD - 2.6) {
          return {
            prompt: this.language === 'ar' ? '[E] الخروج إلى المدينة' : '[E] Exit to CityWorld',
            nearVehicle: null,
            nearRemoteVehicle: null,
            nearTrafficAgent: null,
            nearPoliceUnit: null,
            nearMissionId: null,
            nearPortal: null,
            nearInteriorExit: true,
            nearHouseFood: false,
            nearHouseBed: false,
            nearPs5Station: null,
          nearVendingMachine: false,
          };
        }

        return {
          prompt: null,
          nearVehicle: null,
          nearRemoteVehicle: null,
          nearTrafficAgent: null,
          nearPoliceUnit: null,
          nearMissionId: null,
          nearPortal: null,
          nearInteriorExit: false,
          nearHouseFood: false,
          nearHouseBed: false,
          nearPs5Station: null,
          nearVendingMachine: false,
        };
      }

      const dzDesk = Math.abs(this.player.z - -3);
      const dxDesk = Math.abs(this.player.x - cx);
      if (dxDesk < 4 && dzDesk < 4) {
        return {
          prompt: this.language === 'ar' ? `[E] فتح قائمة ${shopName}` : `[E] Open ${shopName}`,
          nearVehicle: null,
          nearRemoteVehicle: null,
          nearTrafficAgent: null,
          nearPoliceUnit: null,
          nearMissionId: null,
          nearPortal: null,
          nearInteriorExit: false,
          nearHouseFood: false,
          nearHouseBed: false,
          nearPs5Station: null,
          nearVendingMachine: false,
        };
      }
      if (this.player.z > 8.5) {
        return {
          prompt: this.language === 'ar' ? '[E] الخروج إلى المدينة' : '[E] Exit to CityWorld',
          nearVehicle: null,
          nearRemoteVehicle: null,
          nearTrafficAgent: null,
          nearPoliceUnit: null,
          nearMissionId: null,
          nearPortal: null,
          nearInteriorExit: true,
          nearHouseFood: false,
          nearHouseBed: false,
          nearPs5Station: null,
          nearVendingMachine: false,
        };
      }
      return {
        prompt: null,
        nearVehicle: null,
        nearRemoteVehicle: null,
        nearTrafficAgent: null,
        nearPoliceUnit: null,
        nearMissionId: null,
        nearPortal: null,
        nearInteriorExit: false,
        nearHouseFood: false,
        nearHouseBed: false,
        nearPs5Station: null,
        nearVendingMachine: false,
      };
    }

    const nearRemoteVehicle = this.multiplayer.findNearbyRemoteVehicle(
      this.player.x,
      this.player.y,
      this.player.z
    );
    if (nearRemoteVehicle) {
      return {
        prompt: nearRemoteVehicle.prompt,
        nearVehicle: null,
        nearRemoteVehicle,
        nearTrafficAgent: null,
        nearPoliceUnit: null,
        nearMissionId: null,
        nearPortal: null,
        nearInteriorExit: false,
        nearHouseFood: false,
        nearHouseBed: false,
        nearPs5Station: null,
        nearVendingMachine: false,
      };
    }

    const nearVehicle = this.vehicleMgr.findNearestVehicle(this.player.x, this.player.z, 4.6);
    if (nearVehicle) {
      const vName = this.language === 'ar' ? nearVehicle.rig.spec.nameAr : nearVehicle.rig.spec.name;
      const topKmh = Math.round(nearVehicle.rig.spec.maxSpeed * 3.6);
      return {
        prompt:
          this.language === 'ar'
            ? `[F] ركوب ${vName} (${topKmh} كم/س)`
            : `[F] Enter ${vName} (${topKmh} km/h)`,
        nearVehicle,
        nearRemoteVehicle: null,
        nearTrafficAgent: null,
        nearPoliceUnit: null,
        nearMissionId: null,
        nearPortal: null,
        nearInteriorExit: false,
        nearHouseFood: false,
        nearHouseBed: false,
        nearPs5Station: null,
        nearVendingMachine: false,
      };
    }

    const nearPoliceUnit = this.wanted.findNearestPoliceCruiser(this.player.x, this.player.z, 5.2);
    if (nearPoliceUnit) {
      const copKmh = Math.round(VEHICLE_CATALOG.police.maxSpeed * 3.6);
      return {
        prompt:
          this.language === 'ar'
            ? `[F] سرقة سيارة الشرطة (${copKmh} كم/س)`
            : `[F] Hijack CWPD Cruiser (${copKmh} km/h)`,
        nearVehicle: null,
        nearRemoteVehicle: null,
        nearTrafficAgent: null,
        nearPoliceUnit,
        nearMissionId: null,
        nearPortal: null,
        nearInteriorExit: false,
        nearHouseFood: false,
        nearHouseBed: false,
        nearPs5Station: null,
        nearVendingMachine: false,
      };
    }

    const nearTrafficAgent = this.traffic.findNearestAgent(this.player.x, this.player.z, 5.2);
    if (nearTrafficAgent) {
      const spec = VEHICLE_CATALOG[nearTrafficAgent.classId];
      const carName = this.language === 'ar' ? spec.nameAr : spec.name;
      const topKmh = Math.round(spec.maxSpeed * 3.6);
      return {
        prompt:
          this.language === 'ar'
            ? `[F] سرقة ${carName} (${topKmh} كم/س)`
            : `[F] Steal ${carName} (${topKmh} km/h)`,
        nearVehicle: null,
        nearRemoteVehicle: null,
        nearTrafficAgent,
        nearPoliceUnit: null,
        nearMissionId: null,
        nearPortal: null,
        nearInteriorExit: false,
        nearHouseFood: false,
        nearHouseBed: false,
        nearPs5Station: null,
        nearVendingMachine: false,
      };
    }

    if (!this.story.active) {
      const nearMission = this.missions.findNearestStartMission(this.player.x, this.player.z);
      if (nearMission) {
        const mTitle = this.language === 'ar' ? nearMission.titleAr : nearMission.title;
        return {
          prompt:
            this.language === 'ar'
              ? `[E] بدء مهمة: ${mTitle} ($${nearMission.rewardMoney})`
              : `[E] Start Mission: ${mTitle} ($${nearMission.rewardMoney})`,
          nearVehicle: null,
          nearRemoteVehicle: null,
          nearTrafficAgent: null,
          nearPoliceUnit: null,
          nearMissionId: nearMission.id,
          nearPortal: null,
          nearInteriorExit: false,
          nearHouseFood: false,
          nearHouseBed: false,
          nearPs5Station: null,
          nearVendingMachine: false,
        };
      }

      for (const portal of INTERIOR_PORTALS) {
        const dx = portal.exteriorPos.x - this.player.x;
        const dz = portal.exteriorPos.z - this.player.z;
        if (dx * dx + dz * dz < 14) {
          const pName = this.language === 'ar' ? portal.nameAr : portal.name;
          const isLockedHouse = portal.kind === 'house' && !this.ownedHouses.has(portal.id);
          const hPrice = portal.housePrice ?? 5500;
          return {
            prompt: isLockedHouse
              ? this.language === 'ar'
                ? `[E] شراء ${pName} للدخول ($${hPrice.toLocaleString()})`
                : `[E] Buy ${pName} to Enter ($${hPrice.toLocaleString()})`
              : this.language === 'ar'
                ? `[E] دخول ${pName}`
                : `[E] Enter ${pName}`,
            nearVehicle: null,
            nearRemoteVehicle: null,
            nearTrafficAgent: null,
            nearPoliceUnit: null,
            nearMissionId: null,
            nearPortal: portal,
            nearInteriorExit: false,
            nearHouseFood: false,
            nearHouseBed: false,
            nearPs5Station: null,
          nearVendingMachine: false,
          };
        }
      }
    }

    return {
      prompt: null,
      nearVehicle: null,
      nearRemoteVehicle: null,
      nearTrafficAgent: null,
      nearPoliceUnit: null,
      nearMissionId: null,
      nearPortal: null,
      nearInteriorExit: false,
      nearHouseFood: false,
      nearHouseBed: false,
      nearPs5Station: null,
      nearVendingMachine: false,
    };
  }

  private handleExplosionAt(
    x: number,
    y: number,
    z: number,
    killedPlayer: boolean,
    scaleMult = 1,
    skipWantedEscalation = false
  ): void {
    this.explosions.triggerExplosion(x, y, z, scaleMult);
    this.sound.playExplosion();
    this.cameraCtrl.addShake(Math.min(1.3, 0.95 * scaleMult));
    this.pedestrians.triggerPanicNear(x, z, 42);
    this.multiplayer.notifyExplosion(x, y, z);
    if (killedPlayer) {
      this.player.health = 0;
      if (!skipWantedEscalation) {
        this.wanted.setMinimumStars(3);
      }
    }
  }

  private notifyWorldBorder(inAirplane = false): void {
    if (this.worldBorderNoticeTimer > 0) return;
    this.worldBorderNoticeTimer = 3.6;
    this.missionBanner = {
      title: this.language === 'ar' ? 'حدود العالم' : 'World Border Reached',
      subtitle: inAirplane
        ? this.language === 'ar'
          ? 'وصلت إلى نهاية المجال الجوي! اتجه نحو بلد الأثرياء أو الجزيرة أو المطار.'
          : 'Outer airspace boundary reached! Head toward Auroria, the Island, or Airport.'
        : this.language === 'ar'
          ? 'لا يمكنك عبور البحر بالسيارة العادية! اشترِ طائرة ($5,500) أو سيارة ذهبية طائرة للسفر لبلد الأثرياء.'
          : 'Border locked on land/sea! Fly an Airplane ($5,500) or 24K Gold Wing Car to Auroria!',
      kind: 'info',
    };
    this.bannerTimer = 3.5;
  }

  private handleVehicleDestroyed(v: WorldVehicle, occupied: boolean): void {
    v.rig.cabinGroup.visible = true;
    if (isBicycleClass(v.classId)) {
      this.explosions.triggerDustBurst(v.x, v.y, v.z);
      this.sound.playImpact(0.75);
      if (occupied) {
        v.occupiedByPlayer = false;
        this.activeVehicle = null;
        this.clearAutoFlightWaypoint();
        this.player.setRidingPose('none', 0, 0);
        this.player.x = v.x + Math.cos(v.heading) * 1.4;
        this.player.z = v.z - Math.sin(v.heading) * 1.4;
        this.player.y = groundHeightAt(this.player.x, this.player.z);
        this.player.root.visible = !this.cameraCtrl.firstPerson;
        this.player.applyDamage(18);
        this.multiplayer.notifyVehicleExited(v.id, this.player.x, this.player.y, this.player.z);
        this.missionBanner = {
          title: this.language === 'ar' ? 'تحطم البسكليت!' : 'Bicycle Wrecked!',
          subtitle:
            this.language === 'ar'
              ? 'تضرر البسكليت وسقطت على الطريق.'
              : 'Your bicycle broke apart from impact.',
          kind: 'fail',
        };
        this.bannerTimer = 3.2;
      }
    } else {
      if (occupied) {
        v.occupiedByPlayer = false;
        this.activeVehicle = null;
        this.clearAutoFlightWaypoint();
        this.player.setRidingPose('none', 0, 0);
        this.multiplayer.notifyVehicleExited(v.id, this.player.x, this.player.y, this.player.z);
      }
      this.handleExplosionAt(v.x, v.y, v.z, occupied, 1.25);
    }
  }

  private handleRpgDetonation(
    rx: number,
    ry: number,
    rz: number,
    fromJet = false,
    jetHomingHit = false
  ): void {
    this.handleExplosionAt(rx, ry, rz, false, 1.5, fromJet);
    const blastRadiusSq = 8.0 * 8.0;

    if (!fromJet) {
      if (this.localSplit.active) {
        for (const s of this.localSplit.slots) {
          if (s.dead || s.activeVehicle || s.passengerOfVehicle) continue;
          const pDist = Math.hypot(s.player.x - rx, s.player.y + 1.0 - ry, s.player.z - rz);
          if (pDist < 6.2) {
            s.player.applyDamage(Math.round(130 * (1 - pDist / 6.5)));
            if (s.player.health <= 0) this.killSplitSlot(s);
          }
        }
      } else if (!this.activeVehicle) {
        const pDist = Math.hypot(this.player.x - rx, this.player.y + 1.0 - ry, this.player.z - rz);
        if (pDist < 6.2) {
          this.player.applyDamage(Math.round(130 * (1 - pDist / 6.5)));
        }
      }
    }

    if (fromJet && jetHomingHit) {
      if (this.activeVehicle && !this.activeVehicle.exploded) {
        this.vehicleMgr.applyDamage(this.activeVehicle, 999, (veh) =>
          this.localSplit.active ? this.handleSplitVehicleDestroyed(veh) : this.handleVehicleDestroyed(veh, true)
        );
      } else {
        this.handleExplosionAt(rx, ry, rz, true, 1.5, true);
      }
    }

    // 1-hit destroy any parked/other WorldVehicles in blast radius (shield active transformed Robot Mech from self-blast)
    for (const v of this.vehicleMgr.vehicles) {
      if (v.exploded) continue;
      if (fromJet && !jetHomingHit && v === this.activeVehicle) continue;
      if (!fromJet && v === this.activeVehicle && isRobotCarClass(v.classId) && v.robotTransformed) continue;
      const dSq = (v.x - rx) ** 2 + (v.z - rz) ** 2;
      if (dSq <= blastRadiusSq) {
        this.vehicleMgr.applyDamage(v, 500, (veh) =>
          this.localSplit.active
            ? this.handleSplitVehicleDestroyed(veh)
            : this.handleVehicleDestroyed(veh, veh === this.activeVehicle)
        );
      }
    }

    // 1-hit destroy any Traffic vehicles in blast radius
    for (const a of this.traffic.agents) {
      if (!a.rig.root.visible || a.exploded) continue;
      const dSq = (a.x - rx) ** 2 + (a.z - rz) ** 2;
      if (dSq <= blastRadiusSq) {
        this.traffic.applyDamage(a, 500, (ex, ey, ez) => {
          if (isBicycleClass(a.classId)) this.explosions.triggerDustBurst(ex, ey, ez);
          else this.handleExplosionAt(ex, ey, ez, false, 1.15, fromJet);
        });
      }
    }

    // 1-hit destroy police cruisers & officers in blast radius
    if (!fromJet) {
      for (const u of this.wanted.units) {
        if (!u.active) continue;
        if (!u.stolen && !u.exploded && (u.x - rx) ** 2 + (u.z - rz) ** 2 <= blastRadiusSq) {
          this.wanted.applyCruiserDamage(u, 500, (ex, ey, ez) => this.handleExplosionAt(ex, ey, ez, false, 1.15));
        }
        if (u.officer.deployed && u.officer.hp > 0 && (u.officer.x - rx) ** 2 + (u.officer.z - rz) ** 2 <= blastRadiusSq) {
          const res = this.wanted.damageTarget(u.officer.id, 500);
          if (res.killedOfficer) this.money += 150;
        }
      }
    }

    // Pedestrians caught in blast
    for (const p of this.pedestrians.peds) {
      if (p.respawnTimer > 0 || p.fallTimer > 0) continue;
      if ((p.x - rx) ** 2 + (p.z - rz) ** 2 <= 7.2 * 7.2) {
        this.pedestrians.damagePedestrian(p.id, 200, rx, rz);
      }
    }

    // Zombies caught in blast
    if (this.story.active && this.story.storyId === 'zombie_8095') {
      for (const zTarget of this.story.getCombatTargets()) {
        if ((zTarget.x - rx) ** 2 + (zTarget.z - rz) ** 2 <= blastRadiusSq) {
          this.story.damageZombie(zTarget.id, 220, this.getStoryCallbacks(), this.language);
        }
      }
    }

    if (!fromJet && !(this.story.active && this.story.storyId === 'zombie_8095')) {
      this.wanted.setMinimumStars(3);
    }
  }

  private handlePunchAction(): void {
    if (this.activeVehicle || this.player.inInterior || this.player.isSwimming) return;
    const nearPed = this.pedestrians.findNearestPedestrian(this.player.x, this.player.z, 2.8);
    let aimHeading = this.player.heading;
    if (nearPed) {
      aimHeading = Math.atan2(nearPed.x - this.player.x, nearPed.z - this.player.z);
    } else {
      const aimDirX = -Math.sin(this.cameraCtrl.yaw);
      const aimDirZ = -Math.cos(this.cameraCtrl.yaw);
      aimHeading = Math.atan2(aimDirX, aimDirZ);
    }

    this.player.triggerPunchPose(aimHeading);
    this.fpRig.triggerPunch();
    this.sound.playPunch();

    // Melee punch against Zombies in Story 2
    if (this.story.active && this.story.storyId === 'zombie_8095') {
      for (const zt of this.story.getCombatTargets()) {
        if (Math.hypot(zt.x - this.player.x, zt.z - this.player.z) < 2.9) {
          this.story.damageZombie(zt.id, 28, this.getStoryCallbacks(), this.language);
          this.sound.playImpact(0.42);
          return;
        }
      }
    }

    if (nearPed) {
      const res = this.pedestrians.damagePedestrian(nearPed.id, 14, this.player.x, this.player.z);
      this.sound.playImpact(0.35);
      if (res.killed) {
        this.wanted.setMinimumStars(3);
      } else {
        this.wanted.reportMinorAssault();
      }
      return;
    }

    // Check melee against nearby police officers too
    const copTargets = this.wanted.getCombatTargets();
    for (const t of copTargets) {
      if (!t.id.startsWith('cop_officer_')) continue;
      if (Math.hypot(t.x - this.player.x, t.z - this.player.z) < 2.8) {
        this.wanted.damageTarget(t.id, 16);
        this.wanted.setMinimumStars(2);
        this.sound.playImpact(0.4);
        break;
      }
    }
  }

  private handleWeaponFire(): void {
    const allowInteriorFire = this.story.canShootInInterior();
    if (this.player.inInterior && !allowInteriorFire) return;

    // Transforming Robot Car Handheld Infinite-Ammo RPG Launcher!
    if (this.activeVehicle) {
      if (
        isRobotCarClass(this.activeVehicle.classId) &&
        this.activeVehicle.robotTransformed &&
        !this.activeVehicle.exploded
      ) {
        const v = this.activeVehicle;
        const sinH = Math.sin(v.heading);
        const cosH = Math.cos(v.heading);
        const ox = v.x + sinH * 1.48 + cosH * 1.02;
        const oy = v.y + 2.42;
        const oz = v.z + cosH * 1.48 - sinH * 1.02;

        const cosP = Math.cos(this.cameraCtrl.pitch);
        const aimDirX = -Math.sin(this.cameraCtrl.yaw) * cosP;
        const aimDirY = -Math.sin(this.cameraCtrl.pitch) - 0.015;
        const aimDirZ = -Math.cos(this.cameraCtrl.yaw) * cosP;

        const targets = [
          ...this.wanted.getCombatTargets(),
          ...this.pedestrians.getCombatTargets(),
          ...this.vehicleMgr.vehicles
            .filter((veh) => !veh.exploded && veh !== this.activeVehicle)
            .map((veh) => ({ id: `wveh_${veh.id}`, x: veh.x, y: veh.y, z: veh.z, radius: 2.2 })),
          ...this.traffic.agents
            .filter((a) => !a.exploded && a.rig.root.visible)
            .map((a) => ({ id: `tagent_${a.id}`, x: a.x, y: a.y, z: a.z, radius: 2.2 })),
        ];

        const fired = this.weapons.fireRobotInfiniteRpg(
          ox,
          oy,
          oz,
          aimDirX,
          aimDirY,
          aimDirZ,
          targets,
          () => {
            this.sound.playRpgLaunch();
            this.pedestrians.triggerPanicNear(v.x, v.z, 45);
          }
        );

        if (fired) {
          v.robotRecoil = 1.0;
          this.fpRig.triggerFire('rpg');
          this.cameraCtrl.addShake(0.32);
          this.wanted.addCrimeHeat(28);
          this.multiplayer.notifyWeaponFired(ox, oy, oz, aimDirX, aimDirY, aimDirZ, 'rpg');
        }
      }
      return;
    }

    if (this.player.isSwimming) return;
    if (this.weapons.currentWeapon === 'fists') {
      this.handlePunchAction();
      return;
    }

    const aimDirX = -Math.sin(this.cameraCtrl.yaw);
    const aimDirZ = -Math.cos(this.cameraCtrl.yaw);
    const aimHeading = Math.atan2(aimDirX, aimDirZ);

    const targets = [
      ...this.story.getCombatTargets(),
      ...this.wanted.getCombatTargets(),
      ...this.pedestrians.getCombatTargets(),
      ...this.vehicleMgr.vehicles
        .filter((v) => !v.exploded && v !== this.activeVehicle)
        .map((v) => ({ id: `wveh_${v.id}`, x: v.x, y: v.y, z: v.z, radius: 2.1 })),
      ...this.traffic.agents
        .filter((a) => !a.exploded && a.rig.root.visible)
        .map((a) => ({ id: `tagent_${a.id}`, x: a.x, y: a.y, z: a.z, radius: 2.1 })),
    ];

    const ox = this.player.x;
    const oy = this.player.y + 1.32;
    const oz = this.player.z;

    const fired = this.weapons.tryPlayerFire(
      ox,
      oy,
      oz,
      aimDirX,
      aimDirZ,
      targets,
      (id, dmg, rdx, rdy, rdz) => {
        if (id === 'story_guard') {
          this.story.damageGuard(dmg, this.getStoryCallbacks(), this.language);
          this.sound.playImpact(0.45);
        } else if (id.startsWith('zombie_')) {
          this.story.damageZombie(id, dmg, this.getStoryCallbacks(), this.language);
          this.sound.playImpact(0.4);
        } else if (id.startsWith('cop_car_')) {
          const u = this.wanted.units.find((item) => item.id === id);
          if (u) {
            applyBulletImpactToVehicleRig(u.rig, u.x, u.y, u.z, u.heading, ox, oy, oz, rdx, rdy, rdz);
            this.vehicleMgr.emitSmoke(u.x, u.y + 0.9, u.z, true);
          }
          this.wanted.damageTarget(id, Math.round(dmg * 0.45), (ex, ey, ez) =>
            this.handleExplosionAt(ex, ey, ez, false, 1.25)
          );
          this.sound.playImpact(0.45);
        } else if (id.startsWith('cop_')) {
          const res = this.wanted.damageTarget(id, dmg);
          this.wanted.setMinimumStars(2);
          if (res.killedOfficer) {
            this.money += 150;
          }
          this.sound.playImpact(0.45);
        } else if (id.startsWith('ped_')) {
          const res = this.pedestrians.damagePedestrian(id, dmg, this.player.x, this.player.z);
          if (res.killed) {
            this.wanted.setMinimumStars(3);
          } else {
            this.wanted.reportMinorAssault();
          }
          this.sound.playImpact(0.35);
        } else if (id.startsWith('wveh_')) {
          const vid = id.slice(5);
          const v = this.vehicleMgr.vehicles.find((item) => item.id === vid);
          if (v) {
            applyBulletImpactToVehicleRig(v.rig, v.x, v.y, v.z, v.heading, ox, oy, oz, rdx, rdy, rdz);
            this.vehicleMgr.emitSmoke(v.x, v.y + 0.9, v.z, true);
            this.vehicleMgr.applyDamage(v, Math.round(dmg * 0.48), (veh) =>
              this.handleVehicleDestroyed(veh, false)
            );
            this.sound.playImpact(0.45);
          }
        } else if (id.startsWith('tagent_')) {
          const aid = id.slice(7);
          const a = this.traffic.agents.find((item) => item.id === aid);
          if (a) {
            applyBulletImpactToVehicleRig(a.rig, a.x, a.y, a.z, a.heading, ox, oy, oz, rdx, rdy, rdz);
            this.vehicleMgr.emitSmoke(a.x, a.y + 0.9, a.z, true);
            this.traffic.applyDamage(a, Math.round(dmg * 0.48), (ex, ey, ez) => {
              if (isBicycleClass(a.classId)) this.explosions.triggerDustBurst(ex, ey, ez);
              else this.handleExplosionAt(ex, ey, ez, false);
            });
            this.wanted.addCrimeHeat(25);
            this.sound.playImpact(0.45);
          }
        }
      },
      (kind) => {
        if (kind === 'fists') {
          this.sound.playPunch();
        } else if (kind === 'rpg') {
          this.sound.playRpgLaunch();
          this.pedestrians.triggerPanicNear(this.player.x, this.player.z, 40);
        } else if (kind === 'shotgun') {
          this.sound.playShotgun();
          this.pedestrians.triggerPanicNear(this.player.x, this.player.z, 36);
        } else if (kind === 'rifle') {
          this.sound.playRifle();
          this.pedestrians.triggerPanicNear(this.player.x, this.player.z, 34);
        } else {
          this.sound.playGunshot(kind === 'smg');
          this.pedestrians.triggerPanicNear(this.player.x, this.player.z, 34);
        }
      }
    );

    if (fired) {
      this.player.triggerAimPose(aimHeading);
      this.fpRig.triggerFire(this.weapons.currentWeapon);
      this.multiplayer.notifyWeaponFired(
        ox,
        oy,
        oz,
        aimDirX,
        0,
        aimDirZ,
        this.weapons.currentWeapon
      );
      const shake =
        this.weapons.currentWeapon === 'rpg'
          ? 0.42
          : this.weapons.currentWeapon === 'shotgun'
            ? 0.25
            : this.weapons.currentWeapon === 'smg'
              ? 0.08
              : 0.14;
      this.cameraCtrl.addShake(shake);
    }
  }

  private getSplitSlotInteractionContext(slot: LocalSplitSlot): {
    prompt: string | null;
    kind: 'vehicle' | 'interact' | null;
    nearPortal: InteriorPortalDef | null;
    nearInteriorExit: boolean;
    nearHouseFood: boolean;
    nearHouseBed: boolean;
    nearPs5Station: number | null;
    nearVendingMachine: boolean;
    nearShopDesk: boolean;
  } {
    const empty = {
      prompt: null,
      kind: null,
      nearPortal: null,
      nearInteriorExit: false,
      nearHouseFood: false,
      nearHouseBed: false,
      nearPs5Station: null,
      nearVendingMachine: false,
      nearShopDesk: false,
    } as const;

    if (slot.activeVehicle) {
      return {
        ...empty,
        prompt: this.language === 'ar' ? 'نزول من المركبة [F]' : 'Exit Vehicle [F]',
        kind: 'vehicle',
      };
    }
    if (slot.passengerOfVehicle) {
      const driver = this.localSplit.findDriverOfVehicle(slot.passengerOfVehicle);
      return {
        ...empty,
        prompt:
          this.language === 'ar'
            ? `راكب مع ${driver ? driver.tag : ''} · نزول`
            : `Passenger (${driver ? driver.tag : ''}) · Exit`,
        kind: 'vehicle',
      };
    }

    if (slot.player.inInterior && slot.activeInterior) {
      const interior = slot.activeInterior;
      const cx = interior.interiorCenter.x;
      const cz = interior.interiorCenter.z;
      const shopName = this.language === 'ar' ? interior.nameAr : interior.name;

      if (interior.kind === 'ps5_lounge') {
        for (let i = 0; i < PS5_STATION_OFFSETS.length; i++) {
          const st = PS5_STATION_OFFSETS[i];
          const ringX = cx + st.x + Math.sin(st.rotY) * 1.65;
          const ringZ = cz + st.z + Math.cos(st.rotY) * 1.65;
          if (Math.hypot(slot.player.x - ringX, slot.player.z - ringZ) < 2.35) {
            return {
              ...empty,
              prompt:
                this.language === 'ar'
                  ? `اللعب على جهاز PS5 #${i + 1} ($5)`
                  : `Play PS5 Station #${i + 1} ($5)`,
              kind: 'interact',
              nearPs5Station: i + 1,
            };
          }
        }
        for (let i = 0; i < PS5_VENDING_OFFSETS.length; i++) {
          const vm = PS5_VENDING_OFFSETS[i];
          const ringX = cx + vm.x + Math.sin(vm.rotY) * 1.65;
          const ringZ = cz + vm.z + Math.cos(vm.rotY) * 1.65;
          if (Math.hypot(slot.player.x - ringX, slot.player.z - ringZ) < 2.35) {
            return {
              ...empty,
              prompt:
                this.language === 'ar'
                  ? 'آلة البسكويت والعصير ($1 · +20 صحة وطاقة)'
                  : 'Snack & Juice Vending Machine ($1 · +20 HP & Stamina)',
              kind: 'interact',
              nearVendingMachine: true,
            };
          }
        }
        if (Math.abs(slot.player.x - cx) < 3.4 && Math.abs(slot.player.z - (cz - 10.2)) < 2.8) {
          return {
            ...empty,
            prompt: this.language === 'ar' ? `قائمة ${shopName}` : `${shopName} Menu`,
            kind: 'interact',
            nearShopDesk: true,
          };
        }
        if (slot.player.z > cz + 8.5) {
          return {
            ...empty,
            prompt: this.language === 'ar' ? 'الخروج إلى المدينة' : 'Exit to CityWorld',
            kind: 'interact',
            nearInteriorExit: true,
          };
        }
        return empty;
      }

      if (interior.kind === 'house') {
        const tier = interior.houseSizeTier ?? 1;
        const halfW = tier === 1 ? 9 : tier === 2 ? 11 : tier === 3 ? 14 : 17;
        const halfD = tier === 1 ? 9 : tier === 2 ? 11 : tier === 3 ? 13 : 15;
        const foodX = cx - halfW * 0.48;
        const bedX = cx + halfW * 0.48;
        const owned = slot.ownedHouses.has(interior.id);

        if (Math.hypot(slot.player.x - foodX, slot.player.z - (cz - 1.5)) < 3.0) {
          return {
            ...empty,
            prompt: owned
              ? this.language === 'ar'
                ? 'تناول الطعام في البيت (+60 صحة)'
                : 'Eat Home Food (+60 HP)'
              : this.language === 'ar'
                ? `شراء البيت أولاً ($${interior.housePrice ?? 5500})`
                : `Buy House First ($${interior.housePrice ?? 5500})`,
            kind: 'interact',
            nearHouseFood: owned,
            nearShopDesk: !owned,
          };
        }
        if (Math.hypot(slot.player.x - bedX, slot.player.z - (cz - 1.5)) < 3.2) {
          return {
            ...empty,
            prompt: owned
              ? this.language === 'ar'
                ? 'النوم على السرير (+7 ساعات وشفاء كامل)'
                : 'Sleep in Bed (+7h & Full Heal)'
              : this.language === 'ar'
                ? `شراء البيت أولاً ($${interior.housePrice ?? 5500})`
                : `Buy House First ($${interior.housePrice ?? 5500})`,
            kind: 'interact',
            nearHouseBed: owned,
            nearShopDesk: !owned,
          };
        }
        const deskZ = cz - halfD + 3.2;
        if (Math.abs(slot.player.x - cx) < 3.6 && Math.abs(slot.player.z - deskZ) < 3.4) {
          return {
            ...empty,
            prompt: this.language === 'ar' ? `قائمة ${shopName}` : `${shopName} Menu`,
            kind: 'interact',
            nearShopDesk: true,
          };
        }
        if (slot.player.z > cz + halfD - 2.6) {
          return {
            ...empty,
            prompt: this.language === 'ar' ? 'الخروج إلى المدينة' : 'Exit to CityWorld',
            kind: 'interact',
            nearInteriorExit: true,
          };
        }
        return empty;
      }

      const dzDesk = Math.abs(slot.player.z - (cz - 3));
      const dxDesk = Math.abs(slot.player.x - cx);
      if (dxDesk < 4 && dzDesk < 4) {
        return {
          ...empty,
          prompt: this.language === 'ar' ? `فتح قائمة ${shopName}` : `Open ${shopName}`,
          kind: 'interact',
          nearShopDesk: true,
        };
      }
      if (slot.player.z > cz + 8.5) {
        return {
          ...empty,
          prompt: this.language === 'ar' ? 'الخروج إلى المدينة' : 'Exit to CityWorld',
          kind: 'interact',
          nearInteriorExit: true,
        };
      }
      return empty;
    }

    const nearVeh = this.vehicleMgr.findNearestVehicle(slot.player.x, slot.player.z, 4.6);
    if (nearVeh) {
      const vName = this.language === 'ar' ? nearVeh.rig.spec.nameAr : nearVeh.rig.spec.name;
      const existingDriver = this.localSplit.findDriverOfVehicle(nearVeh);
      if (existingDriver) {
        const seatIdx = this.localSplit.findOpenPassengerSeat(nearVeh);
        if (seatIdx !== -1) {
          return {
            ...empty,
            prompt:
              this.language === 'ar'
                ? `ركوب كراكب (${existingDriver.tag})`
                : `Ride Passenger (${existingDriver.tag})`,
            kind: 'vehicle',
          };
        }
        return {
          ...empty,
          prompt: this.language === 'ar' ? 'السيارة ممتلئة' : 'Vehicle Full',
          kind: 'vehicle',
        };
      }
      return {
        ...empty,
        prompt: this.language === 'ar' ? `ركوب ${vName}` : `Drive ${vName}`,
        kind: 'vehicle',
      };
    }

    const nearPolice = this.wanted.findNearestPoliceCruiser(slot.player.x, slot.player.z, 5.2);
    if (nearPolice) {
      return {
        ...empty,
        prompt: this.language === 'ar' ? 'سرقة سيارة الشرطة' : 'Hijack Police Cruiser',
        kind: 'vehicle',
      };
    }

    const nearTraffic = this.traffic.findNearestAgent(slot.player.x, slot.player.z, 5.2);
    if (nearTraffic) {
      const spec = VEHICLE_CATALOG[nearTraffic.classId];
      const carName = this.language === 'ar' ? spec.nameAr : spec.name;
      return {
        ...empty,
        prompt: this.language === 'ar' ? `سرقة ${carName}` : `Steal ${carName}`,
        kind: 'vehicle',
      };
    }

    for (const portal of INTERIOR_PORTALS) {
      const dx = portal.exteriorPos.x - slot.player.x;
      const dz = portal.exteriorPos.z - slot.player.z;
      if (dx * dx + dz * dz < 14) {
        const pName = this.language === 'ar' ? portal.nameAr : portal.name;
        const isLockedHouse = portal.kind === 'house' && !slot.ownedHouses.has(portal.id);
        const hPrice = portal.housePrice ?? 5500;
        return {
          ...empty,
          prompt: isLockedHouse
            ? this.language === 'ar'
              ? `شراء ${pName} للدخول ($${hPrice.toLocaleString()})`
              : `Buy ${pName} to Enter ($${hPrice.toLocaleString()})`
            : this.language === 'ar'
              ? `دخول ${pName}`
              : `Enter ${pName}`,
          kind: 'interact',
          nearPortal: portal,
        };
      }
    }

    return empty;
  }

  private enterSplitInterior(slot: LocalSplitSlot, portal: InteriorPortalDef): void {
    slot.activeInterior = portal;
    slot.player.inInterior = true;
    slot.player.interiorCenterX = portal.interiorCenter.x;
    slot.player.interiorCenterZ = portal.interiorCenter.z;
    slot.player.interiorFloorY = portal.interiorCenter.y;
    const isHouse = portal.kind === 'house';
    const isPs5Lounge = portal.kind === 'ps5_lounge';
    const tier = portal.houseSizeTier ?? 1;
    slot.player.interiorHalfW = isHouse
      ? tier === 1
        ? 8
        : tier === 2
          ? 10
          : tier === 3
            ? 13
            : 16
      : isPs5Lounge
        ? 12
        : 11;
    slot.player.interiorHalfD = isHouse ? (tier === 1 ? 8 : tier === 2 ? 10 : tier === 3 ? 12 : 14) : 11;
    slot.player.x = portal.interiorCenter.x;
    slot.player.y = portal.interiorCenter.y;
    slot.player.z = portal.interiorCenter.z + (slot.player.interiorHalfD - 3);
    slot.player.vx = 0;
    slot.player.vy = 0;
    slot.player.vz = 0;
    slot.player.heading = Math.PI;
    slot.player.root.position.set(slot.player.x, slot.player.y, slot.player.z);
    slot.player.root.rotation.y = slot.player.heading;
    slot.cameraCtrl.snapTo(
      slot.player.x,
      slot.player.y,
      slot.player.z,
      slot.player.heading,
      true,
      {
        centerX: slot.player.interiorCenterX,
        centerZ: slot.player.interiorCenterZ,
        halfW: slot.player.interiorHalfW + 0.25,
        halfD: slot.player.interiorHalfD + 0.25,
      }
    );
    this.sound.playDoorLatch();
    this.pushHud();
  }

  private exitSplitInterior(slot: LocalSplitSlot): void {
    if (!slot.activeInterior) return;
    const ext = slot.activeInterior.exteriorPos;
    const kind = slot.activeInterior.kind;
    const exitOffsetZ = kind === 'gunshop' || kind === 'skins' || kind === 'dealership' ? -3.2 : 3.2;
    slot.player.inInterior = false;
    slot.player.interiorCenterX = 0;
    slot.player.interiorCenterZ = 0;
    slot.player.interiorFloorY = 0;
    slot.player.interiorHalfW = 11;
    slot.player.interiorHalfD = 11;
    slot.player.x = ext.x;
    slot.player.y = ext.y;
    slot.player.z = ext.z + exitOffsetZ;
    slot.player.vx = 0;
    slot.player.vy = 0;
    slot.player.vz = 0;
    slot.player.root.position.set(slot.player.x, slot.player.y, slot.player.z);
    slot.cameraCtrl.snapTo(slot.player.x, slot.player.y, slot.player.z, slot.player.heading, false);
    slot.activeInterior = null;
    if (this.activeSplitSlotForModal === slot.index && this.phase === 'interior_shop') {
      this.phase = 'playing';
    }
    this.sound.playDoorLatch();
    this.pushHud();
  }

  private handleSplitInteract(slot: LocalSplitSlot): void {
    if (slot.dead || slot.activeVehicle || slot.passengerOfVehicle) return;
    const ctx = this.getSplitSlotInteractionContext(slot);
    if (ctx.nearPortal) {
      if (ctx.nearPortal.kind === 'house' && !slot.ownedHouses.has(ctx.nearPortal.id)) {
        const hPrice = ctx.nearPortal.housePrice ?? 5500;
        const hName = this.language === 'ar' ? ctx.nearPortal.nameAr : ctx.nearPortal.name;
        if (slot.money >= hPrice) {
          slot.money -= hPrice;
          slot.ownedHouses.add(ctx.nearPortal.id);
          this.syncSplitHouseSigns();
          this.sound.playMissionCue('step');
          this.missionBanner = {
            title: `${slot.tag}: ${this.language === 'ar' ? `تم شراء ${hName}!` : `Purchased ${hName}!`}`,
            subtitle:
              this.language === 'ar'
                ? 'أصبح البيت ملكك الآن. اضغط تفاعل مرة أخرى للدخول.'
                : 'You now own this home! Tap Interact again to enter.',
            kind: 'success',
          };
          this.bannerTimer = 3.5;
          this.pushHud();
        } else {
          this.sound.playDoorLatch();
          this.missionBanner = {
            title: `${slot.tag}: ${this.language === 'ar' ? 'المنزل مقفل!' : 'House Locked!'}`,
            subtitle:
              this.language === 'ar'
                ? `يتطلب $${hPrice.toLocaleString()} لشراء ${hName}.`
                : `Requires $${hPrice.toLocaleString()} to buy ${hName}.`,
            kind: 'fail',
          };
          this.bannerTimer = 3.2;
          this.pushHud();
        }
        return;
      }
      this.enterSplitInterior(slot, ctx.nearPortal);
      return;
    }

    if (slot.player.inInterior && slot.activeInterior) {
      this.activeSplitSlotForModal = slot.index;
      if (ctx.nearPs5Station !== null) {
        this.startPs5Session();
      } else if (ctx.nearVendingMachine || ctx.nearShopDesk) {
        this.held.clear();
        this.phase = 'interior_shop';
        this.pushHud();
      } else if (ctx.nearHouseFood) {
        this.executeInteriorAction('house_eat');
      } else if (ctx.nearHouseBed) {
        this.executeInteriorAction('house_sleep');
      } else if (ctx.nearInteriorExit) {
        this.exitSplitInterior(slot);
      } else {
        this.held.clear();
        this.phase = 'interior_shop';
        this.pushHud();
      }
    }
  }

  private handleSplitEnterExitVehicle(slot: LocalSplitSlot): void {
    if (slot.passengerOfVehicle) {
      const v = slot.passengerOfVehicle;
      const sideX = -Math.cos(v.heading) * (v.rig.spec.width * 0.8 + 0.8);
      const sideZ = Math.sin(v.heading) * (v.rig.spec.width * 0.8 + 0.8);
      slot.player.x = v.x + sideX;
      slot.player.z = v.z + sideZ;
      slot.player.y = v.y;
      slot.player.vx = 0;
      slot.player.vz = 0;
      slot.player.setRidingPose('none', 0, 0);
      slot.passengerOfVehicle = null;
      slot.passengerSeatIndex = -1;
      v.occupiedByPlayer = this.localSplit.isVehicleOccupiedBySplitPlayers(v);
      slot.player.root.visible = !slot.cameraCtrl.firstPerson && !slot.dead;
      this.sound.playDoorLatch();
      return;
    }

    if (slot.activeVehicle) {
      const v = slot.activeVehicle;
      slot.activeVehicle = null;
      v.rig.cabinGroup.visible = true;
      v.occupiedByPlayer = this.localSplit.isVehicleOccupiedBySplitPlayers(v);
      const exitSideX = Math.cos(v.heading) * (v.rig.spec.width * 0.8 + 0.7);
      const exitSideZ = -Math.sin(v.heading) * (v.rig.spec.width * 0.8 + 0.7);
      slot.player.x = v.x + exitSideX;
      slot.player.z = v.z + exitSideZ;
      slot.player.y = v.y;
      slot.player.vx = 0;
      slot.player.vz = 0;
      slot.player.setRidingPose('none', 0, 0);
      slot.player.root.visible = !slot.cameraCtrl.firstPerson && !slot.dead;
      if (slot.index === 0) this.activeVehicle = null;
      this.sound.playDoorLatch();
      return;
    }

    const nearVehicle = this.vehicleMgr.findNearestVehicle(slot.player.x, slot.player.z, 4.6);
    if (nearVehicle) {
      const existingDriver = this.localSplit.findDriverOfVehicle(nearVehicle);
      if (existingDriver) {
        const seatIdx = this.localSplit.findOpenPassengerSeat(nearVehicle);
        if (seatIdx !== -1) {
          slot.passengerOfVehicle = nearVehicle;
          slot.passengerSeatIndex = seatIdx;
          nearVehicle.occupiedByPlayer = true;
          this.localSplit.updatePassengerPose(slot);
          this.sound.playDoorLatch();
        }
        return;
      }
      slot.activeVehicle = nearVehicle;
      nearVehicle.occupiedByPlayer = true;
      if (slot.index === 0) this.activeVehicle = nearVehicle;
      const isOpenBike =
        nearVehicle.classId === 'motorcycle' || isBicycleClass(nearVehicle.classId);
      slot.player.root.visible = isOpenBike && !slot.cameraCtrl.firstPerson;
      this.sound.playDoorLatch();
      if (nearVehicle.classId === 'police') {
        slot.wantedStars = Math.max(slot.wantedStars, 1);
        this.wanted.setMinimumStars(1);
      }
      return;
    }

    const nearPoliceUnit = this.wanted.findNearestPoliceCruiser(slot.player.x, slot.player.z, 5.2);
    if (nearPoliceUnit) {
      const snap = this.wanted.hijackPoliceCruiser(nearPoliceUnit);
      const hijacked = this.vehicleMgr.spawnHijackedVehicle('police', snap.x, snap.z, snap.heading, 0x0f172a);
      hijacked.headlightsOn = this.weatherTime.isNight();
      slot.activeVehicle = hijacked;
      hijacked.occupiedByPlayer = true;
      if (slot.index === 0) this.activeVehicle = hijacked;
      slot.player.root.visible = false;
      this.sound.playDoorLatch();
      slot.wantedStars = Math.max(slot.wantedStars, 1);
      this.wanted.setMinimumStars(1);
      return;
    }

    const nearTrafficAgent = this.traffic.findNearestAgent(slot.player.x, slot.player.z, 5.2);
    if (nearTrafficAgent) {
      const snap = this.traffic.hijackAgent(nearTrafficAgent);
      this.pedestrians.spawnEjectedDriver(snap.x, snap.z, snap.heading);
      const hijacked = this.vehicleMgr.spawnHijackedVehicle(
        snap.classId,
        snap.x,
        snap.z,
        snap.heading,
        snap.colorHex
      );
      hijacked.hp = snap.hp;
      hijacked.headlightsOn = this.weatherTime.isNight();
      hijacked.rig.damage.front = snap.damage.front;
      hijacked.rig.damage.rear = snap.damage.rear;
      hijacked.rig.damage.left = snap.damage.left;
      hijacked.rig.damage.right = snap.damage.right;
      slot.activeVehicle = hijacked;
      hijacked.occupiedByPlayer = true;
      if (slot.index === 0) this.activeVehicle = hijacked;
      const isOpenBike = hijacked.classId === 'motorcycle' || isBicycleClass(hijacked.classId);
      slot.player.root.visible = isOpenBike && !slot.cameraCtrl.firstPerson;
      this.sound.playDoorLatch();
      this.pedestrians.triggerPanicNear(snap.x, snap.z, 22);
      slot.wantedStars = Math.max(slot.wantedStars, 1);
      this.wanted.setMinimumStars(1);
    }
  }

  private handleSplitPunch(slot: LocalSplitSlot): void {
    if (slot.activeVehicle || slot.passengerOfVehicle || slot.player.inInterior || slot.player.isSwimming || slot.dead) return;
    const nearPed = this.pedestrians.findNearestPedestrian(slot.player.x, slot.player.z, 2.8);
    let aimHeading = slot.player.heading;
    if (nearPed) {
      aimHeading = Math.atan2(nearPed.x - slot.player.x, nearPed.z - slot.player.z);
    } else {
      const aimDirX = -Math.sin(slot.cameraCtrl.yaw);
      const aimDirZ = -Math.cos(slot.cameraCtrl.yaw);
      aimHeading = Math.atan2(aimDirX, aimDirZ);
    }
    slot.player.triggerPunchPose(aimHeading);
    slot.fpRig.triggerPunch();
    this.sound.playPunch();

    // Check melee hit on nearby other split-screen players
    for (const other of this.localSplit.slots) {
      if (other.index === slot.index || other.dead || other.activeVehicle || other.passengerOfVehicle) continue;
      if (Math.hypot(other.player.x - slot.player.x, other.player.z - slot.player.z) < 2.3) {
        other.player.applyDamage(12);
        other.cameraCtrl.addShake(0.35);
        this.sound.playImpact(0.35);
        return;
      }
    }

    if (nearPed) {
      const res = this.pedestrians.damagePedestrian(nearPed.id, 14, slot.player.x, slot.player.z);
      this.sound.playImpact(0.35);
      if (res.killed) {
        slot.wantedStars = Math.max(slot.wantedStars, 3);
        this.wanted.setMinimumStars(3);
      } else {
        this.wanted.reportMinorAssault();
      }
      return;
    }

    const copTargets = this.wanted.getCombatTargets();
    for (const t of copTargets) {
      if (!t.id.startsWith('cop_officer_')) continue;
      if (Math.hypot(t.x - slot.player.x, t.z - slot.player.z) < 2.8) {
        this.wanted.damageTarget(t.id, 16);
        slot.wantedStars = Math.max(slot.wantedStars, 2);
        this.wanted.setMinimumStars(2);
        this.sound.playImpact(0.4);
        break;
      }
    }
  }

  private handleSplitFire(slot: LocalSplitSlot): void {
    if (slot.dead || slot.fireCooldown > 0 || slot.passengerOfVehicle || slot.player.inInterior) return;

    // Robot mech infinite RPG fire
    if (slot.activeVehicle) {
      if (
        isRobotCarClass(slot.activeVehicle.classId) &&
        slot.activeVehicle.robotTransformed &&
        !slot.activeVehicle.exploded
      ) {
        slot.fireCooldown = 0.56;
        const v = slot.activeVehicle;
        const sinH = Math.sin(v.heading);
        const cosH = Math.cos(v.heading);
        const ox = v.x + sinH * 1.48 + cosH * 1.02;
        const oy = v.y + 2.42;
        const oz = v.z + cosH * 1.48 - sinH * 1.02;
        const cosP = Math.cos(slot.cameraCtrl.pitch);
        const dx = -Math.sin(slot.cameraCtrl.yaw) * cosP;
        const dy = -Math.sin(slot.cameraCtrl.pitch) - 0.015;
        const dz = -Math.cos(slot.cameraCtrl.yaw) * cosP;
        const len = Math.hypot(dx, dy, dz) || 1;
        this.weapons.launchRocket(ox, oy, oz, dx / len, dy / len, dz / len);
        v.robotRecoil = 1.0;
        slot.fpRig.triggerFire('rpg');
        slot.cameraCtrl.addShake(0.32);
        this.sound.playRpgLaunch();
        this.pedestrians.triggerPanicNear(v.x, v.z, 40);
        this.wanted.addCrimeHeat(28);
      }
      return;
    }

    if (slot.player.isSwimming) return;
    if (slot.weaponId === 'fists') {
      slot.fireCooldown = WEAPON_CATALOG.fists.cooldown;
      this.handleSplitPunch(slot);
      return;
    }

    const spec = WEAPON_CATALOG[slot.weaponId];
    if (slot.ammoByWeapon[slot.weaponId] <= 0) {
      slot.weaponId = 'fists';
      return;
    }

    slot.fireCooldown = spec.cooldown;
    slot.ammoByWeapon[slot.weaponId]--;

    if (spec.id === 'rpg') this.sound.playRpgLaunch();
    else if (spec.id === 'shotgun') this.sound.playShotgun();
    else if (spec.id === 'rifle') this.sound.playRifle();
    else this.sound.playGunshot(spec.id === 'smg');
    this.pedestrians.triggerPanicNear(slot.player.x, slot.player.z, 34);

    const aimDirX = -Math.sin(slot.cameraCtrl.yaw);
    const aimDirZ = -Math.cos(slot.cameraCtrl.yaw);
    const aimHeading = Math.atan2(aimDirX, aimDirZ);
    const ox = slot.player.x;
    const oy = slot.player.y + 1.32;
    const oz = slot.player.z;

    const targets: Array<{ id: string; x: number; y: number; z: number; radius: number }> = [
      ...this.wanted.getCombatTargets(),
      ...this.pedestrians.getCombatTargets(),
    ];
    for (const other of this.localSplit.slots) {
      if (other.index === slot.index || other.dead) continue;
      if (!other.activeVehicle && !other.passengerOfVehicle) {
        targets.push({
          id: `splitp_${other.index}`,
          x: other.player.x,
          y: other.player.y,
          z: other.player.z,
          radius: 0.75,
        });
      }
    }
    for (const v of this.vehicleMgr.vehicles) {
      if (!v.exploded && v !== slot.activeVehicle) {
        targets.push({ id: `wveh_${v.id}`, x: v.x, y: v.y, z: v.z, radius: 2.1 });
      }
    }
    for (const a of this.traffic.agents) {
      if (!a.exploded && a.rig.root.visible) {
        targets.push({ id: `tagent_${a.id}`, x: a.x, y: a.y, z: a.z, radius: 2.1 });
      }
    }

    let bestId: string | null = null;
    let bestScore = Infinity;
    let bestTarget: { x: number; y: number; z: number } | null = null;
    for (const t of targets) {
      const tx = t.x - ox;
      const tz = t.z - oz;
      const dist = Math.hypot(tx, tz);
      if (dist > spec.range || dist < 0.2) continue;
      const dot = (tx / dist) * aimDirX + (tz / dist) * aimDirZ;
      const minCone = spec.id === 'shotgun' ? 0.58 : 0.72;
      if (dot < minCone) continue;
      const score = dist * (1.2 - dot);
      if (score < bestScore) {
        bestScore = score;
        bestId = t.id;
        bestTarget = t;
      }
    }

    if (spec.id === 'rpg') {
      let dirX = aimDirX;
      let dirY = -0.025;
      let dirZ = aimDirZ;
      if (bestTarget) {
        const dx = bestTarget.x - ox;
        const dy = bestTarget.y + 0.85 - oy;
        const dz = bestTarget.z - oz;
        const len = Math.hypot(dx, dy, dz) || 1;
        dirX = dx / len;
        dirY = dy / len;
        dirZ = dz / len;
      }
      this.weapons.launchRocket(ox, oy + 0.15, oz, dirX, dirY, dirZ);
      slot.player.triggerAimPose(aimHeading);
      slot.fpRig.triggerFire('rpg');
      slot.cameraCtrl.addShake(0.42);
      return;
    }

    let rayDirX = aimDirX;
    let rayDirY = -0.04;
    let rayDirZ = aimDirZ;
    if (bestTarget) {
      const dx = bestTarget.x - ox;
      const dy = bestTarget.y + 0.85 - oy;
      const dz = bestTarget.z - oz;
      const len = Math.hypot(dx, dy, dz) || 1;
      rayDirX = dx / len;
      rayDirY = dy / len;
      rayDirZ = dz / len;
    }

    if (spec.id === 'shotgun') {
      for (let p = -2; p <= 2; p++) {
        const angOff = p * 0.065;
        const cos = Math.cos(angOff);
        const sin = Math.sin(angOff);
        this.weapons.spawnTracer(
          ox,
          oy,
          oz,
          rayDirX * cos - rayDirZ * sin,
          rayDirY + (Math.random() - 0.5) * 0.04,
          rayDirX * sin + rayDirZ * cos,
          false
        );
      }
    } else {
      this.weapons.spawnTracer(ox, oy, oz, rayDirX, rayDirY, rayDirZ, false);
    }

    slot.player.triggerAimPose(aimHeading);
    slot.fpRig.triggerFire(slot.weaponId);
    slot.cameraCtrl.addShake(spec.id === 'shotgun' ? 0.25 : spec.id === 'smg' ? 0.08 : 0.14);

    if (!bestId) return;
    const dmg = spec.damage;
    if (bestId.startsWith('splitp_')) {
      const idx = Number(bestId.slice(7));
      const victim = this.localSplit.slots[idx];
      if (victim && !victim.dead) {
        victim.player.applyDamage(Math.round(dmg * 0.45));
        victim.cameraCtrl.addShake(0.3);
        this.sound.playImpact(0.35);
      }
    } else if (bestId.startsWith('cop_car_')) {
      const u = this.wanted.units.find((item) => item.id === bestId);
      if (u) {
        applyBulletImpactToVehicleRig(u.rig, u.x, u.y, u.z, u.heading, ox, oy, oz, rayDirX, rayDirY, rayDirZ);
        this.vehicleMgr.emitSmoke(u.x, u.y + 0.9, u.z, true);
      }
      this.wanted.damageTarget(bestId, Math.round(dmg * 0.45), (ex, ey, ez) =>
        this.handleExplosionAt(ex, ey, ez, false, 1.25)
      );
      this.sound.playImpact(0.45);
    } else if (bestId.startsWith('cop_')) {
      const res = this.wanted.damageTarget(bestId, dmg);
      slot.wantedStars = Math.max(slot.wantedStars, 2);
      this.wanted.setMinimumStars(2);
      if (res.killedOfficer) slot.money += 150;
      this.sound.playImpact(0.45);
    } else if (bestId.startsWith('ped_')) {
      const res = this.pedestrians.damagePedestrian(bestId, dmg, slot.player.x, slot.player.z);
      if (res.killed) {
        slot.wantedStars = Math.max(slot.wantedStars, 3);
        this.wanted.setMinimumStars(3);
      } else {
        this.wanted.reportMinorAssault();
      }
      this.sound.playImpact(0.35);
    } else if (bestId.startsWith('wveh_')) {
      const vid = bestId.slice(5);
      const v = this.vehicleMgr.vehicles.find((item) => item.id === vid);
      if (v) {
        applyBulletImpactToVehicleRig(v.rig, v.x, v.y, v.z, v.heading, ox, oy, oz, rayDirX, rayDirY, rayDirZ);
        this.vehicleMgr.emitSmoke(v.x, v.y + 0.9, v.z, true);
        this.vehicleMgr.applyDamage(v, Math.round(dmg * 0.48), (veh) =>
          this.handleSplitVehicleDestroyed(veh)
        );
        this.sound.playImpact(0.45);
      }
    } else if (bestId.startsWith('tagent_')) {
      const aid = bestId.slice(7);
      const a = this.traffic.agents.find((item) => item.id === aid);
      if (a) {
        applyBulletImpactToVehicleRig(a.rig, a.x, a.y, a.z, a.heading, ox, oy, oz, rayDirX, rayDirY, rayDirZ);
        this.vehicleMgr.emitSmoke(a.x, a.y + 0.9, a.z, true);
        this.traffic.applyDamage(a, Math.round(dmg * 0.48), (ex, ey, ez) => {
          if (isBicycleClass(a.classId)) this.explosions.triggerDustBurst(ex, ey, ez);
          else this.handleExplosionAt(ex, ey, ez, false);
        });
        this.wanted.addCrimeHeat(25);
        this.sound.playImpact(0.45);
      }
    }
  }

  private handleSplitVehicleDestroyed(v: WorldVehicle): void {
    v.rig.cabinGroup.visible = true;
    const isBike = isBicycleClass(v.classId);
    if (isBike) {
      this.explosions.triggerDustBurst(v.x, v.y, v.z);
      this.sound.playImpact(0.75);
    } else {
      this.handleExplosionAt(v.x, v.y, v.z, false, 1.25);
    }
    for (const s of this.localSplit.slots) {
      if (s.activeVehicle === v || s.passengerOfVehicle === v) {
        s.activeVehicle = null;
        s.passengerOfVehicle = null;
        s.passengerSeatIndex = -1;
        if (s.index === 0) this.activeVehicle = null;
        v.occupiedByPlayer = false;
        s.player.setRidingPose('none', 0, 0);
        if (isBike) {
          s.player.x = v.x + Math.cos(v.heading) * 1.4;
          s.player.z = v.z - Math.sin(v.heading) * 1.4;
          s.player.y = groundHeightAt(s.player.x, s.player.z);
          s.player.applyDamage(18);
          if (s.player.health <= 0) this.killSplitSlot(s);
        } else {
          s.player.health = 0;
          this.killSplitSlot(s);
        }
        s.player.root.visible = !s.cameraCtrl.firstPerson && !s.dead && s.player.health > 0;
      }
    }
  }

  private killSplitSlot(slot: LocalSplitSlot): void {
    if (slot.dead) return;
    slot.dead = true;
    slot.respawnTimer = 4.0;
    slot.firingActive = false;
    slot.player.root.visible = false;
    slot.activeInterior = null;
    slot.player.inInterior = false;
    slot.player.interiorCenterX = 0;
    slot.player.interiorCenterZ = 0;
    slot.player.interiorFloorY = 0;
    slot.player.interiorHalfW = 11;
    slot.player.interiorHalfD = 11;
    if (slot.activeVehicle) {
      const v = slot.activeVehicle;
      slot.activeVehicle = null;
      if (slot.index === 0) this.activeVehicle = null;
      v.rig.cabinGroup.visible = true;
      v.occupiedByPlayer = this.localSplit.isVehicleOccupiedBySplitPlayers(v);
    }
    if (slot.passengerOfVehicle) {
      const v = slot.passengerOfVehicle;
      slot.passengerOfVehicle = null;
      slot.passengerSeatIndex = -1;
      v.occupiedByPlayer = this.localSplit.isVehicleOccupiedBySplitPlayers(v);
    }
  }

  private respawnSplitSlot(slot: LocalSplitSlot): void {
    slot.dead = false;
    slot.respawnTimer = 0;
    slot.activeInterior = null;
    slot.player.respawnAtHospital();
    slot.player.inInterior = false;
    slot.player.interiorCenterX = 0;
    slot.player.interiorCenterZ = 0;
    slot.player.interiorFloorY = 0;
    slot.player.interiorHalfW = 11;
    slot.player.interiorHalfD = 11;
    slot.player.x += (slot.index - 1) * 1.6;
    slot.player.y = groundHeightAt(slot.player.x, slot.player.z);
    slot.player.root.position.set(slot.player.x, slot.player.y, slot.player.z);
    slot.player.root.visible = !slot.cameraCtrl.firstPerson;
    slot.cameraCtrl.snapTo(slot.player.x, slot.player.y, slot.player.z, slot.player.heading, false);
    slot.ammoByWeapon.pistol = Math.max(slot.ammoByWeapon.pistol, 120);
    slot.ammoByWeapon.smg = Math.max(slot.ammoByWeapon.smg, 180);
    slot.wantedStars = 0;
  }

  private handleShooterSplitFire(slot: LocalSplitSlot): void {
    if (!this.shooter.active || this.shooter.finished || slot.dead || slot.fireCooldown > 0) return;
    const rt = this.shooter.playerRuntime[slot.index];
    if (!rt || rt.reloadTimer > 0) return;

    const stage = this.shooter.getWeaponStage(slot.index);
    if (!stage.isMelee && rt.ammoInMag <= 0) {
      if (this.shooter.triggerReload(slot.index)) {
        this.sound.playDoorLatch();
        this.pushHud();
      }
      return;
    }

    slot.fireCooldown = stage.cooldown;
    if (!stage.isMelee) {
      rt.ammoInMag = Math.max(0, rt.ammoInMag - 1);
    }

    if (stage.isMelee) this.sound.playPunch();
    else if (stage.id === 'rpg') this.sound.playRpgLaunch();
    else if (stage.id === 'shotgun') this.sound.playShotgun();
    else if (stage.id === 'rifle') this.sound.playRifle();
    else this.sound.playGunshot(stage.id === 'smg');

    slot.camera.updateMatrixWorld();
    const ox = slot.camera.position.x;
    const oy = slot.camera.position.y;
    const oz = slot.camera.position.z;
    slot.camera.getWorldDirection(this._shooterCamDir);
    const baseDx = this._shooterCamDir.x;
    const baseDy = this._shooterCamDir.y;
    const baseDz = this._shooterCamDir.z;

    const aimHeading = Math.atan2(baseDx, baseDz);
    if (stage.isMelee) {
      slot.player.triggerPunchPose(aimHeading);
    } else {
      slot.player.triggerAimPose(aimHeading);
    }
    slot.fpRig.triggerFire(stage.id);
    slot.cameraCtrl.addShake(
      stage.id === 'rpg'
        ? 0.28
        : stage.id === 'shotgun'
          ? 0.18
          : stage.id === 'smg'
            ? 0.04
            : stage.isMelee
              ? 0.05
              : 0.09
    );

    if (stage.isExplosive) {
      const startX = ox + baseDx * 0.55;
      const startY = oy - 0.08 + baseDy * 0.55;
      const startZ = oz + baseDz * 0.55;
      this.shooter.spawnRocket(slot.index, startX, startY, startZ, baseDx, baseDy, baseDz);
      if (rt.ammoInMag === 0) {
        this.shooter.triggerReload(slot.index);
      }
      this.pushHud();
      return;
    }

    // Visual barrel offset (lower-right of camera) for natural tracer origin
    const rightX = -baseDz;
    const rightZ = baseDx;
    const tracerOx = ox + rightX * 0.14 + baseDx * 0.3;
    const tracerOy = oy - 0.09 + baseDy * 0.3;
    const tracerOz = oz + rightZ * 0.14 + baseDz * 0.3;

    const damagePerVictim = new Map<number, number>();
    let scoredAnyHit = false;

    for (let p = 0; p < stage.pellets; p++) {
      let dx = baseDx;
      let dy = baseDy;
      let dz = baseDz;
      if (stage.spreadRad > 0) {
        const rx = (Math.random() - 0.5) * 2 * stage.spreadRad;
        const ry = (Math.random() - 0.5) * 2 * stage.spreadRad;
        const rz = (Math.random() - 0.5) * 2 * stage.spreadRad;
        dx += rx;
        dy += ry;
        dz += rz;
        const len = Math.hypot(dx, dy, dz) || 1;
        dx /= len;
        dy /= len;
        dz /= len;
      }

      const wallDist = raycastObstacles(ox, oy, oz, dx, dy, dz, stage.range, this.shooter.obstacles);
      let bestVictimIdx = -1;
      let bestVictimDist = wallDist;
      let bestHeadshot = false;

      for (let k = 0; k < this.localSplit.slots.length; k++) {
        if (k === slot.index) continue;
        const other = this.localSplit.slots[k];
        if (other.dead) continue;
        const otherRt = this.shooter.playerRuntime[other.index];
        if (otherRt && otherRt.spawnProtectTimer > 0) continue;

        const hit = raycastPlayerHitbox(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          bestVictimDist,
          other.player.x,
          other.player.y,
          other.player.z
        );
        if (hit && hit.dist < bestVictimDist) {
          bestVictimDist = hit.dist;
          bestVictimIdx = other.index;
          bestHeadshot = hit.headshot;
        }
      }

      const impactDist = Math.min(stage.range, bestVictimDist);
      if (!stage.isMelee) {
        this.shooter.spawnTracer(
          tracerOx,
          tracerOy,
          tracerOz,
          ox + dx * impactDist,
          oy + dy * impactDist,
          oz + dz * impactDist
        );
      }

      if (bestVictimIdx >= 0) {
        scoredAnyHit = true;
        const pelletDmg = Math.round(stage.damage * (bestHeadshot ? stage.headshotMult : 1));
        damagePerVictim.set(bestVictimIdx, (damagePerVictim.get(bestVictimIdx) ?? 0) + pelletDmg);
      }
    }

    if (scoredAnyHit) {
      rt.hitmarkerTimer = 0.16;
      this.sound.playImpact(0.45);
      for (const [victimIdx, totalDmg] of damagePerVictim.entries()) {
        const victim = this.localSplit.slots[victimIdx];
        if (!victim || victim.dead) continue;
        const victimRt = this.shooter.playerRuntime[victimIdx];
        if (victimRt) victimRt.damageFlashTimer = 0.24;
        victim.cameraCtrl.addShake(0.28);
        victim.player.applyDamage(totalDmg);
        if (victim.player.health <= 0) {
          this.handleShooterKill(slot, victim);
        }
      }
    }

    if (!stage.isMelee && rt.ammoInMag === 0 && !this.shooter.finished) {
      this.shooter.triggerReload(slot.index);
    }
    this.pushHud();
  }

  private handleShooterKill(killerSlot: LocalSplitSlot, victimSlot: LocalSplitSlot): void {
    if (victimSlot.dead || this.shooter.finished) return;
    victimSlot.dead = true;
    victimSlot.respawnTimer = 1.85;
    victimSlot.firingActive = false;
    victimSlot.player.root.visible = false;

    const res = this.shooter.recordKill(killerSlot.index, victimSlot.index);
    if (res.matchWon) {
      for (const s of this.localSplit.slots) {
        s.firingActive = false;
      }
      this.sound.playMissionCue('success');
      this.pushHud();
      return;
    }

    if (res.upgradedWeapon) {
      killerSlot.weaponId = res.upgradedWeapon;
      killerSlot.fireCooldown = 0.18;
      killerSlot.fpRig.triggerEquip();
      this.sound.playMissionCue('step');
      const rt = this.shooter.playerRuntime[killerSlot.index];
      const stage = this.shooter.getWeaponStage(killerSlot.index);
      const wLabel =
        this.language === 'ar'
          ? stage.id === 'pistol'
            ? 'مسدس CW-9'
            : stage.id === 'smg'
              ? 'رشاش Vortex'
              : stage.id === 'shotgun'
                ? 'شوزن Striker'
                : stage.id === 'rifle'
                  ? 'بندقية Titan AR'
                  : stage.id === 'rpg'
                    ? 'قاذف صواريخ RPG'
                    : 'بوكس'
          : stage.name;
      this.missionBanner = {
        title: `${killerSlot.tag} · ${wLabel} (${stage.tier + 1}/6)`,
        subtitle:
          this.language === 'ar'
            ? `${rt?.kills ?? 0} / ${SHOOTER_WIN_KILLS} قتلى`
            : `${rt?.kills ?? 0} / ${SHOOTER_WIN_KILLS} Kills`,
        kind: 'info',
      };
      this.bannerTimer = 2.0;
    }
    this.pushHud();
  }

  private respawnShooterSlot(slot: LocalSplitSlot): void {
    const occupied: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < this.localSplit.slots.length; i++) {
      const o = this.localSplit.slots[i];
      if (o.index !== slot.index && !o.dead) {
        occupied.push({ x: o.player.x, z: o.player.z });
      }
    }
    const sp = this.shooter.pickSafeSpawn(occupied, slot.index + Math.floor(Math.random() * 4));
    const stage = this.shooter.getWeaponStage(slot.index);
    const rt = this.shooter.playerRuntime[slot.index];

    slot.dead = false;
    slot.respawnTimer = 0;
    slot.firingActive = false;
    slot.weaponId = stage.id;
    slot.player.health = slot.player.maxHealth;
    slot.player.armor = 0;
    slot.player.stamina = slot.player.maxStamina;
    slot.player.x = sp.x;
    slot.player.y = SHOOTER_ARENA_Y;
    slot.player.z = sp.z;
    slot.player.vx = 0;
    slot.player.vy = 0;
    slot.player.vz = 0;
    slot.player.heading = sp.heading;
    slot.player.root.position.set(sp.x, SHOOTER_ARENA_Y, sp.z);
    slot.player.root.rotation.y = sp.heading;
    slot.player.root.visible = true;
    slot.player.setHeldWeaponVisual(stage.id, stage.id !== 'fists');
    slot.cameraCtrl.firstPerson = true;
    slot.cameraCtrl.snapTo(sp.x, SHOOTER_ARENA_Y, sp.z, sp.heading, false);
    slot.cameraCtrl.pitch = 0;
    if (rt) {
      rt.ammoInMag = stage.magSize;
      rt.reloadTimer = 0;
      rt.reloadTotal = 0;
      rt.spawnProtectTimer = 1.15;
    }
    slot.fpRig.triggerEquip();
  }

  private tickShooterGunSplitScreen(dt: number): void {
    const slots = this.localSplit.slots;
    if (slots.length === 0) return;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.missionBanner = null;
    }

    const getKeyboardMove = (slotIdx: number) => {
      if (slotIdx === 0) {
        return {
          mx: (this.held.has('KeyD') ? 1 : 0) - (this.held.has('KeyA') ? 1 : 0),
          my: (this.held.has('KeyW') ? 1 : 0) - (this.held.has('KeyS') ? 1 : 0),
          sprint: this.held.has('ShiftLeft'),
          jump: this.held.has('Space'),
          fire: this.held.has('KeyG'),
        };
      }
      if (slotIdx === 1) {
        return {
          mx: (this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('ArrowLeft') ? 1 : 0),
          my: (this.held.has('ArrowUp') ? 1 : 0) - (this.held.has('ArrowDown') ? 1 : 0),
          sprint: this.held.has('ShiftRight'),
          jump: this.held.has('Slash'),
          fire: this.held.has('BracketRight'),
        };
      }
      return { mx: 0, my: 0, sprint: false, jump: false, fire: false };
    };

    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.fireCooldown > 0) s.fireCooldown = Math.max(0, s.fireCooldown - dt);

      if (s.dead) {
        s.respawnTimer -= dt;
        if (s.respawnTimer <= 0 && !this.shooter.finished) {
          this.respawnShooterSlot(s);
        }
        continue;
      }

      const rt = this.shooter.playerRuntime[s.index];
      const stage = this.shooter.getWeaponStage(s.index);
      s.weaponId = stage.id;
      s.cameraCtrl.firstPerson = true;

      if (!this.shooter.finished) {
        const kb = getKeyboardMove(i);
        if (s.firingActive || kb.fire) {
          this.handleShooterSplitFire(s);
        }
        const moveX = Math.abs(kb.mx) > 0 ? kb.mx : s.input.moveX;
        const moveZ = Math.abs(kb.my) > 0 ? kb.my : s.input.moveY;
        const sprint = kb.sprint || s.input.sprint;
        const jumpNow = kb.jump || s.jumpJustPressed;
        s.jumpJustPressed = false;

        s.player.update(
          dt,
          { moveX, moveZ, sprint, sprintBoost: false, jumpJustPressed: jumpNow },
          s.cameraCtrl.yaw,
          this.shooter.colliders,
          (sp) => {
            if (i === 0) this.sound.playFootstep(sp, false);
          },
          () => {}
        );
        // Align 3rd-person body & held weapon with FPS aim direction for opponent visibility
        s.player.heading = s.cameraCtrl.yaw + Math.PI;
        s.player.root.rotation.y = s.player.heading;
      } else {
        s.jumpJustPressed = false;
      }

      s.player.root.visible = !s.dead;
      s.player.setHeldWeaponVisual(stage.id, !s.dead && stage.id !== 'fists');

      s.cameraCtrl.updateFollow(
        s.camera,
        dt,
        s.player.x,
        s.player.y,
        s.player.z,
        s.player.heading,
        false,
        s.player.isSprinting ? 0.35 : 0,
        false,
        false,
        'none'
      );

      const isReloading = Boolean(rt && rt.reloadTimer > 0);
      const reloadProgress =
        rt && rt.reloadTotal > 0 && rt.reloadTimer > 0
          ? Math.min(1, 1 - rt.reloadTimer / rt.reloadTotal)
          : 0;

      s.fpRig.update(dt, {
        active: true,
        mode: 'on_foot',
        weaponId: stage.id,
        steerAngle: 0,
        speed: Math.hypot(s.player.vx, s.player.vz),
        isMoving: Math.hypot(s.player.vx, s.player.vz) > 0.35,
        isSprinting: s.player.isSprinting,
        isSwimming: false,
        isReloading,
        reloadProgress,
      });
    }

    const targets = slots.map((s) => ({
      index: s.index,
      x: s.player.x,
      y: s.player.y,
      z: s.player.z,
      dead: s.dead,
    }));

    this.shooter.updateProjectiles(dt, targets, (ownerIdx, ex, ey, ez, directHitIdx) => {
      this.explosions.triggerExplosion(ex, ey, ez, 1.05);
      this.sound.playExplosion();
      const killerSlot = slots[ownerIdx];
      if (!killerSlot || this.shooter.finished) return;

      for (let k = 0; k < slots.length; k++) {
        const victim = slots[k];
        if (victim.index === ownerIdx || victim.dead) continue;
        const victimRt = this.shooter.playerRuntime[victim.index];
        if (victimRt && victimRt.spawnProtectTimer > 0) continue;

        const isDirect = directHitIdx === victim.index;
        const dx = victim.player.x - ex;
        const dy = victim.player.y + 0.95 - ey;
        const dz = victim.player.z - ez;
        const dist = Math.hypot(dx, dy, dz);
        const blastRadius = 4.8;
        if (!isDirect && dist > blastRadius) continue;

        if (!isDirect && dist > 0.15) {
          const wallBlock = raycastObstacles(
            ex,
            ey + 0.1,
            ez,
            dx / dist,
            dy / dist,
            dz / dist,
            dist - 0.1,
            this.shooter.obstacles
          );
          if (wallBlock < dist - 0.1) continue;
        }

        const dmg = isDirect ? 145 : Math.round(125 * (1 - (dist / blastRadius) * 0.55));
        if (victimRt) victimRt.damageFlashTimer = 0.28;
        const kRt = this.shooter.playerRuntime[ownerIdx];
        if (kRt) kRt.hitmarkerTimer = 0.18;
        victim.cameraCtrl.addShake(0.45);
        victim.player.applyDamage(dmg);
        if (victim.player.health <= 0) {
          this.handleShooterKill(killerSlot, victim);
        }
      }
      this.pushHud();
    });

    this.localSplit.updateNameplatePositions();
    this.explosions.update(dt);
    this.weatherTime.update(dt, SHOOTER_ARENA_CX, SHOOTER_ARENA_CZ, false, false);
    this.world.updateLightsAndWater(
      this.simTime,
      this.weatherTime.isNight(),
      false,
      this.simTime,
      false,
      0,
      this.weatherTime.getSunDirection(this._sunDirTmp),
      this.weatherTime.getSunColor(this._sunColTmp)
    );
    this.sound.updateContinuous({
      dt,
      inVehicle: false,
      vehicleClass: 'sedan',
      speedRatio: 0,
      drifting: false,
      weather: 'clear',
      policeActive: false,
      nearestPoliceDist: 9999,
      paused: false,
    });
  }

  private processSplitEdgeInputs(): void {
    if (this.justPressed.has('Escape')) this.togglePause();
    if (!this.shooter.active && this.justPressed.has('KeyM') && (this.phase === 'playing' || this.phase === 'map')) {
      if (this.phase === 'playing') this.openSplitMap(0);
      else this.setPhase('playing');
    }
    if (this.justPressed.has('KeyN')) this.toggleMute();
    if (this.phase !== 'playing') {
      this.justPressed.clear();
      return;
    }
    if (!this.shooter.active) {
      if (this.justPressed.has('KeyT')) this.weatherTime.advanceTimePreset();
      if (this.justPressed.has('KeyY')) this.weatherTime.cycleWeather();
    }

    // Keyboard P1 (WASD side)
    if (this.shooter.active) {
      if (this.justPressed.has('KeyR')) this.triggerSplitAction(0, 'reload');
      if (this.justPressed.has('KeyG')) this.triggerSplitAction(0, 'fire');
      if (this.localSplit.slots.length >= 2) {
        if (this.justPressed.has('Backslash')) this.triggerSplitAction(1, 'reload');
        if (this.justPressed.has('BracketRight')) this.triggerSplitAction(1, 'fire');
      }
      this.justPressed.clear();
      return;
    }

    if (this.justPressed.has('KeyC')) this.triggerSplitAction(0, 'toggle_camera');
    if (this.justPressed.has('KeyF')) this.triggerSplitAction(0, 'enter_exit');
    if (this.justPressed.has('KeyE')) this.triggerSplitAction(0, 'interact');
    if (this.justPressed.has('KeyV')) this.triggerSplitAction(0, 'punch');
    if (this.justPressed.has('KeyG')) this.triggerSplitAction(0, 'fire');
    if (this.justPressed.has('Tab')) this.triggerSplitAction(0, 'cycle_weapon');
    if (this.justPressed.has('KeyL')) this.triggerSplitAction(0, 'lights');
    if (this.justPressed.has('KeyH')) this.triggerSplitAction(0, 'horn');
    if (this.justPressed.has('KeyX')) {
      const s0 = this.localSplit.slots[0];
      if (s0?.activeVehicle) {
        if (isFlyingCarClass(s0.activeVehicle.classId)) this.triggerSplitAction(0, 'wings');
        else if (isRobotCarClass(s0.activeVehicle.classId)) this.triggerSplitAction(0, 'robot');
      }
    }

    // Keyboard P2 (Arrows side)
    if (this.localSplit.slots.length >= 2) {
      if (this.justPressed.has('Backslash')) this.triggerSplitAction(1, 'toggle_camera');
      if (this.justPressed.has('Enter') || this.justPressed.has('Period')) this.triggerSplitAction(1, 'enter_exit');
      if (this.justPressed.has('Quote') || this.justPressed.has('KeyO')) this.triggerSplitAction(1, 'interact');
      if (this.justPressed.has('Semicolon')) this.triggerSplitAction(1, 'punch');
      if (this.justPressed.has('BracketRight')) this.triggerSplitAction(1, 'fire');
      if (this.justPressed.has('BracketLeft')) this.triggerSplitAction(1, 'cycle_weapon');
    }
    this.justPressed.clear();
  }

  private tickLocalSplitScreen(dt: number, rawDt: number): void {
    if (this.shooter.active) {
      this.tickShooterGunSplitScreen(dt);
      return;
    }
    const slots = this.localSplit.slots;
    if (slots.length === 0) return;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.missionBanner = null;
    }

    // 1. Update timers, continuous fire, and player movement/driving per slot
    this._splitExtraDrivers.length = 0;
    this._splitStreamFocus.length = 0;
    this._splitTrafficFocus.length = 0;
    this._splitPedFocus.length = 0;
    this._splitSnowFocus.length = 0;

    const getKeyboardMove = (slotIdx: number) => {
      if (slotIdx === 0) {
        return {
          mx: (this.held.has('KeyD') ? 1 : 0) - (this.held.has('KeyA') ? 1 : 0),
          my: (this.held.has('KeyW') ? 1 : 0) - (this.held.has('KeyS') ? 1 : 0),
          sprint: this.held.has('ShiftLeft'),
          jump: this.held.has('Space'),
          fire: this.held.has('KeyG'),
        };
      }
      if (slotIdx === 1) {
        return {
          mx: (this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('ArrowLeft') ? 1 : 0),
          my: (this.held.has('ArrowUp') ? 1 : 0) - (this.held.has('ArrowDown') ? 1 : 0),
          sprint: this.held.has('ShiftRight'),
          jump: this.held.has('Slash'),
          fire: this.held.has('BracketRight'),
        };
      }
      return { mx: 0, my: 0, sprint: false, jump: false, fire: false };
    };

    const p0DriverInput = { throttle: 0, steer: 0, handbrake: false, climb: 0 };

    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      s.manualOrbitTimer = Math.max(0, s.manualOrbitTimer - dt);
      if (s.fireCooldown > 0) s.fireCooldown = Math.max(0, s.fireCooldown - dt);

      if (s.dead) {
        s.respawnTimer -= dt;
        if (s.respawnTimer <= 0) {
          this.respawnSplitSlot(s);
        }
        continue;
      }
      if (s.player.health <= 0) {
        this.killSplitSlot(s);
        continue;
      }

      const kb = getKeyboardMove(i);
      if (s.firingActive || kb.fire) {
        this.handleSplitFire(s);
      }

      if (s.activeVehicle) {
        const throttle = Math.abs(kb.my) > 0 ? kb.my : Math.abs(s.input.throttle) > 0.05 ? s.input.throttle : s.input.moveY;
        const steer = Math.abs(kb.mx) > 0 ? -kb.mx : Math.abs(s.input.steer) > 0.05 ? s.input.steer : -s.input.moveX;
        const handbrake = kb.jump || s.input.handbrake;
        const climb = (kb.jump ? 1 : kb.sprint ? -1 : 0) || s.input.climb;

        if (i === 0) {
          p0DriverInput.throttle = throttle;
          p0DriverInput.steer = steer;
          p0DriverInput.handbrake = handbrake;
          p0DriverInput.climb = climb;
        } else {
          this._splitExtraDrivers.push({
            vehicle: s.activeVehicle,
            input: { throttle, steer, handbrake, climb },
            firstPerson: s.cameraCtrl.firstPerson,
            onCollision: (intensity) => {
              this.sound.playImpact(intensity);
              s.cameraCtrl.addShake(intensity * 0.85);
              if (s.activeVehicle) this.pedestrians.triggerPanicNear(s.activeVehicle.x, s.activeVehicle.z, 24);
            },
          });
        }
      } else if (!s.passengerOfVehicle) {
        s.player.setRidingPose('none', 0, 0);
        const moveX = Math.abs(kb.mx) > 0 ? kb.mx : s.input.moveX;
        const moveZ = Math.abs(kb.my) > 0 ? kb.my : s.input.moveY;
        const sprint = kb.sprint || s.input.sprint;
        const jumpNow = kb.jump || s.jumpJustPressed;
        s.jumpJustPressed = false;
        s.player.setHeldWeaponVisual(
          s.weaponId,
          !s.player.isSwimming && !s.cameraCtrl.firstPerson && s.weaponId !== 'fists'
        );
        s.player.update(
          dt,
          { moveX, moveZ, sprint, sprintBoost: sprint, jumpJustPressed: jumpNow },
          s.cameraCtrl.yaw,
          this.world.colliders,
          (sp, inW) => {
            if (i === 0) this.sound.playFootstep(sp, inW);
          },
          (dmg) => {
            this.sound.playImpact(dmg / 40);
            s.cameraCtrl.addShake(0.5);
          }
        );
      } else {
        s.jumpJustPressed = false;
      }
    }

    // 2. Step all vehicles together (up to 4 drivers simultaneously!)
    const p0Slot = slots[0];
    this.vehicleMgr.update(
      dt,
      p0Slot.dead ? null : p0Slot.activeVehicle,
      p0DriverInput,
      this.world.colliders,
      this.weatherTime.weather,
      this.weatherTime.isNight(),
      (intensity) => {
        this.sound.playImpact(intensity);
        p0Slot.cameraCtrl.addShake(intensity * 0.85);
        if (p0Slot.activeVehicle) {
          this.pedestrians.triggerPanicNear(p0Slot.activeVehicle.x, p0Slot.activeVehicle.z, 24);
        }
      },
      (v) => this.handleSplitVehicleDestroyed(v),
      undefined,
      p0Slot.player.x,
      p0Slot.player.z,
      p0Slot.cameraCtrl.firstPerson,
      this._splitExtraDrivers
    );

    // 3. Sync player positions with vehicles & passengers + traffic/police car collisions
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.dead) continue;

      if (s.activeVehicle) {
        const v = s.activeVehicle;
        s.player.x = v.x;
        s.player.y = v.y;
        s.player.z = v.z;
        s.player.heading = v.heading;
        const isBike = isBicycleClass(v.classId);
        const isOpenRider = isBike || v.classId === 'motorcycle';
        const isRobotMorphed = isRobotCarClass(v.classId) && v.robotProgress > 0.45;
        v.rig.cabinGroup.visible = isRobotMorphed || !(s.cameraCtrl.firstPerson && !isOpenRider);
        s.player.root.visible = isOpenRider && !s.cameraCtrl.firstPerson;
        if (isOpenRider) {
          s.player.root.position.set(v.x, v.y, v.z);
          s.player.root.rotation.y = v.heading;
          s.player.root.rotation.z = v.roll;
          s.player.setRidingPose(isBike ? 'bicycle' : 'motorcycle', v.pedalPhase, v.steerAngle);
        } else {
          s.player.setRidingPose('none', 0, 0);
        }

        // Traffic & police collisions for this driven vehicle
        if (!v.exploded) {
          const pWrap: CollidableVehicle = {
            x: v.x, y: v.y, z: v.z, heading: v.heading, vx: v.vx, vz: v.vz,
            mass: v.rig.spec.mass, length: v.rig.spec.length, width: v.rig.spec.width,
            hp: v.hp, exploded: v.exploded, rig: v.rig,
          };
          for (const agent of this.traffic.agents) {
            if (!agent.rig.root.visible) continue;
            const aSpec = agent.rig.spec;
            const aWrap: CollidableVehicle = {
              x: agent.x, y: agent.y, z: agent.z, heading: agent.heading, vx: agent.vx, vz: agent.vz,
              mass: aSpec.mass, length: aSpec.length, width: aSpec.width,
              hp: agent.hp, exploded: agent.exploded, rig: agent.rig,
            };
            const res = resolveVehiclePairCollision(pWrap, aWrap);
            if (res.collided) {
              v.x = pWrap.x; v.z = pWrap.z; v.vx = pWrap.vx; v.vz = pWrap.vz;
              agent.x = aWrap.x; agent.z = aWrap.z; agent.vx = aWrap.vx; agent.vz = aWrap.vz;
              agent.knockedTimer = Math.max(agent.knockedTimer, 3.8);
              agent.spinVel = (Math.random() - 0.5) * Math.min(4.5, res.impactSpeed * 0.22);
              if (res.impactSpeed > 4.2) {
                this.sound.playImpact(Math.min(1, res.impactSpeed / 26));
                s.cameraCtrl.addShake(Math.min(0.8, res.impactSpeed / 28));
                this.pedestrians.triggerPanicNear(v.x, v.z, 22);
                this.vehicleMgr.applyDamage(v, res.dmgA, (veh) => this.handleSplitVehicleDestroyed(veh));
                this.traffic.applyDamage(agent, res.dmgB, (ex, ey, ez) => {
                  if (isBicycleClass(agent.classId)) this.explosions.triggerDustBurst(ex, ey, ez);
                  else this.handleExplosionAt(ex, ey, ez, false);
                });
                if (res.impactSpeed > 11) {
                  this.wanted.addCrimeHeat(28);
                }
              }
            }
          }
          for (const cop of this.wanted.units) {
            if (!cop.active || cop.stolen) continue;
            const cSpec = cop.rig.spec;
            const cWrap: CollidableVehicle = {
              x: cop.x, y: cop.y, z: cop.z, heading: cop.heading, vx: cop.vx, vz: cop.vz,
              mass: cSpec.mass, length: cSpec.length, width: cSpec.width,
              hp: cop.hp, exploded: cop.exploded, rig: cop.rig,
            };
            const res = resolveVehiclePairCollision(pWrap, cWrap);
            if (res.collided) {
              v.x = pWrap.x; v.z = pWrap.z; v.vx = pWrap.vx; v.vz = pWrap.vz;
              cop.x = cWrap.x; cop.z = cWrap.z; cop.vx = cWrap.vx; cop.vz = cWrap.vz;
              if (res.impactSpeed > 4.2) {
                this.sound.playImpact(Math.min(1, res.impactSpeed / 24));
                s.cameraCtrl.addShake(Math.min(0.75, res.impactSpeed / 26));
                this.vehicleMgr.applyDamage(v, res.dmgA, (veh) => this.handleSplitVehicleDestroyed(veh));
                this.wanted.applyCruiserDamage(cop, res.dmgB, (ex, ey, ez) => this.handleExplosionAt(ex, ey, ez, false));
              }
            }
          }
        }
      } else if (s.passengerOfVehicle) {
        this.localSplit.updatePassengerPose(s);
      }

      // Check death -> per-slot non-blocking hospital respawn
      if (s.player.health <= 0) {
        this.killSplitSlot(s);
        continue;
      }

      // Update camera + FP rig + nameplate for this slot
      const veh = s.activeVehicle ?? s.passengerOfVehicle;
      const inAnyVeh = Boolean(veh);
      const sRatio = s.activeVehicle
        ? Math.min(1, Math.abs(s.activeVehicle.forwardSpeed) / s.activeVehicle.rig.spec.maxSpeed)
        : s.passengerOfVehicle
          ? Math.min(1, Math.abs(s.passengerOfVehicle.forwardSpeed) / s.passengerOfVehicle.rig.spec.maxSpeed)
          : s.player.isSprintBoosted
            ? 0.88
            : s.player.isSprinting
              ? 0.35
              : 0;
      const fpVehType: 'none' | 'car' | 'bike' | 'airplane' | 'robot' = !inAnyVeh
        ? 'none'
        : s.activeVehicle
          ? isRobotCarClass(s.activeVehicle.classId) && s.activeVehicle.robotTransformed
            ? 'robot'
            : isAirplaneClass(s.activeVehicle.classId)
              ? 'airplane'
              : isBicycleClass(s.activeVehicle.classId) || s.activeVehicle.classId === 'motorcycle'
                ? 'bike'
                : 'car'
          : 'car';

      s.cameraCtrl.updateFollow(
        s.camera,
        dt,
        s.player.x,
        s.player.y,
        s.player.z,
        s.player.heading,
        inAnyVeh,
        sRatio,
        s.manualOrbitTimer <= 0 && !s.passengerOfVehicle,
        s.player.inInterior,
        fpVehType,
        s.player.inInterior
          ? {
              centerX: s.player.interiorCenterX,
              centerZ: s.player.interiorCenterZ,
              halfW: s.player.interiorHalfW + 0.25,
              halfD: s.player.interiorHalfD + 0.25,
            }
          : undefined
      );
      s.fpRig.update(dt, {
        active: s.cameraCtrl.firstPerson,
        mode: fpVehType === 'none' || fpVehType === 'robot' ? 'on_foot' : fpVehType,
        weaponId: fpVehType === 'robot' ? 'rpg' : s.player.inInterior ? 'fists' : s.weaponId,
        steerAngle: s.activeVehicle?.steerAngle ?? 0,
        speed: s.activeVehicle ? s.activeVehicle.forwardSpeed : Math.hypot(s.player.vx, s.player.vz),
        isMoving:
          fpVehType === 'robot'
            ? Math.abs(s.activeVehicle?.forwardSpeed ?? 0) > 0.6
            : !inAnyVeh && Math.hypot(s.player.vx, s.player.vz) > 0.4,
        isSprinting: s.player.isSprinting,
        isSwimming: s.player.isSwimming,
      });

      const promptInfo = this.getSplitSlotInteractionContext(s);
      s.interactionPrompt = promptInfo.prompt;
      s.interactionKind = promptInfo.kind;

      // Clear custom waypoint when this player reaches it outdoors
      if (s.customWaypoint && !s.player.inInterior) {
        const wdx = s.customWaypoint.x - s.player.x;
        const wdz = s.customWaypoint.z - s.player.z;
        if (wdx * wdx + wdz * wdz < 81) {
          s.customWaypoint = null;
          this.missionBanner = {
            title: `${s.tag}: ${this.language === 'ar' ? 'تم الوصول للوجهة' : 'Destination Reached'}`,
            subtitle: this.language === 'ar' ? 'تمت إزالة العلامة من الخريطة.' : 'Waypoint marker cleared.',
            kind: 'info',
          };
          this.bannerTimer = 2.8;
        }
      }

      if (i > 0) {
        const fx = s.player.inInterior && s.activeInterior ? s.activeInterior.exteriorPos.x : s.player.x;
        const fz = s.player.inInterior && s.activeInterior ? s.activeInterior.exteriorPos.z : s.player.z;
        this._splitStreamFocus.push({ x: fx, z: fz });
        if (!s.player.inInterior) {
          this._splitTrafficFocus.push({
            x: s.player.x,
            y: veh ? veh.y : s.player.y,
            z: s.player.z,
            inVehicle: Boolean(veh),
            onImpact: (intensity) => {
              this.sound.playImpact(intensity);
              s.cameraCtrl.addShake(intensity * 0.7);
              if (!veh) s.player.applyDamage(Math.round(intensity * 24));
            },
          });
          const pSpd = s.activeVehicle
            ? Math.abs(s.activeVehicle.forwardSpeed)
            : Math.hypot(s.player.vx, s.player.vz);
          this._splitPedFocus.push({
            x: s.player.x,
            y: veh ? veh.y : s.player.y,
            z: s.player.z,
            speed: pSpd,
            inVehicle: Boolean(s.activeVehicle),
            onVehicleHitPedestrian: (killed) => {
              s.wantedStars = Math.max(s.wantedStars, killed ? 3 : 2);
              this.wanted.setMinimumStars(killed ? 3 : 2);
              this.sound.playImpact(0.45);
            },
          });
          this._splitSnowFocus.push({
            x: s.player.x,
            y: s.player.y,
            z: s.player.z,
            heading: s.player.heading,
            onGround: s.player.onGround,
            inInterior: false,
            isSwimming: s.player.isSwimming,
            inVehicle: Boolean(veh),
          });
        }
      }
    }

    this.localSplit.updateNameplatePositions();

    // 4. Shared World, Weather, Streaming, AI, Weapons, Wanted
    const p0FocusX = p0Slot.player.inInterior && p0Slot.activeInterior ? p0Slot.activeInterior.exteriorPos.x : p0Slot.player.x;
    const p0FocusZ = p0Slot.player.inInterior && p0Slot.activeInterior ? p0Slot.activeInterior.exteriorPos.z : p0Slot.player.z;
    const allIndoors = slots.every((sl) => sl.player.inInterior);
    this.weatherTime.update(dt, p0FocusX, p0FocusZ, allIndoors, true);
    this.world.updateLightsAndWater(
      this.simTime,
      this.weatherTime.isNight(),
      this.weatherTime.rainAmount > 0.25 || this.weatherTime.weather === 'rain',
      this.simTime,
      this.weatherTime.weather === 'snow',
      this.weatherTime.snowAmount,
      this.weatherTime.getSunDirection(this._sunDirTmp),
      this.weatherTime.getSunColor(this._sunColTmp)
    );
    this.snowFootprints.update(
      dt,
      {
        x: p0Slot.player.x,
        y: p0Slot.player.y,
        z: p0Slot.player.z,
        heading: p0Slot.player.heading,
        onGround: p0Slot.player.onGround,
        inInterior: p0Slot.player.inInterior,
        isSwimming: p0Slot.player.isSwimming,
        inVehicle: Boolean(p0Slot.activeVehicle || p0Slot.passengerOfVehicle),
      },
      this.weatherTime.snowAmount,
      this._splitSnowFocus
    );
    this.streamAccum += dt;
    if (this.streamAccum >= 0.25) {
      this.streamAccum = 0;
      this.world.updateStreaming(p0FocusX, p0FocusZ, this.streamRadius, this._splitStreamFocus);
    }
    this.refreshGpsRoute(false);

    const rocketTargets = this.weapons.hasActiveRockets()
      ? [
          ...this.vehicleMgr.vehicles
            .filter((v) => !v.exploded)
            .map((v) => ({ x: v.x, y: v.y, z: v.z, radius: Math.max(1.8, v.rig.spec.width * 0.9) })),
          ...this.traffic.agents
            .filter((a) => !a.exploded && a.rig.root.visible)
            .map((a) => ({ x: a.x, y: a.y, z: a.z, radius: 2.0 })),
          ...this.wanted.getCombatTargets().map((t) => ({ x: t.x, y: t.y, z: t.z, radius: t.radius })),
          ...this.pedestrians.getCombatTargets().map((t) => ({ x: t.x, y: t.y, z: t.z, radius: t.radius })),
        ]
      : this.emptyRocketTargets;
    this.weapons.update(
      dt,
      this.world.colliders,
      rocketTargets,
      (x, y, z) => this.vehicleMgr.emitSmoke(x, y, z, false),
      (rx, ry, rz, fromJet, homingHit) => {
        this.handleRpgDetonation(rx, ry, rz, Boolean(fromJet), Boolean(homingHit));
      },
      { x: p0Slot.player.x, y: p0Slot.player.y, z: p0Slot.player.z }
    );
    this.explosions.update(dt);

    this.traffic.update(
      dt,
      this.simTime,
      this.weatherTime.isNight(),
      p0Slot.player.x,
      p0Slot.activeVehicle ? p0Slot.activeVehicle.y : p0Slot.player.y,
      p0Slot.player.z,
      Boolean(p0Slot.activeVehicle || p0Slot.passengerOfVehicle),
      this.trafficCullDist,
      (intensity) => {
        this.sound.playImpact(intensity);
        p0Slot.cameraCtrl.addShake(intensity * 0.7);
        if (!p0Slot.activeVehicle && !p0Slot.passengerOfVehicle) {
          p0Slot.player.applyDamage(Math.round(intensity * 24));
        }
      },
      this._splitTrafficFocus
    );

    const p0Spd = p0Slot.activeVehicle
      ? Math.abs(p0Slot.activeVehicle.forwardSpeed)
      : Math.hypot(p0Slot.player.vx, p0Slot.player.vz);
    this.pedestrians.update(
      dt,
      p0Slot.player.x,
      p0Slot.activeVehicle ? p0Slot.activeVehicle.y : p0Slot.player.y,
      p0Slot.player.z,
      p0Spd,
      Boolean(p0Slot.activeVehicle),
      this.pedCullDist,
      (killed) => {
        p0Slot.wantedStars = Math.max(p0Slot.wantedStars, killed ? 3 : 2);
        this.wanted.setMinimumStars(killed ? 3 : 2);
        this.sound.playImpact(0.45);
      },
      this._splitPedFocus
    );

    // Police pursue nearest alive outdoor player (never spawn police underground at y = -120)
    const aliveOutdoorSlot = slots.find((s) => !s.dead && !s.player.inInterior);
    const wantedTargetSlot = aliveOutdoorSlot ?? p0Slot;
    const wantedTx = wantedTargetSlot.player.inInterior && wantedTargetSlot.activeInterior
      ? wantedTargetSlot.activeInterior.exteriorPos.x
      : wantedTargetSlot.player.x;
    const wantedTy = wantedTargetSlot.player.inInterior ? 0 : wantedTargetSlot.player.y;
    const wantedTz = wantedTargetSlot.player.inInterior && wantedTargetSlot.activeInterior
      ? wantedTargetSlot.activeInterior.exteriorPos.z
      : wantedTargetSlot.player.z;
    const camDirX = -Math.sin(wantedTargetSlot.cameraCtrl.yaw);
    const camDirZ = -Math.cos(wantedTargetSlot.cameraCtrl.yaw);
    this.wanted.update(
      dt,
      wantedTx,
      wantedTy,
      wantedTz,
      Boolean(wantedTargetSlot.activeVehicle),
      camDirX,
      camDirZ,
      this.world.colliders,
      this.weatherTime.isNight(),
      (dmg) => {
        if (!aliveOutdoorSlot) return;
        this.sound.playImpact(0.75);
        aliveOutdoorSlot.cameraCtrl.addShake(0.65);
        if (!aliveOutdoorSlot.activeVehicle) aliveOutdoorSlot.player.applyDamage(dmg);
        else {
          this.vehicleMgr.applyDamage(aliveOutdoorSlot.activeVehicle, Math.round(dmg * 0.7), (v) =>
            this.handleSplitVehicleDestroyed(v)
          );
        }
      },
      (ox, oy, oz, dx, dy, dz, hitTarget) => {
        this.weapons.spawnTracer(ox, oy, oz, dx, dy, dz, true);
        this.sound.playGunshot(false);
        if (hitTarget && aliveOutdoorSlot) {
          aliveOutdoorSlot.player.applyDamage(aliveOutdoorSlot.activeVehicle ? 3 : 8);
          aliveOutdoorSlot.cameraCtrl.addShake(0.18);
        }
      },
      () => {
        for (const sl of slots) sl.wantedStars = 0;
        this.sound.playMissionCue('success');
      },
      (ox, oy, oz, isDirectHit, tx, ty, tz) => {
        if (!aliveOutdoorSlot) return;
        this.sound.playRpgLaunch();
        this.weapons.launchJetRocket(ox, oy, oz, isDirectHit, tx, ty, tz);
      }
    );

    // Continuous audio follows P1 (or first active driver)
    const audioSlot = p0Slot;
    const audioRatio = audioSlot.activeVehicle
      ? Math.min(1, Math.abs(audioSlot.activeVehicle.forwardSpeed) / audioSlot.activeVehicle.rig.spec.maxSpeed)
      : 0;
    this.sound.updateContinuous({
      dt,
      inVehicle: Boolean(audioSlot.activeVehicle),
      vehicleClass: audioSlot.activeVehicle?.classId ?? 'sedan',
      speedRatio: audioRatio,
      drifting: Boolean(audioSlot.activeVehicle?.drifting),
      weather: this.weatherTime.weather,
      policeActive: this.wanted.stars > 0,
      nearestPoliceDist: this.wanted.nearestPoliceDist,
      paused: false,
    });
    void rawDt;
  }

  private renderSplitScreenViewports(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const viewports = computeSplitViewports(w, h, this.localSplit.playerCount);
    const slots = this.localSplit.slots;

    this.renderer.setScissorTest(true);

    // Ensure all FP viewmodels start hidden so camera i only draws its own FP rig
    for (let k = 0; k < slots.length; k++) {
      slots[k].fpRig.root.visible = false;
    }

    for (let i = 0; i < slots.length && i < viewports.length; i++) {
      const s = slots[i];
      const vp = viewports[i];
      const aspect = vp.w / Math.max(1, vp.h);
      if (Math.abs(s.camera.aspect - aspect) > 0.002) {
        s.camera.aspect = aspect;
        s.camera.updateProjectionMatrix();
      }

      // Per-viewport interior isolation so each player sees their own room (or shared room) independently
      const viewportInteriorId = s.player.inInterior && s.activeInterior ? s.activeInterior.id : null;
      this.interiors.setActiveInterior(viewportInteriorId);

      // Per-camera visibility isolation
      s.fpRig.root.visible = s.cameraCtrl.firstPerson && !s.dead;
      const savedOwnVis = s.player.root.visible;
      if (s.cameraCtrl.firstPerson) {
        s.player.root.visible = false;
      }
      const savedCabVis = s.activeVehicle ? s.activeVehicle.rig.cabinGroup.visible : true;
      if (s.activeVehicle) {
        const isOpenRider =
          isBicycleClass(s.activeVehicle.classId) || s.activeVehicle.classId === 'motorcycle';
        const isRobotMorphed =
          isRobotCarClass(s.activeVehicle.classId) && s.activeVehicle.robotProgress > 0.45;
        s.activeVehicle.rig.cabinGroup.visible =
          isRobotMorphed || !(s.cameraCtrl.firstPerson && !isOpenRider);
      }

      // Show OTHER alive players' floating P1/P2/P3/P4 nameplates in the same space; hide own nameplate
      for (let k = 0; k < slots.length; k++) {
        const other = slots[k];
        const sameSpace =
          other.player.inInterior === s.player.inInterior &&
          (!s.player.inInterior || other.activeInterior?.id === viewportInteriorId);
        other.nameplate.sprite.visible = k !== i && !other.dead && sameSpace;
      }

      this.renderer.setViewport(vp.x, vp.y, vp.w, vp.h);
      this.renderer.setScissor(vp.x, vp.y, vp.w, vp.h);
      this.renderer.render(this.scene, s.camera);

      // Restore visibility for subsequent cameras in this frame
      s.fpRig.root.visible = false;
      s.player.root.visible = savedOwnVis;
      if (s.activeVehicle) {
        s.activeVehicle.rig.cabinGroup.visible = savedCabVis;
      }
    }

    this.interiors.setActiveInterior(null);
    for (let k = 0; k < slots.length; k++) {
      slots[k].nameplate.sprite.visible = false;
    }
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
  }

  private processEdgeInputs(): void {
    if (this.localSplit.active) {
      this.processSplitEdgeInputs();
      return;
    }
    if (this.justPressed.has('Escape')) {
      this.togglePause();
    }
    if (this.justPressed.has('KeyN')) {
      this.toggleMute();
    }
    if (this.dodge.active) {
      this.justPressed.clear();
      return;
    }
    if (this.justPressed.has('KeyM') && (this.phase === 'playing' || this.phase === 'map')) {
      this.toggleMap();
    }
    if (this.justPressed.has('KeyP') && (this.phase === 'playing' || this.phase === 'phone')) {
      this.togglePhone();
    }
    if (this.justPressed.has('KeyB') && (this.phase === 'playing' || this.phase === 'backpack')) {
      this.toggleBackpack();
    }
    if (this.justPressed.has('KeyC') && this.phase === 'playing') {
      this.toggleFirstPerson();
    }

    if (this.phase !== 'playing') {
      this.justPressed.clear();
      return;
    }

    if (this.story.isDialogueOpen()) {
      if (
        this.justPressed.has('Enter') ||
        this.justPressed.has('NumpadEnter') ||
        this.justPressed.has('Space')
      ) {
        this.advanceStoryDialogue();
      }
      this.justPressed.clear();
      return;
    }

    if (this.justPressed.has('KeyT')) {
      this.weatherTime.advanceTimePreset();
    }
    if (this.justPressed.has('KeyY')) {
      this.weatherTime.cycleWeather();
    }

    // Weapon selection [1-6 / Tab]
    if (this.justPressed.has('Digit1')) this.weapons.selectWeapon('fists');
    if (this.justPressed.has('Digit2')) this.weapons.selectWeapon('pistol');
    if (this.justPressed.has('Digit3')) this.weapons.selectWeapon('smg');
    if (this.justPressed.has('Digit4')) this.weapons.selectWeapon('shotgun');
    if (this.justPressed.has('Digit5')) this.weapons.selectWeapon('rifle');
    if (this.justPressed.has('Digit6')) this.weapons.selectWeapon('rpg');
    if (this.justPressed.has('Tab')) this.weapons.cycleWeapon();

    if (this.vehicleDoorTransition || this.portalDoorTransition) {
      this.justPressed.clear();
      return;
    }

    // Enter / Exit / Hijack ANY Vehicle [F] + Multiplayer Passenger Riding
    if (this.justPressed.has('KeyF') && !this.player.inInterior) {
      if (this.multiplayer.passenger.role === 'passenger') {
        const exitPt = this.multiplayer.exitPassengerVehicle();
        if (exitPt) {
          this.player.x = exitPt.x;
          this.player.y = exitPt.y;
          this.player.z = exitPt.z;
        }
        this.player.vx = 0;
        this.player.vz = 0;
        this.player.setRidingPose('none', 0, 0);
        this.player.root.visible = !this.cameraCtrl.firstPerson;
        this.sound.playDoorLatch();
        this.pushHud();
      } else if (this.activeVehicle) {
        const exitedVeh = this.activeVehicle;
        const exitedId = exitedVeh.id;
        exitedVeh.occupiedByPlayer = false;
        exitedVeh.rig.cabinGroup.visible = true;
        const exitSideX = Math.cos(exitedVeh.heading) * (exitedVeh.rig.spec.width * 0.8 + 0.7);
        const exitSideZ = -Math.sin(exitedVeh.heading) * (exitedVeh.rig.spec.width * 0.8 + 0.7);
        const targetExitX = exitedVeh.x + exitSideX;
        const targetExitZ = exitedVeh.z + exitSideZ;
        const isCarWithDoor =
          exitedVeh.classId !== 'motorcycle' &&
          !isBicycleClass(exitedVeh.classId) &&
          exitedVeh.classId !== 'airplane';
        const useHyperExit =
          this.qualityMode === 'hyper' &&
          !this.story.active &&
          isCarWithDoor &&
          Math.abs(exitedVeh.forwardSpeed) < 9.5;

        this.activeVehicle = null;
        this.clearAutoFlightWaypoint();
        this.sound.playDoorLatch();

        if (useHyperExit) {
          exitedVeh.targetDoorOpen = 1;
          exitedVeh.suspensionBounce = 0.065;
          const doorX = exitedVeh.x + Math.cos(exitedVeh.heading) * (exitedVeh.rig.spec.width * 0.48);
          const doorZ = exitedVeh.z - Math.sin(exitedVeh.heading) * (exitedVeh.rig.spec.width * 0.48);
          const outHeading = Math.atan2(targetExitX - doorX, targetExitZ - doorZ);
          this.player.setTransitionPose(doorX, exitedVeh.y, doorZ, outHeading, 0);
          this.player.root.visible = !this.cameraCtrl.firstPerson;
          this.multiplayer.notifyVehicleExited(exitedId, targetExitX, exitedVeh.y, targetExitZ);
          this.vehicleDoorTransition = {
            mode: 'exit',
            vehicle: exitedVeh,
            elapsed: 0,
            duration: 0.38,
            startX: doorX,
            startY: exitedVeh.y,
            startZ: doorZ,
            endX: targetExitX,
            endY: exitedVeh.y,
            endZ: targetExitZ,
            heading: outHeading,
          };
        } else {
          this.player.x = targetExitX;
          this.player.z = targetExitZ;
          this.player.y = exitedVeh.y;
          this.player.vx = 0;
          this.player.vz = 0;
          this.player.setRidingPose('none', 0, 0);
          this.player.root.visible = !this.cameraCtrl.firstPerson;
          this.multiplayer.notifyVehicleExited(exitedId, this.player.x, this.player.y, this.player.z);
        }
        this.pushHud();
      } else {
        const ctx = this.getInteractionContext();
        const beginBoardVehicle = (veh: WorldVehicle, afterBoard?: () => void) => {
          const isCarWithDoor =
            veh.classId !== 'motorcycle' &&
            !isBicycleClass(veh.classId) &&
            veh.classId !== 'airplane';
          const useHyperEnter =
            this.qualityMode === 'hyper' &&
            !this.story.active &&
            isCarWithDoor &&
            Math.abs(veh.forwardSpeed) < 7;

          const finalize = () => {
            this.activeVehicle = veh;
            this.activeVehicle.occupiedByPlayer = true;
            this.activeVehicle.targetDoorOpen = 0;
            this.activeVehicle.suspensionBounce = -0.075;
            const isOpenBike = veh.classId === 'motorcycle' || isBicycleClass(veh.classId);
            this.player.root.visible = isOpenBike && !this.cameraCtrl.firstPerson;
            this.sound.playDoorLatch();
            if (veh.classId === 'police') {
              this.wanted.setMinimumStars(1);
            }
            this.onBoardFlightVehicle(veh);
            if (this.story.active) {
              this.story.onPlayerBoardedVehicle(veh, this.getStoryCallbacks(), this.language);
            }
            afterBoard?.();
            this.multiplayer.notifyVehicleEntered(veh, veh.rig.paintMat.color.getHex());
          };

          if (useHyperEnter) {
            veh.targetDoorOpen = 1;
            this.sound.playDoorLatch();
            const doorX = veh.x - Math.cos(veh.heading) * (veh.rig.spec.width * 0.42);
            const doorZ = veh.z + Math.sin(veh.heading) * (veh.rig.spec.width * 0.42);
            const boardHeading = Math.atan2(doorX - this.player.x, doorZ - this.player.z);
            this.vehicleDoorTransition = {
              mode: 'enter',
              vehicle: veh,
              elapsed: 0,
              duration: 0.4,
              startX: this.player.x,
              startY: this.player.y,
              startZ: this.player.z,
              endX: doorX,
              endY: veh.y,
              endZ: doorZ,
              heading: Number.isFinite(boardHeading) ? boardHeading : veh.heading,
              finalizeEnter: finalize,
            };
          } else {
            finalize();
          }
        };

        if (ctx.nearRemoteVehicle) {
          this.multiplayer.requestBoardRemoteVehicle(ctx.nearRemoteVehicle);
          this.sound.playDoorLatch();
        } else if (ctx.nearVehicle) {
          beginBoardVehicle(ctx.nearVehicle);
        } else if (ctx.nearPoliceUnit) {
          const snap = this.wanted.hijackPoliceCruiser(ctx.nearPoliceUnit);
          const hijacked = this.vehicleMgr.spawnHijackedVehicle('police', snap.x, snap.z, snap.heading, 0x0f172a);
          hijacked.headlightsOn = this.weatherTime.isNight();
          beginBoardVehicle(hijacked, () => {
            this.wanted.setMinimumStars(1);
          });
        } else if (ctx.nearTrafficAgent) {
          const snap = this.traffic.hijackAgent(ctx.nearTrafficAgent);
          this.pedestrians.spawnEjectedDriver(snap.x, snap.z, snap.heading);
          const hijacked = this.vehicleMgr.spawnHijackedVehicle(
            snap.classId,
            snap.x,
            snap.z,
            snap.heading,
            snap.colorHex
          );
          hijacked.hp = snap.hp;
          hijacked.headlightsOn = this.weatherTime.isNight();
          hijacked.rig.damage.front = snap.damage.front;
          hijacked.rig.damage.rear = snap.damage.rear;
          hijacked.rig.damage.left = snap.damage.left;
          hijacked.rig.damage.right = snap.damage.right;
          beginBoardVehicle(hijacked, () => {
            this.pedestrians.triggerPanicNear(snap.x, snap.z, 22);
            this.wanted.setMinimumStars(1);
          });
        }
      }
    }

    // Deploy / Fold Flight Wings on 24K Gold Flying Cars OR Transform Robot Cars [X]
    if (this.justPressed.has('KeyX') && this.activeVehicle) {
      if (isFlyingCarClass(this.activeVehicle.classId)) {
        this.toggleVehicleWings();
      } else if (isRobotCarClass(this.activeVehicle.classId)) {
        this.toggleRobotTransform();
      }
    }

    // Explicit Punch / Fire edge presses (disabled while riding as vehicle passenger)
    const isPassenger = this.multiplayer.passenger.role === 'passenger';
    if (!isPassenger && (this.justPressed.has('PunchAction') || this.justPressed.has('KeyV'))) {
      this.handlePunchAction();
    }
    if (!isPassenger && (this.justPressed.has('FireWeapon') || this.justPressed.has('KeyG'))) {
      this.handleWeaponFire();
    }

    // Vehicle Lights / Signals / Horn
    if (this.activeVehicle) {
      if (this.justPressed.has('KeyL')) {
        this.activeVehicle.headlightsOn = !this.activeVehicle.headlightsOn;
        this.activeVehicle.headlightsManualOverride = true;
        this.sound.playDoorLatch();
        this.pushHud();
      }
      if (this.justPressed.has('KeyQ')) {
        this.activeVehicle.turnSignal = this.activeVehicle.turnSignal === -1 ? 0 : -1;
      }
      if (this.justPressed.has('KeyE')) {
        this.activeVehicle.turnSignal = this.activeVehicle.turnSignal === 1 ? 0 : 1;
      }
      if (this.justPressed.has('KeyH')) {
        if (isBicycleClass(this.activeVehicle.classId)) {
          this.sound.playBikeBell();
        } else {
          this.sound.playHorn();
          this.multiplayer.notifyHorn(this.activeVehicle.x, this.activeVehicle.y, this.activeVehicle.z);
        }
        this.pedestrians.triggerPanicNear(this.activeVehicle.x, this.activeVehicle.z, 18);
      }
    } else if (this.justPressed.has('KeyE')) {
      if (
        this.story.active &&
        this.story.handleInteractKey(
          this.player.x,
          this.player.z,
          this.player.inInterior,
          Boolean(this.activeVehicle),
          this.getStoryCallbacks(),
          this.language
        )
      ) {
        this.justPressed.clear();
        return;
      }
      // On-foot contextual interaction
      const ctx = this.getInteractionContext();
      if (ctx.nearMissionId) {
        this.startMissionById(ctx.nearMissionId);
      } else if (ctx.nearPortal) {
        if (ctx.nearPortal.kind === 'house' && !this.ownedHouses.has(ctx.nearPortal.id)) {
          const hPrice = ctx.nearPortal.housePrice ?? 5500;
          const hName = this.language === 'ar' ? ctx.nearPortal.nameAr : ctx.nearPortal.name;
          if (this.money >= hPrice) {
            this.money -= hPrice;
            this.ownedHouses.add(ctx.nearPortal.id);
            this.world.syncOwnedHouseSigns(this.ownedHouses);
            this.sound.playMissionCue('step');
            this.missionBanner = {
              title: this.language === 'ar' ? `تم شراء ${hName}!` : `Purchased ${hName}!`,
              subtitle:
                this.language === 'ar'
                  ? 'أصبح البيت ملكك الآن. اضغط E للدخول وتناول الطعام والنوم.'
                  : 'You now own this home! Press E again to enter.',
              kind: 'success',
            };
            this.bannerTimer = 3.8;
          } else {
            this.missionBanner = {
              title: this.language === 'ar' ? 'المنزل مقفل!' : 'House Locked!',
              subtitle:
                this.language === 'ar'
                  ? `يجب شراء ${hName} أولاً ($${hPrice.toLocaleString()}) قبل الدخول.`
                  : `You must buy ${hName} ($${hPrice.toLocaleString()}) before entering.`,
              kind: 'fail',
            };
            this.bannerTimer = 3.5;
          }
        } else {
          const targetPortal = ctx.nearPortal;
          if (this.qualityMode === 'hyper' && !this.story.active) {
            const dirSign =
              targetPortal.kind === 'gunshop' ||
              targetPortal.kind === 'skins' ||
              targetPortal.kind === 'dealership'
                ? 1
                : -1;
            const doorTargetX = targetPortal.exteriorPos.x;
            const doorTargetY = targetPortal.exteriorPos.y;
            const doorTargetZ = targetPortal.exteriorPos.z + dirSign * 2.1;
            const walkHeading = Math.atan2(doorTargetX - this.player.x, doorTargetZ - this.player.z);
            this.world.setPortalDoorTarget(targetPortal.id, 1);
            this.sound.playDoorLatch();
            this.portalDoorTransition = {
              mode: 'enter',
              portal: targetPortal,
              elapsed: 0,
              duration: 0.48,
              startX: this.player.x,
              startY: this.player.y,
              startZ: this.player.z,
              endX: doorTargetX,
              endY: doorTargetY,
              endZ: doorTargetZ,
              heading: Number.isFinite(walkHeading) ? walkHeading : Math.PI,
            };
          } else {
            this.enterPortalImmediate(targetPortal);
          }
        }
      } else if (ctx.nearPs5Station !== null) {
        this.startPs5Session();
      } else if (ctx.nearVendingMachine && this.activeInterior) {
        this.phase = 'interior_shop';
        this.pushHud();
      } else if (ctx.nearHouseFood) {
        this.executeInteriorAction('house_eat');
      } else if (ctx.nearHouseBed) {
        this.executeInteriorAction('house_sleep');
      } else if (ctx.nearInteriorExit) {
        this.exitInterior();
      } else if (this.player.inInterior && this.activeInterior) {
        this.phase = 'interior_shop';
      }
    }

    this.justPressed.clear();
  }

  private tick = (): void => {
    if (this.disposed) return;

    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    this.simTime += dt;

    // FPS meter
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    this.processEdgeInputs();

    if (this.phase === 'title') {
      this.weatherTime.update(dt * 0.25, 0, 0, false, false);
      this.world.updateLightsAndWater(
        this.simTime,
        this.weatherTime.isNight(),
        this.weatherTime.rainAmount > 0.25 || this.weatherTime.weather === 'rain',
        this.simTime,
        this.weatherTime.weather === 'snow',
        this.weatherTime.snowAmount,
        this.weatherTime.getSunDirection(this._sunDirTmp),
        this.weatherTime.getSunColor(this._sunColTmp)
      );
      this.world.updatePortalDoors(dt);
      this.world.updateStreaming(0, 0, this.streamRadius);
      this.fpRig.root.visible = false;
      this.traffic.update(dt, this.simTime, this.weatherTime.isNight(), 0, 0, 0, false, this.trafficCullDist, () => {});
      this.cameraCtrl.updateTitleOrbit(this.camera, this.simTime);
    } else if (this.phase === 'playing') {
      if (this.dodge.active) {
        const keySteer =
          (this.held.has('ArrowRight') || this.held.has('KeyD') ? 1 : 0) -
          (this.held.has('ArrowLeft') || this.held.has('KeyA') ? 1 : 0);
        const steer = this.dodgeSteerDir !== 0 ? this.dodgeSteerDir : keySteer;
        const wasCrashed = this.dodge.crashed;
        this.dodge.update(dt, steer, this.camera, {
          onAwardRewardCash: (amount) => {
            this.money += amount;
            this.persistDodgeProgress();
            this.pushHud();
          },
          onPlayRewardChime: () => this.sound.playMissionCue('success'),
          onPlaySpeedUpCue: () => this.sound.playMissionCue('step'),
          onPlayCrash: (wx, wy, wz) => {
            this.sound.playImpact(1.0);
            this.explosions.triggerDustBurst(wx, wy, wz);
            this.persistDodgeProgress();
          },
          onBestTimeUpdated: (bestSec) => {
            this.dodgeBestTimeSec = Math.max(this.dodgeBestTimeSec, bestSec);
            this.persistDodgeProgress();
          },
        });
        this.weatherTime.update(dt, this.dodge.focusX, this.dodge.focusZ, false, false);
        this.world.updateLightsAndWater(
          this.simTime,
          this.weatherTime.isNight(),
          this.weatherTime.rainAmount > 0.25 || this.weatherTime.weather === 'rain',
          this.simTime,
          this.weatherTime.weather === 'snow',
          this.weatherTime.snowAmount,
          this.weatherTime.getSunDirection(this._sunDirTmp),
          this.weatherTime.getSunColor(this._sunColTmp)
        );
        this.explosions.update(dt);
        this.sound.updateContinuous({
          dt,
          inVehicle: !this.dodge.crashed,
          vehicleClass: 'sports',
          speedRatio: this.dodge.crashed ? 0 : Math.min(1, this.dodge.currentSpeedKmh / 160),
          drifting: Math.abs(steer) > 0.4,
          weather: this.weatherTime.weather,
          policeActive: false,
          nearestPoliceDist: 9999,
          paused: this.dodge.crashed,
        });
        if (!wasCrashed && this.dodge.crashed) {
          this.pushHud();
        }
      } else if (this.localSplit.active) {
        this.tickLocalSplitScreen(dt, rawDt);
      } else {
        this.manualOrbitTimer = Math.max(0, this.manualOrbitTimer - dt);
        if (this.worldBorderNoticeTimer > 0) this.worldBorderNoticeTimer = Math.max(0, this.worldBorderNoticeTimer - dt);
        if (this.bannerTimer > 0) {
          this.bannerTimer -= dt;
          if (this.bannerTimer <= 0) this.missionBanner = null;
        }

        if (!this.multiplayer.isActive() && !this.story.active) {
          this.autoSaveAccum += rawDt;
          if (this.autoSaveAccum >= 8.0) {
            this.autoSaveAccum = 0;
            this.saveSinglePlayerProgress(false);
          }
        }

        // Sync held weapon mesh visibility
        const allowInteriorWeapon = this.story.canShootInInterior();
        this.player.setHeldWeaponVisual(
          this.weapons.currentWeapon,
          !this.activeVehicle &&
          !this.player.isSwimming &&
          (!this.player.inInterior || allowInteriorWeapon) &&
          !this.cameraCtrl.firstPerson &&
          this.weapons.currentWeapon !== 'fists'
      );

      // Continuous firing (hold Fire button on mobile or hold G on desktop, including Robot Infinite RPG!)
      const inRobotRpgMode = Boolean(
        this.activeVehicle &&
          isRobotCarClass(this.activeVehicle.classId) &&
          this.activeVehicle.robotTransformed &&
          !this.activeVehicle.exploded
      );
      if (
        !this.story.isDialogueOpen() &&
        !this.story.zombiePhoneModalOpen &&
        !this.story.zombieExtractedModal &&
        (this.firingActive || this.held.has('KeyG')) &&
        (!this.player.inInterior || allowInteriorWeapon) &&
        (!this.activeVehicle || inRobotRpgMode)
      ) {
        this.handleWeaponFire();
      }

        const dialogueFreeze =
          this.story.isDialogueOpen() ||
          this.story.zombiePhoneModalOpen ||
          this.story.zombieExtractedModal ||
          Boolean(this.vehicleDoorTransition) ||
          Boolean(this.portalDoorTransition);

      // 1. Update Player or Active Vehicle (or Hyper Door/Boarding Transitions)
      if (this.vehicleDoorTransition) {
        const tr = this.vehicleDoorTransition;
        tr.elapsed += dt;
        const p = Math.min(1, tr.elapsed / tr.duration);
        const smooth = p * p * (3 - 2 * p);
        const px = THREE.MathUtils.lerp(tr.startX, tr.endX, smooth);
        const py = THREE.MathUtils.lerp(tr.startY, tr.endY, smooth);
        const pz = THREE.MathUtils.lerp(tr.startZ, tr.endZ, smooth);
        this.player.setTransitionPose(px, py, pz, tr.heading, p * Math.PI * 2.4);
        this.player.root.visible = !this.cameraCtrl.firstPerson;
        this.vehicleMgr.update(
          dt,
          null,
          { throttle: 0, steer: 0, handbrake: false, climb: 0 },
          this.world.colliders,
          this.weatherTime.weather,
          this.weatherTime.isNight(),
          () => {},
          (v) => this.handleVehicleDestroyed(v, false),
          undefined,
          this.player.x,
          this.player.z
        );
        if (p >= 1) {
          this.vehicleDoorTransition = null;
          if (tr.mode === 'enter') {
            tr.finalizeEnter?.();
          } else {
            tr.vehicle.targetDoorOpen = 0;
            this.player.setRidingPose('none', 0, 0);
          }
        }
      } else if (this.portalDoorTransition) {
        const ptr = this.portalDoorTransition;
        ptr.elapsed += dt;
        const p = Math.min(1, ptr.elapsed / ptr.duration);
        const smooth = p * p * (3 - 2 * p);
        const px = THREE.MathUtils.lerp(ptr.startX, ptr.endX, smooth);
        const py = THREE.MathUtils.lerp(ptr.startY, ptr.endY, smooth);
        const pz = THREE.MathUtils.lerp(ptr.startZ, ptr.endZ, smooth);
        this.player.setTransitionPose(px, py, pz, ptr.heading, p * Math.PI * 2.8);
        this.player.root.visible = !this.cameraCtrl.firstPerson;
        this.vehicleMgr.update(
          dt,
          null,
          { throttle: 0, steer: 0, handbrake: false, climb: 0 },
          this.world.colliders,
          this.weatherTime.weather,
          this.weatherTime.isNight(),
          () => {},
          (v) => this.handleVehicleDestroyed(v, false),
          undefined,
          this.player.x,
          this.player.z
        );
        if (p >= 1) {
          this.portalDoorTransition = null;
          this.player.setRidingPose('none', 0, 0);
          this.world.setPortalDoorTarget(ptr.portal.id, 0);
          if (ptr.mode === 'enter') {
            this.enterPortalImmediate(ptr.portal);
          }
        }
      } else if (this.activeVehicle) {
        const kbThrottle =
          (this.held.has('KeyW') || this.held.has('ArrowUp') ? 1 : 0) -
          (this.held.has('KeyS') || this.held.has('ArrowDown') ? 1 : 0);
        const kbSteer =
          (this.held.has('KeyA') || this.held.has('ArrowLeft') ? 1 : 0) -
          (this.held.has('KeyD') || this.held.has('ArrowRight') ? 1 : 0);
        const throttle = dialogueFreeze ? 0 : Math.abs(kbThrottle) > 0 ? kbThrottle : this.virtualInput.throttle;
        const steer = dialogueFreeze ? 0 : Math.abs(kbSteer) > 0 ? kbSteer : this.virtualInput.steer;
        const handbrake = dialogueFreeze ? true : this.held.has('Space') || this.virtualInput.handbrake;
        const kbClimb =
          (this.held.has('Space') ? 1 : 0) -
          (this.held.has('ShiftLeft') || this.held.has('ShiftRight') ? 1 : 0);
        const climb = dialogueFreeze ? 0 : kbClimb !== 0 ? kbClimb : this.virtualInput.climb;

        const activeCanFly = canFlyVehicle(this.activeVehicle.classId);
        const wasWingsDeployed = Boolean(this.activeVehicle.wingsDeployed);
        this.vehicleMgr.update(
          dt,
          this.activeVehicle,
          { throttle, steer, handbrake, climb },
          this.world.colliders,
          this.weatherTime.weather,
          this.weatherTime.isNight(),
          (intensity) => {
            this.sound.playImpact(intensity);
            this.cameraCtrl.addShake(intensity * 0.85);
            if (this.activeVehicle) {
              this.pedestrians.triggerPanicNear(this.activeVehicle.x, this.activeVehicle.z, 24);
            }
          },
          (v) => {
            this.handleVehicleDestroyed(v, v === this.activeVehicle);
          },
          () => this.notifyWorldBorder(activeCanFly),
          this.player.x,
          this.player.z,
          this.cameraCtrl.firstPerson
        );

        if (this.activeVehicle && !wasWingsDeployed && this.activeVehicle.wingsDeployed) {
          this.activateAutoFlightWaypoint(this.activeVehicle);
        }

        if (this.activeVehicle) {
          this.player.x = this.activeVehicle.x;
          this.player.y = this.activeVehicle.y;
          this.player.z = this.activeVehicle.z;
          this.player.heading = this.activeVehicle.heading;

          const isBike = isBicycleClass(this.activeVehicle.classId);
          const isOpenRider = isBike || this.activeVehicle.classId === 'motorcycle';
          const isRobotMorphed = isRobotCarClass(this.activeVehicle.classId) && this.activeVehicle.robotProgress > 0.45;
          this.activeVehicle.rig.cabinGroup.visible =
            isRobotMorphed || !(this.cameraCtrl.firstPerson && !isOpenRider);
          this.player.root.visible = isOpenRider && !this.cameraCtrl.firstPerson;
          if (isOpenRider) {
            this.player.root.position.set(this.activeVehicle.x, this.activeVehicle.y, this.activeVehicle.z);
            this.player.root.rotation.y = this.activeVehicle.heading;
            this.player.root.rotation.z = this.activeVehicle.roll;
            this.player.setRidingPose(
              isBike ? 'bicycle' : 'motorcycle',
              this.activeVehicle.pedalPhase,
              this.activeVehicle.steerAngle
            );
          } else {
            this.player.setRidingPose('none', 0, 0);
          }
        }
      } else if (this.multiplayer.passenger.role === 'passenger') {
        this.vehicleMgr.update(
          dt,
          null,
          { throttle: 0, steer: 0, handbrake: false, climb: 0 },
          this.world.colliders,
          this.weatherTime.weather,
          this.weatherTime.isNight(),
          () => {},
          (v) => this.handleVehicleDestroyed(v, false),
          undefined,
          this.player.x,
          this.player.z
        );
        const seatPose = this.multiplayer.getPassengerWorldPose();
        if (seatPose) {
          this.player.x = seatPose.x;
          this.player.y = seatPose.y;
          this.player.z = seatPose.z;
          this.player.vx = 0;
          this.player.vz = 0;
          this.player.heading = seatPose.heading;
          this.player.root.position.set(seatPose.x, seatPose.y, seatPose.z);
          this.player.root.rotation.y = seatPose.heading;
          this.player.root.visible = false;
        }
      } else {
        this.player.setRidingPose('none', 0, 0);
        this.player.root.visible = !this.cameraCtrl.firstPerson;
        this.vehicleMgr.update(
          dt,
          null,
          { throttle: 0, steer: 0, handbrake: false, climb: 0 },
          this.world.colliders,
          this.weatherTime.weather,
          this.weatherTime.isNight(),
          () => {},
          (v) => this.handleVehicleDestroyed(v, false),
          undefined,
          this.player.x,
          this.player.z
        );

        const kbMoveX =
          (this.held.has('KeyD') || this.held.has('ArrowRight') ? 1 : 0) -
          (this.held.has('KeyA') || this.held.has('ArrowLeft') ? 1 : 0);
        const kbMoveZ =
          (this.held.has('KeyW') || this.held.has('ArrowUp') ? 1 : 0) -
          (this.held.has('KeyS') || this.held.has('ArrowDown') ? 1 : 0);
        const moveX = dialogueFreeze ? 0 : Math.abs(kbMoveX) > 0 ? kbMoveX : this.virtualInput.moveX;
        const moveZ = dialogueFreeze ? 0 : Math.abs(kbMoveZ) > 0 ? kbMoveZ : this.virtualInput.moveZ;
        const kbSprint = this.held.has('ShiftLeft') || this.held.has('ShiftRight');
        const sprint = dialogueFreeze ? false : kbSprint || this.virtualInput.sprint;
        const sprintBoost = dialogueFreeze ? false : kbSprint || this.virtualInput.sprintBoost;
        const jump = dialogueFreeze ? false : this.held.has('Space') || this.virtualInput.jump;

        this.player.update(
          dt,
          { moveX, moveZ, sprint, sprintBoost, jumpJustPressed: jump },
          this.cameraCtrl.yaw,
          this.world.colliders,
          (sp, inW) => this.sound.playFootstep(sp, inW),
          (dmg) => {
            this.sound.playImpact(dmg / 40);
            this.cameraCtrl.addShake(0.5);
          },
          () => this.notifyWorldBorder(false)
        );
      }

      this.multiplayer.update(dt, this.weatherTime.isNight(), this.activeVehicle);

      // 2. Camera Follow + First-Person Viewmodel Sync
      const passengerVehicle =
        this.multiplayer.passenger.role === 'passenger' && this.multiplayer.passenger.vehicleId
          ? this.multiplayer.getRemoteVehicle(this.multiplayer.passenger.vehicleId)
          : undefined;
      const inAnyVehicle = Boolean(this.activeVehicle || passengerVehicle);
      const speedRatio = this.activeVehicle
        ? Math.min(1, Math.abs(this.activeVehicle.forwardSpeed) / this.activeVehicle.rig.spec.maxSpeed)
        : passengerVehicle
          ? Math.min(1, Math.abs(passengerVehicle.state.forwardSpeed) / passengerVehicle.rig.spec.maxSpeed)
          : this.player.isSprintBoosted
            ? 0.88
            : this.player.isSprinting
              ? 0.35
              : 0;

      const fpVehicleType: 'none' | 'car' | 'bike' | 'airplane' | 'robot' = !inAnyVehicle
        ? 'none'
        : this.activeVehicle
          ? isRobotCarClass(this.activeVehicle.classId) && this.activeVehicle.robotTransformed
            ? 'robot'
            : isAirplaneClass(this.activeVehicle.classId)
              ? 'airplane'
              : isBicycleClass(this.activeVehicle.classId) || this.activeVehicle.classId === 'motorcycle'
                ? 'bike'
                : 'car'
          : 'car';

      this.cameraCtrl.updateFollow(
        this.camera,
        dt,
        this.player.x,
        this.player.y,
        this.player.z,
        this.player.heading,
        inAnyVehicle,
        speedRatio,
        this.manualOrbitTimer <= 0,
        this.player.inInterior,
        fpVehicleType,
        this.player.inInterior
          ? {
              centerX: this.player.interiorCenterX,
              centerZ: this.player.interiorCenterZ,
              halfW: this.player.interiorHalfW + 0.25,
              halfD: this.player.interiorHalfD + 0.25,
            }
          : undefined
      );

      this.fpRig.update(dt, {
        active: this.cameraCtrl.firstPerson,
        mode: fpVehicleType === 'none' || fpVehicleType === 'robot' ? 'on_foot' : fpVehicleType,
        weaponId:
          fpVehicleType === 'robot'
            ? 'rpg'
            : !this.player.inInterior || allowInteriorWeapon
              ? this.weapons.currentWeapon
              : 'fists',
        steerAngle: this.activeVehicle?.steerAngle ?? 0,
        speed: this.activeVehicle ? this.activeVehicle.forwardSpeed : Math.hypot(this.player.vx, this.player.vz),
        isMoving:
          fpVehicleType === 'robot'
            ? Math.abs(this.activeVehicle?.forwardSpeed ?? 0) > 0.6
            : !this.activeVehicle && Math.hypot(this.player.vx, this.player.vz) > 0.4,
        isSprinting: this.player.isSprinting,
        isSwimming: this.player.isSwimming,
      });

      // 3. World, Weather, Traffic, Pedestrians, Police, Weapons, Explosions, Missions
      const focusX = this.player.inInterior && this.activeInterior ? this.activeInterior.exteriorPos.x : this.player.x;
      const focusZ = this.player.inInterior && this.activeInterior ? this.activeInterior.exteriorPos.z : this.player.z;

      const allowRandomWeather = !this.story.active && !this.multiplayer.isActive();
      this.weatherTime.update(dt, focusX, focusZ, this.player.inInterior, allowRandomWeather);
      this.world.updateLightsAndWater(
        this.simTime,
        this.weatherTime.isNight(),
        this.weatherTime.rainAmount > 0.25 || this.weatherTime.weather === 'rain',
        this.simTime,
        this.weatherTime.weather === 'snow',
        this.weatherTime.snowAmount,
        this.weatherTime.getSunDirection(this._sunDirTmp),
        this.weatherTime.getSunColor(this._sunColTmp)
      );
      this.world.updatePortalDoors(dt);
      this.snowFootprints.update(
        dt,
        {
          x: this.player.x,
          y: this.player.y,
          z: this.player.z,
          heading: this.player.heading,
          onGround: this.player.onGround,
          inInterior: this.player.inInterior,
          isSwimming: this.player.isSwimming,
          inVehicle: Boolean(this.activeVehicle || passengerVehicle),
        },
        this.weatherTime.snowAmount
      );
      this.streamAccum += dt;
      if (this.streamAccum >= 0.25) {
        this.streamAccum = 0;
        this.world.updateStreaming(focusX, focusZ, this.streamRadius);
      }

      const rocketDynamicTargets = this.weapons.hasActiveRockets()
        ? [
            ...this.story.getCombatTargets().map((t) => ({ x: t.x, y: t.y, z: t.z, radius: t.radius })),
            ...this.vehicleMgr.vehicles
              .filter((v) => !v.exploded && v !== this.activeVehicle)
              .map((v) => ({ x: v.x, y: v.y, z: v.z, radius: Math.max(1.8, v.rig.spec.width * 0.9) })),
            ...this.traffic.agents
              .filter((a) => !a.exploded && a.rig.root.visible)
              .map((a) => ({ x: a.x, y: a.y, z: a.z, radius: 2.0 })),
            ...this.wanted.getCombatTargets().map((t) => ({ x: t.x, y: t.y, z: t.z, radius: t.radius })),
            ...this.pedestrians.getCombatTargets().map((t) => ({ x: t.x, y: t.y, z: t.z, radius: t.radius })),
          ]
        : this.emptyRocketTargets;
      this.weapons.update(
        dt,
        this.world.colliders,
        rocketDynamicTargets,
        (x, y, z) => this.vehicleMgr.emitSmoke(x, y, z, false),
        (rx, ry, rz, fromJet, homingHit) =>
          this.handleRpgDetonation(rx, ry, rz, Boolean(fromJet), Boolean(homingHit)),
        { x: this.player.x, y: this.player.y, z: this.player.z }
      );
      this.explosions.update(dt);

      const playerSpeed = this.activeVehicle
        ? Math.abs(this.activeVehicle.forwardSpeed)
        : Math.hypot(this.player.vx, this.player.vz);

      const isZombieStory = this.story.active && this.story.storyId === 'zombie_8095';
      if (!this.player.inInterior && !isZombieStory) {
        const refEntityY = this.activeVehicle ? this.activeVehicle.y : this.player.y;
        this.traffic.update(
          dt,
          this.simTime,
          this.weatherTime.isNight(),
          this.player.x,
          refEntityY,
          this.player.z,
          Boolean(this.activeVehicle),
          this.trafficCullDist,
          (intensity) => {
            this.sound.playImpact(intensity);
            this.cameraCtrl.addShake(intensity * 0.7);
            if (!this.activeVehicle) {
              this.player.applyDamage(Math.round(intensity * 24));
            }
          }
        );

        // Solid rigid-body collision between active player car and NPC Traffic / Police Cruisers (no ghosting!)
        if (this.activeVehicle && !this.activeVehicle.exploded) {
          const pCar = this.activeVehicle;
          const pWrap: CollidableVehicle = {
            x: pCar.x,
            y: pCar.y,
            z: pCar.z,
            heading: pCar.heading,
            vx: pCar.vx,
            vz: pCar.vz,
            mass: pCar.rig.spec.mass,
            length: pCar.rig.spec.length,
            width: pCar.rig.spec.width,
            hp: pCar.hp,
            exploded: pCar.exploded,
            rig: pCar.rig,
          };

          for (const agent of this.traffic.agents) {
            if (!agent.rig.root.visible) continue;
            const aSpec = agent.rig.spec;
            const aWrap: CollidableVehicle = {
              x: agent.x,
              y: agent.y,
              z: agent.z,
              heading: agent.heading,
              vx: agent.vx,
              vz: agent.vz,
              mass: aSpec.mass,
              length: aSpec.length,
              width: aSpec.width,
              hp: agent.hp,
              exploded: agent.exploded,
              rig: agent.rig,
            };
            const res = resolveVehiclePairCollision(pWrap, aWrap);
            if (res.collided) {
              pCar.x = pWrap.x;
              pCar.z = pWrap.z;
              pCar.vx = pWrap.vx;
              pCar.vz = pWrap.vz;
              agent.x = aWrap.x;
              agent.z = aWrap.z;
              agent.vx = aWrap.vx;
              agent.vz = aWrap.vz;
              agent.knockedTimer = Math.max(agent.knockedTimer, 3.8);
              agent.spinVel = (Math.random() - 0.5) * Math.min(4.5, res.impactSpeed * 0.22);

              if (res.impactSpeed > 4.2) {
                this.sound.playImpact(Math.min(1, res.impactSpeed / 26));
                this.cameraCtrl.addShake(Math.min(0.85, res.impactSpeed / 28));
                this.pedestrians.triggerPanicNear(pCar.x, pCar.z, 22);
                this.vehicleMgr.applyDamage(pCar, res.dmgA, (v) => this.handleVehicleDestroyed(v, true));
                this.traffic.applyDamage(agent, res.dmgB, (ex, ey, ez) => {
                  if (isBicycleClass(agent.classId)) this.explosions.triggerDustBurst(ex, ey, ez);
                  else this.handleExplosionAt(ex, ey, ez, false);
                });
                if (res.impactSpeed > 11) {
                  this.wanted.addCrimeHeat(28);
                }
              }
            }
          }

          for (const cop of this.wanted.units) {
            if (!cop.active || cop.stolen) continue;
            const cSpec = cop.rig.spec;
            const cWrap: CollidableVehicle = {
              x: cop.x,
              y: cop.y,
              z: cop.z,
              heading: cop.heading,
              vx: cop.vx,
              vz: cop.vz,
              mass: cSpec.mass,
              length: cSpec.length,
              width: cSpec.width,
              hp: cop.hp,
              exploded: cop.exploded,
              rig: cop.rig,
            };
            const res = resolveVehiclePairCollision(pWrap, cWrap);
            if (res.collided) {
              pCar.x = pWrap.x;
              pCar.z = pWrap.z;
              pCar.vx = pWrap.vx;
              pCar.vz = pWrap.vz;
              cop.x = cWrap.x;
              cop.z = cWrap.z;
              cop.vx = cWrap.vx;
              cop.vz = cWrap.vz;
              if (res.impactSpeed > 4.2) {
                this.sound.playImpact(Math.min(1, res.impactSpeed / 24));
                this.cameraCtrl.addShake(Math.min(0.8, res.impactSpeed / 26));
                this.vehicleMgr.applyDamage(pCar, res.dmgA, (v) => this.handleVehicleDestroyed(v, true));
                this.wanted.applyCruiserDamage(cop, res.dmgB, (ex, ey, ez) =>
                  this.handleExplosionAt(ex, ey, ez, false)
                );
              }
            }
          }
        }

        this.pedestrians.update(
          dt,
          this.player.x,
          refEntityY,
          this.player.z,
          playerSpeed,
          Boolean(this.activeVehicle),
          this.pedCullDist,
          (killed) => {
            if (killed) {
              this.wanted.setMinimumStars(3);
            } else {
              this.wanted.setMinimumStars(2);
            }
            this.sound.playImpact(0.45);
          }
        );

        const camDirX = -Math.sin(this.cameraCtrl.yaw);
        const camDirZ = -Math.cos(this.cameraCtrl.yaw);
        this.wanted.update(
          dt,
          this.player.x,
          this.player.y,
          this.player.z,
          Boolean(this.activeVehicle),
          camDirX,
          camDirZ,
          this.world.colliders,
          this.weatherTime.isNight(),
          (dmg) => {
            this.sound.playImpact(0.75);
            this.cameraCtrl.addShake(0.65);
            if (!this.activeVehicle) {
              this.player.applyDamage(dmg);
            } else {
              this.vehicleMgr.applyDamage(this.activeVehicle, Math.round(dmg * 0.7), (v) =>
                this.handleVehicleDestroyed(v, true)
              );
            }
          },
          (ox, oy, oz, dx, dy, dz, hitPlayer) => {
            this.weapons.spawnTracer(ox, oy, oz, dx, dy, dz, true);
            this.sound.playGunshot(false);
            if (hitPlayer) {
              this.player.applyDamage(this.activeVehicle ? 3 : 8);
              if (this.activeVehicle) {
                this.vehicleMgr.applyDamage(this.activeVehicle, 2, (v) =>
                  this.handleVehicleDestroyed(v, true)
                );
              }
              this.cameraCtrl.addShake(0.18);
            }
          },
          () => {
            this.sound.playMissionCue('success');
            this.missionBanner = {
              title: this.language === 'ar' ? 'تم الإفلات من الشرطة!' : 'Escaped the Police!',
              subtitle:
                this.language === 'ar'
                  ? 'ابتعدت عن الشرطة لمدة 20 ثانية وتمت إزالة النجوم.'
                  : 'Stayed clear for 20 seconds — Wanted Level cleared.',
              kind: 'success',
            };
            this.bannerTimer = 3.8;
          },
          (ox, oy, oz, isDirectHit, tx, ty, tz) => {
            this.sound.playRpgLaunch();
            this.weapons.launchJetRocket(ox, oy, oz, isDirectHit, tx, ty, tz);
          }
        );
      }

      // Check player death BEFORE story/mission updates so dying fails active missions immediately
      if (this.player.health <= 0) {
        this.handlePlayerDeath();
      } else {
        if (this.story.active) {
          this.story.update(
            dt,
            this.player.x,
            this.player.y,
            this.player.z,
            this.player.inInterior,
            Boolean(this.activeVehicle),
            this.wanted.stars,
            this.getStoryCallbacks(),
            this.language
          );
        } else {
          this.missions.update(
            dt,
            this.simTime,
            this.player.x,
            this.player.z,
            this.wanted.stars,
            this.language,
            (stars) => this.wanted.addCrimeHeat(stars * 95),
            (evt) => {
              if (evt.reward) this.money += evt.reward;
              this.sound.playMissionCue(evt.kind);
              this.missionBanner = {
                title: evt.title,
                subtitle: evt.subtitle,
                kind: evt.kind === 'fail' ? 'fail' : evt.kind === 'success' ? 'success' : 'info',
              };
              this.bannerTimer = 5.0;
              if (evt.kind === 'success') {
                this.saveSinglePlayerProgress(false);
              }
            }
          );
        }

        // Clear custom waypoint when reached (including arriving at target city/country!)
        if (this.customWaypoint) {
          const dx = this.customWaypoint.x - this.player.x;
          const dz = this.customWaypoint.z - this.player.z;
          const distSq = dx * dx + dz * dz;
          const reachedAuroriaCity =
            this.isAutoFlightWaypoint &&
            this.autoFlightTargetKind === 'auroria' &&
            this.player.x >= 795 &&
            this.player.z >= -340 &&
            this.player.z <= 100;
          const reachedMainlandCity =
            this.isAutoFlightWaypoint &&
            this.autoFlightTargetKind === 'mainland' &&
            this.player.x <= 365 &&
            this.player.x >= -440 &&
            this.player.z >= -440 &&
            this.player.z <= 400;

          if (distSq < (this.isAutoFlightWaypoint ? 36 * 36 : 81) || reachedAuroriaCity || reachedMainlandCity) {
            const targetKind = this.autoFlightTargetKind;
            this.customWaypoint = null;
            this.isAutoFlightWaypoint = false;
            this.autoFlightTargetKind = null;
            this.missionBanner = {
              title:
                targetKind === 'auroria'
                  ? this.language === 'ar'
                    ? 'وصلت إلى بلد الأثرياء (أوروريا)!'
                    : 'Arrived in Auroria Rich Country!'
                  : targetKind === 'mainland'
                    ? this.language === 'ar'
                      ? 'وصلت إلى المدينة الرئيسية!'
                      : 'Arrived in CityWorld!'
                    : this.language === 'ar'
                      ? 'تم الوصول للوجهة'
                      : 'Destination Reached',
              subtitle:
                this.language === 'ar' ? 'تمت إزالة التحديد من الخريطة تلقائياً.' : 'Map destination marker cleared.',
              kind: targetKind ? 'success' : 'info',
            };
            this.bannerTimer = 3.2;
          }
          }
          this.refreshGpsRoute(false);
        }

        // Continuous Audio update
        this.sound.updateContinuous({
          dt,
          inVehicle: Boolean(this.activeVehicle),
          vehicleClass: this.activeVehicle?.classId ?? 'sedan',
          speedRatio,
          drifting: Boolean(this.activeVehicle?.drifting),
          weather: this.weatherTime.weather,
          policeActive: this.wanted.stars > 0,
          nearestPoliceDist: this.wanted.nearestPoliceDist,
          paused: false,
        });
      }
    } else {
      if (this.phase === 'paused') {
        this.weatherTime.updateVisualTransitions(dt);
        this.world.updateLightsAndWater(
          this.simTime,
          this.weatherTime.isNight(),
          this.weatherTime.rainAmount > 0.25 || this.weatherTime.weather === 'rain',
          this.simTime,
          this.weatherTime.weather === 'snow',
          this.weatherTime.snowAmount,
          this.weatherTime.getSunDirection(this._sunDirTmp),
          this.weatherTime.getSunColor(this._sunColTmp)
        );
      }
      this.sound.updateContinuous({
        dt,
        inVehicle: false,
        vehicleClass: 'sedan',
        speedRatio: 0,
        drifting: false,
        weather: this.weatherTime.weather,
        policeActive: false,
        nearestPoliceDist: 9999,
        paused: true,
      });
    }

    // On mobile, update shadow map every 2nd frame for higher GPU throughput
    if (this.renderer.shadowMap.enabled && !this.renderer.shadowMap.autoUpdate) {
      this.shadowFrameCounter = (this.shadowFrameCounter + 1) % 2;
      if (this.shadowFrameCounter === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    if (this.localSplit.active && this.phase !== 'title') {
      this.renderSplitScreenViewports();
    } else if (
      this.qualityMode === 'hyper' &&
      this.hyperSettings.reflectionsEnabled &&
      !this.isSoftwareGl &&
      this.composer
    ) {
      this.ensureHyperEnv(false);
      if (this.bloomPass) {
        const resFactor = 0.7 + 0.3 * THREE.MathUtils.clamp((this.hyperSettings.resolutionScale - 0.35) / 0.65, 0, 1);
        this.bloomPass.strength = (this.weatherTime.isNight() ? 0.38 : 0.22) * resFactor;
      }
      this.renderer.setScissorTest(false);
      this.composer.render();
    } else {
      this.renderer.setScissorTest(false);
      this.renderer.render(this.scene, this.camera);
    }

    // Push HUD snapshot at ~10.5Hz to minimize React re-render overhead
    this.hudAccum += rawDt;
    if (this.hudAccum >= 0.095) {
      this.hudAccum = 0;
      this.pushHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as Partial<WebGL2RenderingContext> | null;
    if (!gl || typeof gl.fenceSync !== 'function' || typeof gl.getSyncParameter !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE!, 0);
    gl.flush?.();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter!(sync, gl.SYNC_STATUS!);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync && typeof gl.deleteSync === 'function') gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private refreshGpsRoute(force: boolean): void {
    const splitSlot = this.localSplit.active
      ? (this.localSplit.slots[this.activeSplitSlotForModal] ?? this.localSplit.slots[0] ?? null)
      : null;
    const curInterior = splitSlot ? splitSlot.activeInterior : this.activeInterior;
    const curPlayer = splitSlot ? splitSlot.player : this.player;
    const curVeh = splitSlot ? splitSlot.activeVehicle : this.activeVehicle;
    const curWaypoint = splitSlot ? splitSlot.customWaypoint : this.customWaypoint;

    const refX = curInterior ? curInterior.exteriorPos.x : curPlayer.x;
    const refZ = curInterior ? curInterior.exteriorPos.z : curPlayer.z;
    const missionTarget =
      !this.localSplit.active && this.story.active
        ? this.story.getGpsTarget()
        : !this.localSplit.active
          ? this.missions.getCurrentTargetPos()
          : null;
    const target = missionTarget ?? curWaypoint;

    this.gpsTargetPos = target;
    if (!target || (curPlayer.inInterior && !this.localSplit.active)) {
      this.gpsPath = [];
      this.gpsLastTargetKey = '';
      this.gpsRenderer.update([], null, this.simTime);
      return;
    }

    const targetKey = `${splitSlot ? splitSlot.index : 'sp'}_${target.x.toFixed(1)},${target.z.toFixed(1)}`;
    const movedSq = (refX - this.gpsLastCalcX) ** 2 + (refZ - this.gpsLastCalcZ) ** 2;
    const isCrossingOcean =
      (refX < 620 && (target.x >= 680 || target.z >= 580)) ||
      (refX >= 680 && target.x < 620) ||
      (refZ >= 580 && target.z < 550);
    const isAirRoute =
      isCrossingOcean ||
      Boolean(
        curVeh &&
          (isAirplaneClass(curVeh.classId) ||
            (isFlyingCarClass(curVeh.classId) && curVeh.wingsDeployed))
      );

    if (force || targetKey !== this.gpsLastTargetKey || movedSq > 12.25) {
      this.gpsLastCalcX = refX;
      this.gpsLastCalcZ = refZ;
      this.gpsLastTargetKey = targetKey;
      this.gpsPath = isAirRoute
        ? [
            { x: refX, z: refZ },
            { x: target.x, z: target.z },
          ]
        : computeRoadGpsPath(refX, refZ, target.x, target.z, this.world.colliders);
    }

    const showCustomBeacon = !missionTarget && curWaypoint && !curPlayer.inInterior ? curWaypoint : null;
    this.gpsRenderer.update(this.gpsPath, showCustomBeacon, this.simTime);
  }

  private pushHud(): void {
    const splitSlot = this.localSplit.active
      ? (this.localSplit.slots[this.activeSplitSlotForModal] ?? this.localSplit.slots[0] ?? null)
      : null;
    const modalInterior = splitSlot ? splitSlot.activeInterior : this.activeInterior;
    const modalPlayer = splitSlot ? splitSlot.player : this.player;
    const modalVeh = splitSlot ? splitSlot.activeVehicle : this.activeVehicle;
    const modalWaypoint = splitSlot ? splitSlot.customWaypoint : this.customWaypoint;

    const ctx = this.getInteractionContext();
    const refX = modalInterior ? modalInterior.exteriorPos.x : modalPlayer.x;
    const refZ = modalInterior ? modalInterior.exteriorPos.z : modalPlayer.z;

    const markers: MapMarker[] = this.localSplit.active
      ? []
      : [
          {
            id: 'player',
            type: 'player',
            x: refX,
            z: refZ,
            heading: modalPlayer.heading,
          },
        ];

    this.vehicleMgr.vehicles.forEach((v) => {
      if (v === this.activeVehicle) return;
      const topKmh = Math.round(v.rig.spec.maxSpeed * 3.6);
      const name = this.language === 'ar' ? v.rig.spec.nameAr : v.rig.spec.name;
      markers.push({ id: v.id, type: 'vehicle', x: v.x, z: v.z, label: `${name} (${topKmh} km/h)` });
    });

    this.wanted.units.forEach((u, idx) => {
      if (u.active) markers.push({ id: `cop_${idx}`, type: 'police', x: u.x, z: u.z });
    });
    this.wanted.jets.forEach((j, idx) => {
      if (j.active) markers.push({ id: `jet_${idx}`, type: 'police', x: j.x, z: j.z });
    });

    if (this.story.active) {
      for (const sm of this.story.getMapMarkers(this.language)) {
        markers.push(sm);
      }
    } else {
      INTERIOR_PORTALS.forEach((p) => {
        markers.push({
          id: p.id,
          type: 'interior',
          interiorKind: p.kind,
          x: p.exteriorPos.x,
          z: p.exteriorPos.z,
          label: this.language === 'ar' ? p.nameAr : p.name,
        });
      });

      if (!this.missions.activeMission) {
        MISSION_REGISTRY.forEach((m) => {
          markers.push({
            id: m.id,
            type: 'mission',
            x: m.startPos.x,
            z: m.startPos.z,
            label: this.language === 'ar' ? m.titleAr : m.title,
          });
        });
      } else {
        const target = this.missions.getCurrentTargetPos();
        if (target) {
          markers.push({
            id: 'obj',
            type: 'objective',
            x: target.x,
            z: target.z,
            label: this.language === 'ar' ? 'الهدف' : 'Objective',
          });
        }
      }
    }

    if (modalWaypoint) {
      markers.push({
        id: 'wp',
        type: 'waypoint',
        x: modalWaypoint.x,
        z: modalWaypoint.z,
        label: this.language === 'ar' ? 'علامتك' : 'Waypoint',
      });
    }

    const remoteMarkers = this.multiplayer.getMapMarkers();
    for (const rm of remoteMarkers) markers.push(rm);

    const passengerRemoteVeh =
      this.multiplayer.passenger.role === 'passenger' && this.multiplayer.passenger.vehicleId
        ? this.multiplayer.getRemoteVehicle(this.multiplayer.passenger.vehicleId)
        : undefined;
    const isPassengerRiding = Boolean(passengerRemoteVeh);
    const speedKmh = modalVeh
      ? Math.round(Math.abs(modalVeh.forwardSpeed) * 3.6)
      : passengerRemoteVeh
        ? Math.round(Math.abs(passengerRemoteVeh.state.forwardSpeed) * 3.6)
        : 0;
    const gear = !modalVeh
      ? isPassengerRiding
        ? 'D'
        : 'N'
      : modalVeh.forwardSpeed < -0.5
        ? 'R'
        : speedKmh < 2
          ? 'P'
          : String(Math.min(6, Math.max(1, Math.ceil(speedKmh / 28))));

    const activeMissionObj =
      !this.story.active && !this.localSplit.active && this.missions.activeMission
        ? {
            id: this.missions.activeMission.id,
            title:
              this.language === 'ar'
                ? this.missions.activeMission.titleAr
                : this.missions.activeMission.title,
            stepDescription:
              this.language === 'ar'
                ? this.missions.activeMission.steps[this.missions.currentStepIndex].descriptionAr
                : this.missions.activeMission.steps[this.missions.currentStepIndex].description,
            timeRemaining: this.missions.timeRemaining,
            progressText: this.missions.getProgressText(this.language),
            targetPos: this.missions.getCurrentTargetPos(),
          }
        : null;

    const nearPed =
      !modalVeh && !isPassengerRiding && !modalPlayer.inInterior && !modalPlayer.isSwimming
        ? Boolean(this.pedestrians.findNearestPedestrian(modalPlayer.x, modalPlayer.z, 2.8))
        : false;

    const wantedRemainingSec =
      this.wanted.stars > 0 && this.wanted.isSearching
        ? Math.max(0, Math.ceil(this.wanted.evadeDuration - this.wanted.evadeTimer))
        : this.wanted.stars > 0
          ? this.wanted.evadeDuration
          : 0;

    const modalWeaponId = splitSlot ? splitSlot.weaponId : this.weapons.currentWeapon;

    this.onHudUpdate({
      phase: this.phase,
      language: this.language,
      health: Math.round(modalPlayer.health),
      maxHealth: modalPlayer.maxHealth,
      armor: Math.round(modalPlayer.armor),
      maxArmor: modalPlayer.maxArmor,
      stamina: Math.round(modalPlayer.stamina),
      maxStamina: modalPlayer.maxStamina,
      money: splitSlot ? Math.round(splitSlot.money) : this.money,
      wantedStars: this.wanted.stars,
      wantedCooldownProgress: this.wanted.isSearching
        ? Math.min(1, this.wanted.evadeTimer / this.wanted.evadeDuration)
        : 0,
      wantedRemainingSec,
      isPoliceSearching: this.wanted.isSearching,
      district: getDistrictAt(refX, refZ),
      timeHours: this.weatherTime.timeHours,
      timeLabel: this.weatherTime.formatClock(),
      timePhase: this.weatherTime.getTimePhase(),
      weather: this.weatherTime.weather,
      inVehicle: Boolean(modalVeh) || isPassengerRiding,
      isAirplane: Boolean(
        modalVeh &&
          (isAirplaneClass(modalVeh.classId) ||
            (isFlyingCarClass(modalVeh.classId) &&
              (modalVeh.wingsDeployed ||
                modalVeh.y > groundHeightAt(modalVeh.x, modalVeh.z) + 0.6)))
      ),
      canDeployWings: Boolean(modalVeh && isFlyingCarClass(modalVeh.classId)),
      wingsDeployed: Boolean(modalVeh?.wingsDeployed),
      canTransformRobot: Boolean(modalVeh && isRobotCarClass(modalVeh.classId)),
      isRobotTransformed: Boolean(
        modalVeh && isRobotCarClass(modalVeh.classId) && modalVeh.robotTransformed
      ),
      altitude:
        modalVeh && canFlyVehicle(modalVeh.classId)
          ? Math.max(0, Math.round(modalVeh.y - Math.max(groundHeightAt(modalVeh.x, modalVeh.z), -0.35)))
          : 0,
      firstPerson: splitSlot ? splitSlot.cameraCtrl.firstPerson : this.cameraCtrl.firstPerson,
      vehicleName: modalVeh
        ? this.language === 'ar'
          ? modalVeh.rig.spec.nameAr
          : modalVeh.rig.spec.name
        : passengerRemoteVeh
          ? this.language === 'ar'
            ? passengerRemoteVeh.rig.spec.nameAr
            : passengerRemoteVeh.rig.spec.name
          : '',
      vehicleMaxKmh: modalVeh
        ? Math.round(modalVeh.rig.spec.maxSpeed * 3.6)
        : passengerRemoteVeh
          ? Math.round(passengerRemoteVeh.rig.spec.maxSpeed * 3.6)
          : 0,
      vehicleHealth: modalVeh
        ? Math.round(modalVeh.hp)
        : passengerRemoteVeh
          ? Math.round(passengerRemoteVeh.state.hp)
          : 100,
      speedKmh,
      gear,
      headlightsOn: Boolean(modalVeh?.headlightsOn),
      turnSignal: modalVeh?.turnSignal ?? 0,
      isSwimming: modalPlayer.isSwimming,
      isSprinting: modalPlayer.isSprinting,
      nearPedestrian: nearPed,
      weaponId: modalWeaponId,
      weaponName: WEAPON_CATALOG[modalWeaponId].name,
      ammo: splitSlot ? splitSlot.ammoByWeapon[modalWeaponId] : this.weapons.ammoByWeapon[modalWeaponId],
      ownedWeapons: Array.from(splitSlot ? splitSlot.ownedWeapons : this.weapons.ownedWeapons) as WeaponId[],
      ownedVehicles: Array.from(splitSlot ? splitSlot.ownedVehicles : this.ownedVehicles),
      ownedSkins: Array.from(splitSlot ? splitSlot.ownedSkins : this.ownedSkins),
      ownedHouses: Array.from(splitSlot ? splitSlot.ownedHouses : this.ownedHouses),
      activeSkin: modalPlayer.activeSkin,
      qualityMode: this.qualityMode,
      hyperSettings: { ...this.hyperSettings },
      interactionPrompt: splitSlot ? splitSlot.interactionPrompt : ctx.prompt,
      activeMission: activeMissionObj,
      missionBanner: this.missionBanner,
      activeInterior: modalInterior,
      playerPos: { x: refX, y: modalPlayer.y, z: refZ, heading: modalPlayer.heading },
      markers,
      customWaypoint: modalWaypoint,
      gpsPath: this.gpsPath,
      gpsTargetPos: this.gpsTargetPos,
      muted: this.sound.muted,
      fps: this.currentFps,
      devUnlocked: this.devCodeActivated,
      completedMissionIds: Array.from(this.missions.completedIds),
      hasSavedGame: this.hasSavedGame,
      lastSavedAt: this.lastSavedAt,
      multiplayer: this.multiplayer.getHudState(),
      localSplit: this.localSplit.getHudState(this.language, this.wanted.stars, this.activeSplitSlotForModal),
      story: this.story.getHudState(this.language),
      dodge: this.dodge.getHudState(),
      shooter: this.shooter.getHudState(
        this.language,
        this.localSplit.slots.map((s) => ({
          index: s.index,
          tag: s.tag,
          name: this.localSplit.playerNames[s.index] || s.tag,
          accentColor: s.accentColor,
          dead: s.dead,
          respawnInSec: Math.ceil(Math.max(0, s.respawnTimer)),
        }))
      ),
      wastedFailedMission: this.wastedFailedMissionName,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();
    this.shooter.dispose();
    this.localSplit.stopSession();
    this.dodge.stop();
    this.multiplayer.dispose();
    this.sound.dispose();
    this.player.dispose();
    this.fpRig.dispose();
    this.vehicleMgr.dispose();
    this.explosions.dispose();
    this.traffic.dispose();
    this.pedestrians.dispose();
    this.wanted.dispose();
    this.weapons.dispose();
    this.missions.dispose();
    this.story.dispose();
    this.gpsRenderer.dispose();
    this.snowFootprints.dispose();
    this.weatherTime.dispose();
    this.world.dispose();
    this.interiors.dispose();
    this.textures.dispose();
    this.envTexture?.dispose();
    this.hyperEnvTexture?.dispose();
    this.hyperSkyMat?.dispose();
    this.hyperGroundMat?.dispose();
    this.hyperSunMat?.dispose();
    if (this.hyperEnvScene) {
      this.hyperEnvScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    }
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
