import * as THREE from 'three';
import { DodgeHudState, VehicleClassId } from '../types';
import { buildVehicleMesh, VehicleRig } from '../vehicles/vehicleMesh';
import { loadDodgeBestTime, saveDodgeBestTime } from '../save/singlePlayerSave';

export const DODGE_ORIGIN_X = -2600;
export const DODGE_ORIGIN_Y = 120;
export const DODGE_BASE_SPEED_KMH = 60;
export const DODGE_SPEED_STEP_KMH = 20;
export const DODGE_REWARD_INTERVAL_SEC = 20;
export const DODGE_SPEED_INTERVAL_SEC = 30;
export const DODGE_REWARD_AMOUNT = 90;

const LANES = [-5.1, -1.7, 1.7, 5.1] as const;
const MAX_STEER_X = 5.55;
const CHUNK_LEN = 50;
const CHUNK_COUNT = 9;
const TOTAL_LOOP_LEN = CHUNK_LEN * CHUNK_COUNT;

const TRAFFIC_POOL_SPECS: Array<{ classId: VehicleClassId; color: number; speedBias: number }> = [
  { classId: 'sedan', color: 0x3b82f6, speedBias: 1.0 },
  { classId: 'compact', color: 0xef4444, speedBias: 1.04 },
  { classId: 'taxi', color: 0xfacc15, speedBias: 0.96 },
  { classId: 'pickup', color: 0x10b981, speedBias: 0.92 },
  { classId: 'suv', color: 0x64748b, speedBias: 0.95 },
  { classId: 'van', color: 0xf8fafc, speedBias: 0.88 },
  { classId: 'truck', color: 0xea580c, speedBias: 0.78 },
  { classId: 'bus', color: 0x0284c7, speedBias: 0.74 },
  { classId: 'sports', color: 0xec4899, speedBias: 1.15 },
  { classId: 'muscle', color: 0xa855f7, speedBias: 1.1 },
  { classId: 'hatchback', color: 0x22c55e, speedBias: 1.02 },
  { classId: 'police', color: 0x1e293b, speedBias: 1.12 },
  { classId: 'sedan', color: 0x06b6d4, speedBias: 0.98 },
  { classId: 'suv', color: 0x8b5cf6, speedBias: 0.94 },
  { classId: 'truck', color: 0x14b8a6, speedBias: 0.8 },
  { classId: 'compact', color: 0xf97316, speedBias: 1.03 },
  { classId: 'van', color: 0xe2e8f0, speedBias: 0.86 },
  { classId: 'sports', color: 0xef4444, speedBias: 1.16 },
];

interface TrafficSlot {
  rig: VehicleRig;
  active: boolean;
  lane: number;
  x: number;
  z: number; // local Z relative to DODGE_ORIGIN (moves negative)
  speedMps: number;
  speedBias: number;
  halfW: number;
  halfL: number;
  wheelPhase: number;
}

export interface DodgeCallbacks {
  onAwardRewardCash: (amount: number) => void;
  onPlayRewardChime: () => void;
  onPlaySpeedUpCue: () => void;
  onPlayCrash: (wx: number, wy: number, wz: number) => void;
  onBestTimeUpdated: (bestSec: number) => void;
}

export class HighwayDodgeSystem {
  public active = false;
  public crashed = false;
  public elapsedSec = 0;
  public currentSpeedKmh = DODGE_BASE_SPEED_KMH;
  public topSpeedKmh = DODGE_BASE_SPEED_KMH;
  public speedTier = 0;
  public speedAlertTimer = 0;
  public rewardAlertTimer = 0;
  public earnedMoney = 0;
  public bestTimeSec = 0;
  public prevBestTimeSec = 0;
  public isNewRecord = false;

  public focusX = DODGE_ORIGIN_X;
  public focusZ = 0;

