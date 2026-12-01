import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getTrayTheme } from './themes.js';

function drawDieFace(canvas, val, held = false) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = held ? '#fef3c7' : '#faf8f2';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = held ? '#f59e0b' : 'rgba(15,23,42,0.22)';
  ctx.lineWidth = held ? 10 : 6;
  ctx.strokeRect(4, 4, 120, 120);
  const pips = {
    1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[34, 34], [64, 64], [94, 94]],
    4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[34, 34], [94, 34], [64, 64], [34, 94], [94, 94]],
    6: [[34, 30], [94, 30], [34, 64], [94, 64], [34, 98], [94, 98]],
  }[val];
  ctx.fillStyle = val === 1 ? '#dc2626' : '#0f172a';
  for (const [x, y] of pips) { ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill(); }
}

const DIE_ROT = {
  1: [0, 0], 2: [-Math.PI / 2, 0], 3: [0, Math.PI / 2],
  4: [0, -Math.PI / 2], 5: [Math.PI / 2, 0], 6: [Math.PI, 0],
};

export class YahtzeeRenderer {
  constructor(canvas, prefs, onDieClick) {
    this.canvas = canvas;
    this.theme = getTrayTheme(prefs.trayId);
    this.onDieClick = onDieClick;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    this.camera.position.set(0, 7.6, 5.6);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 14;
    this.controls.maxPolarAngle = Math.PI / 2.2;

    this.scene.add(new THREE.HemisphereLight(0xfef3c7, 0x0f172a, 0.9));
    const key = new THREE.DirectionalLight(0xfffbeb, 1.5);
    key.position.set(4, 11, 6);
    key.castShadow = true;
    this.scene.add(key);

    this.animations = [];
    this.dieCanvases = [];
    this._buildTray();
    this._buildDice();
    this._setupClick();
    this.resize();
  }

  _buildTray() {
    this.feltMat = new THREE.MeshStandardMaterial({ color: this.theme.felt, roughness: 0.85 });
    this.woodMat = new THREE.MeshStandardMaterial({ color: this.theme.wood, roughness: 0.45 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.25, 4.4), this.woodMat);
    base.position.y = -0.15;
    this.scene.add(base);
    const felt = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.12, 3.8), this.feltMat);
    felt.position.y = -0.02;
    felt.receiveShadow = true;
    this.scene.add(felt);
  }

  _buildDice() {
    const faceValues = [3, 4, 1, 6, 2, 5];
    const geo = new THREE.BoxGeometry(0.75, 0.75, 0.75);
    this.diceMeshes = [-2.2, -1.1, 0, 1.1, 2.2].map((x, idx) => {
      const mats = faceValues.map((v) => {
        const c = document.createElement('canvas'); c.width = 128; c.height = 128;
        drawDieFace(c, v, false);
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
        this.dieCanvases.push({ idx, c, v, tex });
        return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.22 });
      });
      const m = new THREE.Mesh(geo, mats);
      m.position.set(x, 0.4, 0);
      m.castShadow = true;
      m.userData = { idx };
      this.scene.add(m);
      return m;
    });
  }

  _setupClick() {
    const ray = new THREE.Raycaster();
    const ptr = new THREE.Vector2();
    let down = null;
    this.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (dist > 6) return;
      const rect = this.canvas.getBoundingClientRect();
      ptr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ptr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      ray.setFromCamera(ptr, this.camera);
      const hits = ray.intersectObjects(this.diceMeshes);
      if (hits.length > 0) this.onDieClick(hits[0].object.userData.idx);
    });
  }

  syncDice(dice, held) {
    for (let i = 0; i < 5; i++) {
      const m = this.diceMeshes[i];
      const [tx, tz] = DIE_ROT[dice[i]];
      m.rotation.set(tx, 0, tz);
      m.position.z = held[i] ? 1.15 : -0.15;
    }
    for (const item of this.dieCanvases) {
      drawDieFace(item.c, item.v, held[item.idx]);
      item.tex.needsUpdate = true;
    }
  }

  animateRoll(dice, held) {
    return new Promise((resolve) => {
      const start = performance.now();
      const dur = 520;
      this.animations.push({
        update: (now) => {
          const t = Math.min(1, (now - start) / dur);
          const ease = 1 - Math.pow(1 - t, 3);
          for (let i = 0; i < 5; i++) {
            if (held[i]) continue;
            const m = this.diceMeshes[i];
            const [tx, tz] = DIE_ROT[dice[i]];
            m.position.y = 0.4 + Math.abs(Math.sin(t * Math.PI * 3)) * 1.1 * (1 - t * 0.7);
            m.rotation.set(tx + Math.PI * 4 * (1 - ease), Math.PI * 2 * (1 - ease), tz);
          }
          if (t >= 1) { this.syncDice(dice, held); resolve(); return true; }
          return false;
        },
      });
    });
  }

  setTheme(trayId) {
    this.theme = getTrayTheme(trayId);
    this.feltMat.color.setHex(this.theme.felt);
    this.woodMat.color.setHex(this.theme.wood);
  }

  resize() {
    const p = this.canvas.parentElement;
    if (!p || !p.clientWidth || !p.clientHeight) return;
    this.camera.aspect = p.clientWidth / p.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(p.clientWidth, p.clientHeight, false);
  }

  renderLoop() {
    const tick = (now) => {
      requestAnimationFrame(tick);
      for (let i = this.animations.length - 1; i >= 0; i--) {
        if (this.animations[i].update(now)) this.animations.splice(i, 1);
      }
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }
}
