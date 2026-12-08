import * as THREE from 'three';
import { TimePhase, WeatherType } from '../types';

function createRadialGlowTexture(innerRgba: string, midRgba: string, outerRgba: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.32, midRgba);
  grad.addColorStop(0.7, outerRgba);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMoonSurfaceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8eef8';
  ctx.fillRect(0, 0, 128, 128);

  const craters = [
    { x: 38, y: 42, r: 16, a: 0.22 },
    { x: 78, y: 34, r: 12, a: 0.18 },
    { x: 64, y: 74, r: 22, a: 0.2 },
    { x: 96, y: 82, r: 11, a: 0.16 },
    { x: 26, y: 84, r: 13, a: 0.17 },
    { x: 52, y: 24, r: 9, a: 0.14 },
  ];
  for (const cr of craters) {
    ctx.beginPath();
    ctx.arc(cr.x, cr.y, cr.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(148, 163, 184, ${cr.a})`;
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WeatherAndTimeSystem {
  public timeHours = 10.5; // Starts in bright late morning
  public timeSpeed = 0.14; // ~1 game hour every 7 real seconds
  public weather: WeatherType = 'clear';
  public snowAmount = 0;
  public rainAmount = 0;
  public cloudyAmount = 0;
  public fogAmount = 0;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private skyColor = new THREE.Color(0x7ec8f2);
  private groundColor = new THREE.Color(0x3b4252);

  // Visible Celestial Objects (Sun + Corona, Moon + Crater Surface + Halo, Starfield)
  private celestialGroup = new THREE.Group();
  private sunGroup = new THREE.Group();
  private sunCoreMat: THREE.MeshBasicMaterial;
  private sunHaloMat: THREE.SpriteMaterial;
  private sunHaloTex: THREE.CanvasTexture;
  private moonGroup = new THREE.Group();
  private moonCoreMat: THREE.MeshBasicMaterial;
  private moonTex: THREE.CanvasTexture;
  private moonHaloMat: THREE.SpriteMaterial;
  private moonHaloTex: THREE.CanvasTexture;
  private starsPoints: THREE.Points;
  private starsMat: THREE.PointsMaterial;

  // Smooth animated Time-of-Day glide state
  private timeTransitionRemaining = 0;
  private timeTransitionRate = 4.5;

  // Pooled 3D Rain streaks
  private rainMesh: THREE.InstancedMesh;
  private rainMat: THREE.MeshBasicMaterial;
  private rainCount: number;
  private rainOffsets: Array<{ x: number; y: number; z: number; speed: number }> = [];

  // Pooled 3D Snowflakes
  private snowMesh: THREE.InstancedMesh;
  private snowMat: THREE.MeshBasicMaterial;
  private snowCount: number;
  private snowOffsets: Array<{ x: number; y: number; z: number; speed: number; swayPhase: number; size: number }> = [];
  private snowTime = 0;
  private randomWeatherTimer = 68 + Math.random() * 58;
  private lastFocusX = 0;
  private lastFocusZ = 0;
  private lastInInterior = false;

  private _dummy = new THREE.Object3D();
  private _daySky = new THREE.Color();
  private _sunsetSky = new THREE.Color(0xd97757);
  private _nightSky = new THREE.Color(0x091124);
  private _sunDayColor = new THREE.Color(0xfff5e4);
  private _sunSunsetColor = new THREE.Color(0xff9e64);
  private _sunDirection = new THREE.Vector3(0.45, 0.78, 0.42).normalize();
  private _celestialDir = new THREE.Vector3();
  private _lastDaylight = 1;
  private isSoftwareGl: boolean;
  private hyperBoost = false;
  private currentShadowSize = 1024;

  constructor(scene: THREE.Scene, isSoftwareGl: boolean, isMobile = false) {
    this.isSoftwareGl = isSoftwareGl;
    this.rainCount = isMobile ? 160 : 320;
    this.snowCount = isMobile ? 210 : 380;

    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x334155, 0.78);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
    this.sunLight.position.set(80, 140, 60);
    if (!isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.currentShadowSize = isMobile ? 1024 : 2048;
      this.sunLight.shadow.mapSize.set(this.currentShadowSize, this.currentShadowSize);
      const d = isMobile ? 95 : 125;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 340;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.032;
    }
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.fog = new THREE.FogExp2(0x8ecae6, 0.0014);
    scene.fog = this.fog;
    scene.background = this.skyColor;

    // Visible Daytime Sun (Disc + Corona Glow)
    this.sunHaloTex = createRadialGlowTexture(
      'rgba(255,252,232,0.95)',
      'rgba(253,224,71,0.52)',
      'rgba(251,146,60,0.14)'
    );
    this.sunCoreMat = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 1,
      fog: false,
      depthWrite: false,
    });
    const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(17, 24, 16), this.sunCoreMat);
    this.sunHaloMat = new THREE.SpriteMaterial({
      map: this.sunHaloTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      fog: false,
      depthWrite: false,
    });
    const sunHalo = new THREE.Sprite(this.sunHaloMat);
    sunHalo.scale.set(118, 118, 1);
    this.sunGroup.add(sunDisc, sunHalo);

    // Visible Nighttime Moon (Textured Lunar Sphere + Cool Halo)
    this.moonTex = createMoonSurfaceTexture();
    this.moonHaloTex = createRadialGlowTexture(
      'rgba(226,232,240,0.65)',
      'rgba(147,197,253,0.28)',
      'rgba(96,165,250,0.08)'
    );
    this.moonCoreMat = new THREE.MeshBasicMaterial({
      map: this.moonTex,
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.95,
      fog: false,
      depthWrite: false,
    });
    const moonDisc = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 16), this.moonCoreMat);
    this.moonHaloMat = new THREE.SpriteMaterial({
      map: this.moonHaloTex,
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      fog: false,
      depthWrite: false,
    });
    const moonHalo = new THREE.Sprite(this.moonHaloMat);
    moonHalo.scale.set(78, 78, 1);
    this.moonGroup.add(moonDisc, moonHalo);

    // Night Starfield Dome
    const starCount = 240;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.12 + Math.random() * 0.88);
      const r = 445;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starsGeo = new THREE.BufferGeometry();
    starsGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starsMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 2.1,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.starsPoints = new THREE.Points(starsGeo, this.starsMat);

    this.celestialGroup.add(this.starsPoints, this.sunGroup, this.moonGroup);
    scene.add(this.celestialGroup);

    // Rain particle instanced mesh
    const rainGeo = new THREE.BoxGeometry(0.035, 1.35, 0.035);
    this.rainMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, this.rainCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    for (let i = 0; i < this.rainCount; i++) {
      this.rainOffsets.push({
        x: (Math.random() - 0.5) * 75,
        y: Math.random() * 28,
        z: (Math.random() - 0.5) * 75,
        speed: 26 + Math.random() * 10,
      });
    }
    scene.add(this.rainMesh);

    // Snowflakes particle instanced mesh
    const snowGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    this.snowMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.snowMesh = new THREE.InstancedMesh(snowGeo, this.snowMat, this.snowCount);
    this.snowMesh.frustumCulled = false;
    this.snowMesh.visible = false;
    for (let i = 0; i < this.snowCount; i++) {
      this.snowOffsets.push({
        x: (Math.random() - 0.5) * 78,
        y: Math.random() * 28,
        z: (Math.random() - 0.5) * 78,
        speed: 3.4 + Math.random() * 2.8,
        swayPhase: Math.random() * Math.PI * 2,
        size: 0.75 + Math.random() * 0.7,
      });
    }
    scene.add(this.snowMesh);
  }

  public setShadowsEnabled(enabled: boolean): void {
    this.sunLight.castShadow = !this.isSoftwareGl && enabled;
  }

  public setShadowConfig(mapSize: number, frustumHalf: number, radius = 1): void {
    if (this.isSoftwareGl) return;
    if (this.currentShadowSize !== mapSize) {
      this.currentShadowSize = mapSize;
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
      this.sunLight.shadow.needsUpdate = true;
    }
    const cam = this.sunLight.shadow.camera;
    if (cam.right !== frustumHalf) {
      cam.left = -frustumHalf;
      cam.right = frustumHalf;
      cam.top = frustumHalf;
      cam.bottom = -frustumHalf;
      cam.far = Math.max(340, frustumHalf * 2.6);
      cam.updateProjectionMatrix();
    }
    this.sunLight.shadow.radius = radius;
  }

  public setHyperBoost(enabled: boolean): void {
    this.hyperBoost = enabled;
  }

  public getSunDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this._sunDirection);
  }

  public getSunColor(out: THREE.Color): THREE.Color {
    return out.copy(this.sunLight.color);
  }

  public getSkyColor(out: THREE.Color): THREE.Color {
    return out.copy(this.skyColor);
  }

  public getDaylightFactor(): number {
    return this._lastDaylight;
  }

  public setWeatherImmediate(next: WeatherType): void {
    this.weather = next;
    this.snowAmount = next === 'snow' ? 1 : 0;
    this.rainAmount = next === 'rain' ? 1 : 0;
    this.cloudyAmount = next === 'cloudy' ? 1 : 0;
    this.fogAmount = next === 'fog' ? 1 : 0;
  }

  public getTimePhase(): TimePhase {
    const h = this.timeHours;
    if (h >= 5 && h < 7.5) return 'Dawn';
    if (h >= 7.5 && h < 11.5) return 'Morning';
    if (h >= 11.5 && h < 15.5) return 'Noon';
    if (h >= 15.5 && h < 18.5) return 'Afternoon';
    if (h >= 18.5 && h < 20.5) return 'Sunset';
    return 'Night';
  }

  public isNight(): boolean {
    return this.timeHours < 6.0 || this.timeHours >= 19.5;
  }

  public formatClock(): string {
    const h = Math.floor(this.timeHours) % 24;
    const m = Math.floor((this.timeHours % 1) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  public cycleWeather(): WeatherType {
    const order: WeatherType[] = ['clear', 'cloudy', 'rain', 'fog', 'snow'];
    const next = order[(order.indexOf(this.weather) + 1) % order.length];
    this.weather = next;
    this.randomWeatherTimer = 75 + Math.random() * 60;
    return next;
  }

  public rollRandomWeather(): WeatherType {
    const r = Math.random();
    let candidate: WeatherType;
    if (r < 0.36) candidate = 'clear';
    else if (r < 0.58) candidate = 'cloudy';
    else if (r < 0.74) candidate = 'rain';
    else if (r < 0.86) candidate = 'fog';
    else candidate = 'snow';

    if (candidate === this.weather) {
      candidate = this.weather === 'clear' ? 'snow' : 'clear';
    }
    this.weather = candidate;
    return candidate;
  }

  public advanceTimePreset(): void {
    const presets = [7.0, 12.5, 18.7, 22.8];
    const effective = (this.timeHours + this.timeTransitionRemaining) % 24;
    const next = presets.find((p) => p > effective + 0.65) ?? presets[0];
    const delta = (next - effective + 24) % 24;
    const stepHours = delta < 0.5 ? 4.0 : delta;
    this.timeTransitionRemaining = Math.min(24, this.timeTransitionRemaining + stepHours);
    this.timeTransitionRate = Math.max(3.6, this.timeTransitionRemaining / 1.9);
  }

  public sleepAdvanceHours(hours = 7): void {
    this.timeTransitionRemaining = 0;
    this.timeHours = (this.timeHours + hours) % 24;
  }

  private stepWeatherWeightsAndAtmosphere(dt: number, focusX: number, focusZ: number, inInterior: boolean): void {
    // Smoothly ramp each weather layer rather than snapping abruptly
    const approach = (cur: number, target: number, upRate: number, downRate: number) => {
      if (cur < target) return Math.min(target, cur + dt * upRate);
      if (cur > target) return Math.max(target, cur - dt * downRate);
      return cur;
    };

    this.rainAmount = approach(this.rainAmount, this.weather === 'rain' ? 1 : 0, 0.52, 0.48);
    this.snowAmount = approach(this.snowAmount, this.weather === 'snow' ? 1 : 0, 0.52, 0.4);
    this.cloudyAmount = approach(this.cloudyAmount, this.weather === 'cloudy' ? 1 : 0, 0.58, 0.52);
    this.fogAmount = approach(this.fogAmount, this.weather === 'fog' ? 1 : 0, 0.55, 0.5);

    const wRain = this.rainAmount;
    const wSnow = this.snowAmount;
    const wCloudy = this.cloudyAmount;
    const wFog = this.fogAmount;
    const wClear = Math.max(0, 1 - Math.min(1, wRain + wSnow + wCloudy + wFog));
    const totalW = wClear + wRain + wSnow + wCloudy + wFog || 1;

    // Sun orbital arc (6:00 sunrise -> 12:00 zenith -> 18:00 sunset -> 00:00 midnight)
    const sunAngle = ((this.timeHours - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle);
    const sunZ = 0.34;

    this.sunLight.position.set(focusX + sunX * 140, Math.max(25, sunY * 140), focusZ + 70);
    this.sunLight.target.position.set(focusX, 0, focusZ);
    this._sunDirection.set(sunX * 140, Math.max(14, sunY * 140), 70).normalize();

    const daylight = THREE.MathUtils.clamp((sunY + 0.15) / 0.55, 0, 1);
    this._lastDaylight = daylight;
    const sunsetFactor = THREE.MathUtils.clamp(1 - Math.abs(sunY) * 4.2, 0, 1) * (daylight > 0 ? 1 : 0.35);

    // Smooth blended daytime sky color across active weather weights
    const rSky = (wClear * 0x6c + wCloudy * 0x64 + wRain * 0x47 + wFog * 0x94 + wSnow * 0xcb) / (totalW * 255);
    const gSky = (wClear * 0xb4 + wCloudy * 0x74 + wRain * 0x55 + wFog * 0xa3 + wSnow * 0xd5) / (totalW * 255);
    const bSky = (wClear * 0xe8 + wCloudy * 0x8b + wRain * 0x69 + wFog * 0xb8 + wSnow * 0xe1) / (totalW * 255);
    this._daySky.setRGB(rSky, gSky, bSky);

    this.skyColor.copy(this._nightSky).lerp(this._daySky, daylight).lerp(this._sunsetSky, sunsetFactor * 0.65);
    this.fog.color.copy(this.skyColor);

    const clearFog = this.hyperBoost ? 0.00088 : 0.0012;
    const targetFogDensity = inInterior
      ? 0.0005
      : (wClear * clearFog + wCloudy * 0.0019 + wRain * 0.0028 + wFog * 0.0052 + wSnow * 0.0024) / totalW;
    this.fog.density = THREE.MathUtils.damp(this.fog.density, targetFogDensity, 4.5, dt);

    // Sun & Hemisphere light intensities smoothly blended across weather weights
    const weatherDim = (wClear * 1.0 + wCloudy * 0.72 + wRain * 0.55 + wFog * 0.65 + wSnow * 0.84) / totalW;
    const hyperSunGain = this.hyperBoost ? 1.24 : 1.0;
    this.sunLight.intensity = (0.35 + daylight * 2.1) * weatherDim * hyperSunGain;
    this.sunLight.color
      .setHex(0x93c5fd) // moonlight cool
      .lerp(this._sunDayColor, daylight)
      .lerp(this._sunSunsetColor, sunsetFactor * 0.65);

    this.hemiLight.intensity = (0.28 + daylight * 0.6) * weatherDim * (this.hyperBoost ? 1.08 : 1.0);
    this.hemiLight.color.copy(this.skyColor);
    this.groundColor.setHex(
      daylight > 0.3 ? (this.snowAmount > 0.35 ? 0x94a3b8 : 0x3b4252) : this.snowAmount > 0.35 ? 0x1e293b : 0x0f172a
    );
    this.hemiLight.groundColor.copy(this.groundColor);

    // Update Celestial Dome (Sun, Moon & Stars) centered around player focus
    this.celestialGroup.visible = !inInterior;
    this.celestialGroup.position.set(focusX, 6, focusZ);

    const skyRadius = 435;
    const clearVisibility = Math.max(0.18, 1 - (wRain * 0.8 + wFog * 0.85 + wCloudy * 0.55 + wSnow * 0.65));

    // Sun disc & corona along the true sky arc
    this._celestialDir.set(sunX, sunY, sunZ).normalize();
    this.sunGroup.position.copy(this._celestialDir).multiplyScalar(skyRadius);
    const sunElevVis = THREE.MathUtils.smoothstep(sunY, -0.14, 0.12);
    this.sunGroup.visible = sunElevVis > 0.01 && !inInterior;
    if (this.sunGroup.visible) {
      this.sunCoreMat.color.setHex(0xfffbeb).lerp(this._sunSunsetColor, sunsetFactor * 0.72);
      this.sunCoreMat.opacity = sunElevVis * clearVisibility;
      this.sunHaloMat.color.setHex(0xffffff).lerp(this._sunSunsetColor, sunsetFactor * 0.75);
      this.sunHaloMat.opacity = sunElevVis * clearVisibility * 0.9;
    }

    // Moon opposite the sun (rises near sunset, peaks at midnight, sets near sunrise)
    const moonY = -sunY;
    this._celestialDir.set(-sunX, moonY, -0.28).normalize();
    this.moonGroup.position.copy(this._celestialDir).multiplyScalar(skyRadius);
    const moonElevVis = THREE.MathUtils.smoothstep(moonY, -0.12, 0.14);
    const moonNightVis = THREE.MathUtils.clamp(1.15 - daylight * 0.95, 0.18, 1.0);
    this.moonGroup.visible = moonElevVis > 0.01 && !inInterior;
    if (this.moonGroup.visible) {
      const mOp = moonElevVis * moonNightVis * clearVisibility;
      this.moonCoreMat.opacity = mOp;
      this.moonHaloMat.opacity = mOp * 0.72;
    }

    // Night stars fade in smoothly at dusk and fade out at dawn or under heavy overcast
    const starAlpha = Math.pow(Math.max(0, 1 - daylight), 1.6) * clearVisibility * 0.88;
    this.starsPoints.visible = starAlpha > 0.02 && !inInterior;
    this.starsMat.opacity = starAlpha;

    // Rain particle fade & motion
    if (this.rainAmount > 0.02 && !inInterior) {
      this.rainMesh.visible = true;
      this.rainMat.opacity = 0.48 * this.rainAmount;
      for (let i = 0; i < this.rainCount; i++) {
        const r = this.rainOffsets[i];
        r.y -= r.speed * dt;
        if (r.y < 0) r.y = 28;
        this._dummy.position.set(focusX + r.x, r.y, focusZ + r.z);
        this._dummy.rotation.set(0, 0, 0.08);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.rainMesh.setMatrixAt(i, this._dummy.matrix);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    // Snowflakes particle fade & motion
    if (this.snowAmount > 0.02 && !inInterior) {
      this.snowMesh.visible = true;
      this.snowMat.opacity = 0.88 * this.snowAmount;
      for (let i = 0; i < this.snowCount; i++) {
        const s = this.snowOffsets[i];
        s.y -= s.speed * dt;
        if (s.y < 0) s.y = 28;
        const swayX = Math.sin(this.snowTime * 1.4 + s.swayPhase) * 1.25;
        const swayZ = Math.cos(this.snowTime * 1.1 + s.swayPhase * 1.3) * 1.25;
        this._dummy.position.set(focusX + s.x + swayX, s.y, focusZ + s.z + swayZ);
        this._dummy.rotation.set(this.snowTime + s.swayPhase, this.snowTime * 0.7, s.swayPhase);
        this._dummy.scale.setScalar(s.size);
        this._dummy.updateMatrix();
        this.snowMesh.setMatrixAt(i, this._dummy.matrix);
      }
      this.snowMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.snowMesh.visible = false;
    }
  }

  public updateVisualTransitions(dt: number): void {
    this.snowTime += dt;
    if (this.timeTransitionRemaining > 0.001) {
      const step = Math.min(this.timeTransitionRemaining, this.timeTransitionRate * dt);
      this.timeTransitionRemaining -= step;
      this.timeHours = (this.timeHours + step) % 24;
    }
    this.stepWeatherWeightsAndAtmosphere(dt, this.lastFocusX, this.lastFocusZ, this.lastInInterior);
  }

  public update(dt: number, focusX: number, focusZ: number, inInterior: boolean, allowRandomWeather = false): void {
    this.lastFocusX = focusX;
    this.lastFocusZ = focusZ;
    this.lastInInterior = inInterior;

    if (this.timeTransitionRemaining > 0.001) {
      const step = Math.min(this.timeTransitionRemaining, this.timeTransitionRate * dt);
      this.timeTransitionRemaining -= step;
      this.timeHours = (this.timeHours + step) % 24;
    } else {
      this.timeHours = (this.timeHours + this.timeSpeed * dt) % 24;
    }
    this.snowTime += dt;

    if (allowRandomWeather && !inInterior) {
      this.randomWeatherTimer -= dt;
      if (this.randomWeatherTimer <= 0) {
        this.rollRandomWeather();
        this.randomWeatherTimer = 65 + Math.random() * 65;
      }
    }

    this.stepWeatherWeightsAndAtmosphere(dt, focusX, focusZ, inInterior);
  }

  public dispose(): void {
    this.rainMesh.geometry.dispose();
    this.rainMat.dispose();
    this.snowMesh.geometry.dispose();
    this.snowMat.dispose();
    this.sunHaloTex.dispose();
    this.sunCoreMat.dispose();
    this.sunHaloMat.dispose();
    this.moonTex.dispose();
    this.moonHaloTex.dispose();
    this.moonCoreMat.dispose();
    this.moonHaloMat.dispose();
    this.starsPoints.geometry.dispose();
    this.starsMat.dispose();
    this.celestialGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
  }
}