  private scene: THREE.Scene;
  private rootGroup: THREE.Group | null = null;
  private roadChunks: THREE.Group[] = [];
  private disposables: Array<{ dispose: () => void }> = [];

  private playerRig: VehicleRig | null = null;
  private playerX = -1.7;
  private playerZ = 0; // local Z, starts at 0 and moves negatively forward
  private lateralVel = 0;
  private playerWheelPhase = 0;
  private crashShakeTimer = 0;

  private trafficPool: TrafficSlot[] = [];
  private spawnCursorZ = -85;
  private creditedMilestones = 0;
  private lastSpeedTier = 0;
  private hyperMode = false;

  constructor(scene: THREE.Scene, initialBestTime = 0) {
    this.scene = scene;
    this.bestTimeSec = Math.max(initialBestTime, loadDodgeBestTime());
  }

  public syncBestTimeFromSave(savedBest: number): void {
    this.bestTimeSec = Math.max(this.bestTimeSec, savedBest, loadDodgeBestTime());
  }

  public setHyperMode(enabled: boolean): void {
    this.hyperMode = enabled;
    if (this.playerRig?.setHyperVisuals) {
      this.playerRig.setHyperVisuals(enabled);
    }
    for (const slot of this.trafficPool) {
      slot.rig.setHyperVisuals?.(enabled);
    }
  }

  public start(camera: THREE.PerspectiveCamera): void {
    this.stop();
    this.active = true;
    this.buildArena();
    this.resetRunState(camera);
  }

  public retry(camera: THREE.PerspectiveCamera): void {
    if (!this.active) {
      this.start(camera);
      return;
    }
    this.resetRunState(camera);
  }

  public stop(): void {
    this.active = false;
    this.crashed = false;
    if (this.playerRig) {
      this.playerRig.dispose();
      this.playerRig = null;
    }
    for (const slot of this.trafficPool) {
      slot.rig.dispose();
    }
    this.trafficPool = [];
    if (this.rootGroup) {
      this.scene.remove(this.rootGroup);
      this.rootGroup = null;
    }
    this.roadChunks = [];
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables = [];
  }

  private resetRunState(camera: THREE.PerspectiveCamera): void {
    this.crashed = false;
    this.elapsedSec = 0;
    this.currentSpeedKmh = DODGE_BASE_SPEED_KMH;
    this.topSpeedKmh = DODGE_BASE_SPEED_KMH;
    this.speedTier = 0;
    this.lastSpeedTier = 0;
    this.creditedMilestones = 0;
    this.earnedMoney = 0;
    this.speedAlertTimer = 0;
    this.rewardAlertTimer = 0;
    this.crashShakeTimer = 0;
    this.isNewRecord = false;
    this.prevBestTimeSec = this.bestTimeSec;

    this.playerX = LANES[1];
    this.playerZ = 0;
    this.lateralVel = 0;
    this.playerWheelPhase = 0;
    this.focusX = DODGE_ORIGIN_X;
    this.focusZ = 0;

    if (this.playerRig) {
      this.playerRig.resetDamage();
      this.playerRig.root.position.set(this.playerX, 0.08, this.playerZ);
      this.playerRig.root.rotation.set(0, Math.PI, 0);
      this.playerRig.setHyperVisuals?.(this.hyperMode);
      for (const wp of this.playerRig.wheelPivots) {
        wp.rotation.y = 0;
      }
    }

    // Re-position endless chunks around playerZ = 0
    for (let i = 0; i < this.roadChunks.length; i++) {
      this.roadChunks[i].position.z = -(i - 1) * CHUNK_LEN;
    }

    // Clear and seed fresh fair opening traffic ahead
    for (const slot of this.trafficPool) {
      slot.active = false;
      slot.rig.root.visible = false;
    }
    this.spawnCursorZ = -70;
    for (let w = 0; w < 6; w++) {
      this.spawnNextTrafficWave();
    }

    camera.fov = 60;
    camera.updateProjectionMatrix();
    this.updateCamera(camera, 0.016);
  }

  private buildArena(): void {
    const group = new THREE.Group();
    group.position.set(DODGE_ORIGIN_X, DODGE_ORIGIN_Y, 0);
    this.scene.add(group);
    this.rootGroup = group;

    // Shared materials & geometries for ultra-high FPS endless highway
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.92 });
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 });
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.68, metalness: 0.12 });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const whiteDashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.35 });
    const orangePostMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.7 });
    const lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: 1.6,
    });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const leavesMats = [
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.82 }),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.82 }),
    ];
    const buildingMats = [
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65 }),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65 }),
      new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.55 }),
      new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.7 }),
    ];
    const windowGlowMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0x60a5fa,
      emissiveIntensity: 0.45,
      roughness: 0.15,
      metalness: 0.7,
    });

    const groundGeo = new THREE.PlaneGeometry(240, CHUNK_LEN + 0.4);
    groundGeo.rotateX(-Math.PI / 2);
    const roadGeo = new THREE.BoxGeometry(15.6, 0.16, CHUNK_LEN + 0.25);
    const shoulderGeo = new THREE.BoxGeometry(18.0, 0.12, CHUNK_LEN + 0.25);
    const edgeLineGeo = new THREE.BoxGeometry(0.24, 0.03, CHUNK_LEN + 0.25);
    const dashGeo = new THREE.BoxGeometry(0.18, 0.03, 3.8);
    const railGeo = new THREE.BoxGeometry(0.45, 0.82, CHUNK_LEN + 0.25);
    const postGeo = new THREE.BoxGeometry(0.22, 0.95, 0.22);
    const poleGeo = new THREE.BoxGeometry(0.24, 6.2, 0.24);
    const armGeo = new THREE.BoxGeometry(1.7, 0.18, 0.22);
    const bulbGeo = new THREE.BoxGeometry(0.7, 0.16, 0.36);
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.4, 7);
    const crownGeo = new THREE.ConeGeometry(2.1, 4.6, 7);
    const bldgGeo = new THREE.BoxGeometry(12, 18, 14);
    const bldgWinGeo = new THREE.BoxGeometry(12.25, 11, 10.5);

    this.disposables.push(
      groundMat,
      shoulderMat,
      asphaltMat,
      yellowLineMat,
      whiteDashMat,
      railMat,
      orangePostMat,
      poleMat,
      lampBulbMat,
      trunkMat,
      ...leavesMats,
      ...buildingMats,
      windowGlowMat,
      groundGeo,
      roadGeo,
      shoulderGeo,
      edgeLineGeo,
      dashGeo,
      railGeo,
      postGeo,
      poleGeo,
      armGeo,
      bulbGeo,
      trunkGeo,
      crownGeo,
      bldgGeo,
      bldgWinGeo
    );

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const chunk = new THREE.Group();
      chunk.position.set(0, 0, -(i - 1) * CHUNK_LEN);

      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.position.y = -0.04;
      ground.receiveShadow = true;

      const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
      shoulder.position.y = 0.02;
      shoulder.receiveShadow = true;

      const road = new THREE.Mesh(roadGeo, asphaltMat);
      road.position.y = 0.04;
      road.receiveShadow = true;

      const leftLine = new THREE.Mesh(edgeLineGeo, yellowLineMat);
      leftLine.position.set(-6.9, 0.125, 0);
      const rightLine = new THREE.Mesh(edgeLineGeo, yellowLineMat);
      rightLine.position.set(6.9, 0.125, 0);

      chunk.add(ground, shoulder, road, leftLine, rightLine);

      // Dashed white dividers separating the 4 lanes (-3.4, 0, +3.4)
      for (const divX of [-3.4, 0, 3.4]) {
        for (let d = 0; d < 5; d++) {
          const dash = new THREE.Mesh(dashGeo, whiteDashMat);
          dash.position.set(divX, 0.125, -CHUNK_LEN * 0.5 + 5 + d * 10);
          chunk.add(dash);
        }
      }

      // Guardrails + reflector posts
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(side * 8.15, 0.42, 0);
        rail.castShadow = true;
        chunk.add(rail);

        for (let p = 0; p < 4; p++) {
          const post = new THREE.Mesh(postGeo, orangePostMat);
          post.position.set(side * 8.15, 0.48, -CHUNK_LEN * 0.5 + 6 + p * 12.5);
          chunk.add(post);
        }
      }

      // Alternating highway street lamps
      const lampSide = i % 2 === 0 ? -1 : 1;
      for (const lz of [-12.5, 12.5]) {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(lampSide * 9.3, 3.1, lz);
        const arm = new THREE.Mesh(armGeo, poleMat);
        arm.position.set(lampSide * 8.45, 6.1, lz);
        const bulb = new THREE.Mesh(bulbGeo, lampBulbMat);
        bulb.position.set(lampSide * 7.8, 5.95, lz);
        chunk.add(pole, arm, bulb);
      }

      // Blocky trees & roadside CityWorld skyline decor flanking the highway
      for (const side of [-1, 1]) {
        for (let t = 0; t < 3; t++) {
          const tx = side * (12.5 + ((i * 7 + t * 3) % 5) * 1.4);
          const tz = -16 + t * 16;
          const trunk = new THREE.Mesh(trunkGeo, trunkMat);
          trunk.position.set(tx, 1.7, tz);
          const crown = new THREE.Mesh(crownGeo, leavesMats[(i + t) % leavesMats.length]);
          crown.position.set(tx, 5.2, tz);
          crown.castShadow = true;
          chunk.add(trunk, crown);
        }

        if ((i + (side > 0 ? 1 : 0)) % 2 === 0) {
          const bHScale = 0.7 + ((i * 3 + (side > 0 ? 2 : 0)) % 4) * 0.42;
          const bldg = new THREE.Mesh(bldgGeo, buildingMats[(i + (side > 0 ? 1 : 0)) % buildingMats.length]);
          bldg.scale.y = bHScale;
          bldg.position.set(side * 25.5, 9 * bHScale, (side > 0 ? -6 : 6));
          bldg.castShadow = true;
          bldg.receiveShadow = true;

          const bWin = new THREE.Mesh(bldgWinGeo, windowGlowMat);
          bWin.scale.y = bHScale;
          bWin.position.set(side * 25.5, 9 * bHScale + 0.8 * bHScale, side > 0 ? -6 : 6);
          chunk.add(bldg, bWin);
        }
      }

      group.add(chunk);
      this.roadChunks.push(chunk);
    }

    // Player sports car
    this.playerRig = buildVehicleMesh('sports', 0xf59e0b, false);
    this.playerRig.root.position.set(this.playerX, 0.08, 0);
    this.playerRig.root.rotation.set(0, Math.PI, 0);
    this.playerRig.setHyperVisuals?.(this.hyperMode);
    for (const hl of this.playerRig.headlightMeshes) {
      (hl.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6;
    }
    group.add(this.playerRig.root);

    // Pooled traffic vehicles
    for (let i = 0; i < TRAFFIC_POOL_SPECS.length; i++) {
      const def = TRAFFIC_POOL_SPECS[i];
      const rig = buildVehicleMesh(def.classId, def.color, false);
      rig.root.visible = false;
      rig.root.rotation.set(0, Math.PI, 0);
      rig.setHyperVisuals?.(this.hyperMode);
      group.add(rig.root);
      this.trafficPool.push({
        rig,
        active: false,
        lane: 0,
        x: 0,
        z: 0,
        speedMps: 10,
        speedBias: def.speedBias,
        halfW: rig.spec.width * 0.42,
        halfL: rig.spec.length * 0.44,
        wheelPhase: Math.random() * 6,
      });
    }
  }

  private spawnNextTrafficWave(): void {
    // Difficulty scales gently over time, NEVER blocking all 4 lanes
    const difficulty = THREE.MathUtils.clamp(this.elapsedSec / 110, 0, 1);
    const speedMps = this.currentSpeedKmh / 3.6;

    // Gap between waves keeps reaction time comfortable even at high speeds
    const baseGap = THREE.MathUtils.lerp(34, 23, difficulty) + Math.max(0, speedMps - 16.6) * 0.48;
    const waveZ = Math.min(this.spawnCursorZ, this.playerZ - 110);
    this.spawnCursorZ = waveZ - baseGap - Math.random() * 10;

    // Choose 1..3 lanes (mostly 1-2 early, 2-3 later, NEVER 4!)
    const maxOccupied = this.elapsedSec > 28 ? 3 : 2;
    const desiredCount =
      Math.random() < 0.25 + difficulty * 0.45 ? maxOccupied : Math.random() < 0.6 ? 2 : 1;

    const laneOrder = [0, 1, 2, 3];
    for (let i = laneOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = laneOrder[i];
      laneOrder[i] = laneOrder[j];
      laneOrder[j] = tmp;
    }

    const baseTrafficKmh = 26 + this.speedTier * 11;
    let spawned = 0;

    for (let k = 0; k < laneOrder.length && spawned < desiredCount; k++) {
      const laneIdx = laneOrder[k];
      const laneX = LANES[laneIdx];
      const zJitter = (Math.random() - 0.5) * 6;
      const candZ = waveZ + zJitter;

      // Guarantee zero overlap and healthy longitudinal spacing in same lane
      let blocked = false;
      for (const s of this.trafficPool) {
        if (!s.active) continue;
        if (s.lane === laneIdx && Math.abs(s.z - candZ) < 16) {
          blocked = true;
          break;
        }
        if (Math.abs(s.z - candZ) < 4.5 && Math.abs(s.x - laneX) < 3.6) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Pick an inactive pooled vehicle starting from a random offset for maximum visual variety
      const startIdx = Math.floor(Math.random() * this.trafficPool.length);
      let chosen: TrafficSlot | null = null;
      for (let off = 0; off < this.trafficPool.length; off++) {
        const cand = this.trafficPool[(startIdx + off) % this.trafficPool.length];
        if (!cand.active) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) break;

      chosen.active = true;
      chosen.lane = laneIdx;
      chosen.x = laneX;
      chosen.z = candZ;
      const laneSpeedFactor = laneIdx === 0 || laneIdx === 3 ? 1.04 : 0.96;
      chosen.speedMps = ((baseTrafficKmh * chosen.speedBias * laneSpeedFactor) / 3.6);
      chosen.rig.root.visible = true;
      chosen.rig.root.position.set(chosen.x, 0.08, chosen.z);
      chosen.rig.root.rotation.set(0, Math.PI, 0);
      spawned++;
    }
  }

  private updateCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    const camX = this.playerX * 0.52;
    const speedRatio = THREE.MathUtils.clamp((this.currentSpeedKmh - 60) / 100, 0, 1);
    const camY = 5.4 + speedRatio * 0.55;
    const camZ = this.playerZ + 11.4 + speedRatio * 1.4;

    let shakeX = 0;
    let shakeY = 0;
    if (this.crashShakeTimer > 0) {
      this.crashShakeTimer = Math.max(0, this.crashShakeTimer - dt);
      const amp = this.crashShakeTimer * 1.25;
      shakeX = (Math.random() - 0.5) * amp;
      shakeY = (Math.random() - 0.5) * amp;
    }

    camera.position.set(
      DODGE_ORIGIN_X + camX + shakeX,
      DODGE_ORIGIN_Y + camY + shakeY,
      camZ
    );
    camera.lookAt(
      DODGE_ORIGIN_X + this.playerX * 0.42,
      DODGE_ORIGIN_Y + 1.35,
      this.playerZ - 19
    );

    const targetFov = this.crashed ? 58 : 60 + speedRatio * 11;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 5, dt);
      camera.updateProjectionMatrix();
    }
  }

  public update(
    dt: number,
    steerInput: number, // -1 (left) .. 0 .. +1 (right)
    camera: THREE.PerspectiveCamera,
    cb: DodgeCallbacks
  ): void {
    if (!this.active || !this.playerRig) return;

    if (this.speedAlertTimer > 0) this.speedAlertTimer = Math.max(0, this.speedAlertTimer - dt);
    if (this.rewardAlertTimer > 0) this.rewardAlertTimer = Math.max(0, this.rewardAlertTimer - dt);

    if (this.crashed) {
      this.updateCamera(camera, dt);
      return;
    }

    // 1. Advance survival timer
    this.elapsedSec += dt;

    // 2. Independent 20-second Cash Reward Rule (+$90 per full 20s alive)
    const milestones = Math.floor(this.elapsedSec / DODGE_REWARD_INTERVAL_SEC);
    if (milestones > this.creditedMilestones) {
      const gainedCount = milestones - this.creditedMilestones;
      const gainedCash = gainedCount * DODGE_REWARD_AMOUNT;
      this.creditedMilestones = milestones;
      this.earnedMoney += gainedCash;
      this.rewardAlertTimer = 2.4;
      cb.onAwardRewardCash(gainedCash);
      cb.onPlayRewardChime();
    }

    // 3. Independent 30-second Progressive Speed Rule (+20 km/h per full 30s alive)
    this.speedTier = Math.floor(this.elapsedSec / DODGE_SPEED_INTERVAL_SEC);
    if (this.speedTier > this.lastSpeedTier) {
      this.lastSpeedTier = this.speedTier;
      this.speedAlertTimer = 2.5;
      cb.onPlaySpeedUpCue();
    }
    const targetSpeedKmh = DODGE_BASE_SPEED_KMH + this.speedTier * DODGE_SPEED_STEP_KMH;
    this.currentSpeedKmh = THREE.MathUtils.damp(this.currentSpeedKmh, targetSpeedKmh, 3.8, dt);
    if (Math.abs(this.currentSpeedKmh - targetSpeedKmh) < 0.25) {
      this.currentSpeedKmh = targetSpeedKmh;
    }
    this.topSpeedKmh = Math.max(this.topSpeedKmh, Math.round(this.currentSpeedKmh));

    // 4. Move player car forward & steer laterally smoothly
    const forwardSpeedMps = this.currentSpeedKmh / 3.6;
    this.playerZ -= forwardSpeedMps * dt;
    this.focusX = DODGE_ORIGIN_X + this.playerX;
    this.focusZ = this.playerZ;

    const targetLatVel = THREE.MathUtils.clamp(steerInput, -1, 1) * (11.6 + this.speedTier * 0.8);
    this.lateralVel = THREE.MathUtils.damp(this.lateralVel, targetLatVel, 14, dt);
    this.playerX = THREE.MathUtils.clamp(this.playerX + this.lateralVel * dt, -MAX_STEER_X, MAX_STEER_X);
    if (Math.abs(this.playerX) >= MAX_STEER_X - 0.01 && Math.sign(this.lateralVel) === Math.sign(this.playerX)) {
      this.lateralVel = 0;
    }

    // Visual steering lean, yaw, and spinning wheels
    const latRatio = this.lateralVel / 12.0;
    this.playerRig.root.position.set(this.playerX, 0.08, this.playerZ);
    this.playerRig.root.rotation.y = Math.PI - latRatio * 0.14;
    this.playerRig.root.rotation.z = -latRatio * 0.065;

    const frontSteerAngle = -latRatio * 0.28;
    for (let i = 0; i < Math.min(2, this.playerRig.wheelPivots.length); i++) {
      this.playerRig.wheelPivots[i].rotation.y = frontSteerAngle;
    }
    this.playerWheelPhase += (forwardSpeedMps / Math.max(0.25, this.playerRig.spec.wheelRadius)) * dt;
    for (const m of this.playerRig.wheelSpinMeshes) {
      m.rotation.x = this.playerWheelPhase;
    }

    // 5. Recycle endless road chunks seamlessly behind the player
    for (let i = 0; i < this.roadChunks.length; i++) {
      const ch = this.roadChunks[i];
      if (ch.position.z > this.playerZ + CHUNK_LEN * 1.35) {
        ch.position.z -= TOTAL_LOOP_LEN;
      }
    }

    // 6. Keep traffic waves spawned continuously far ahead of the player
    while (this.spawnCursorZ > this.playerZ - 210) {
      this.spawnNextTrafficWave();
    }

    // 7. Advance traffic vehicles & check collisions
    const playerHalfW = this.playerRig.spec.width * 0.42;
    const playerHalfL = this.playerRig.spec.length * 0.43;

    for (let i = 0; i < this.trafficPool.length; i++) {
      const slot = this.trafficPool[i];
      if (!slot.active) continue;

      slot.z -= slot.speedMps * dt;
      slot.rig.root.position.set(slot.x, 0.08, slot.z);

      slot.wheelPhase += (slot.speedMps / Math.max(0.25, slot.rig.spec.wheelRadius)) * dt;
      for (const m of slot.rig.wheelSpinMeshes) {
        m.rotation.x = slot.wheelPhase;
      }

      // Recycle vehicles passed safely behind the camera
      if (slot.z > this.playerZ + 26) {
        slot.active = false;
        slot.rig.root.visible = false;
        continue;
      }

      // Collision check against player car
      const dx = Math.abs(this.playerX - slot.x);
      const dz = Math.abs(this.playerZ - slot.z);
      if (dx < playerHalfW + slot.halfW && dz < playerHalfL + slot.halfL) {
        this.crashed = true;
        this.crashShakeTimer = 0.65;
        this.playerRig.applyImpactDent(slot.x - this.playerX, -1, 1.0);
        this.prevBestTimeSec = this.bestTimeSec;
        if (this.elapsedSec > this.bestTimeSec) {
          this.bestTimeSec = Math.round(this.elapsedSec * 10) / 10;
          this.isNewRecord = true;
          saveDodgeBestTime(this.bestTimeSec);
          cb.onBestTimeUpdated(this.bestTimeSec);
        }
        cb.onPlayCrash(DODGE_ORIGIN_X + this.playerX, DODGE_ORIGIN_Y + 0.9, this.playerZ - 1.2);
        break;
      }
    }

    this.updateCamera(camera, dt);
  }

  public getHudState(): DodgeHudState {
    const cycleElapsed = this.elapsedSec % DODGE_REWARD_INTERVAL_SEC;
    const rewardCountdownSec = Math.max(0, Math.ceil(DODGE_REWARD_INTERVAL_SEC - cycleElapsed));
    const rewardProgress = THREE.MathUtils.clamp(cycleElapsed / DODGE_REWARD_INTERVAL_SEC, 0, 1);

    return {
      active: this.active,
      crashed: this.crashed,
      elapsedSec: Math.round(this.elapsedSec * 10) / 10,
      speedKmh: Math.round(this.currentSpeedKmh),
      topSpeedKmh: Math.round(this.topSpeedKmh),
      speedTier: this.speedTier,
      speedAlertTimer: this.speedAlertTimer,
      rewardCountdownSec,
      rewardProgress,
      earnedMoney: this.earnedMoney,
      rewardAlertTimer: this.rewardAlertTimer,
      bestTimeSec: Math.round(this.bestTimeSec * 10) / 10,
      prevBestTimeSec: Math.round(this.prevBestTimeSec * 10) / 10,
      isNewRecord: this.isNewRecord,
    };
  }
}
