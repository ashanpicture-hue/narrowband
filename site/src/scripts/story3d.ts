import * as THREE from "three";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

// Example setup, approx. tokens. One tile is about 1k tokens of tool definitions.
const SERVERS = [
  { name: "GitHub", before: 18200, after: 2350, tiles: 18 },
  { name: "Slack", before: 8900, after: 1240, tiles: 9 },
  { name: "Linear", before: 7300, after: 1060, tiles: 7 },
  { name: "Postgres", before: 6400, after: 880, tiles: 6 },
  { name: "Playwright", before: 4180, after: 580, tiles: 4 },
];
const STEPS = 6;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

export function initStory3D(): void {
  const root = document.getElementById("story");
  const canvas = document.getElementById("story-canvas") as HTMLCanvasElement | null;
  const counter = document.getElementById("story-count");
  const tip = document.getElementById("story-tip");
  const gateBtn = document.getElementById("gate-toggle") as HTMLButtonElement | null;
  const steps = Array.from(document.querySelectorAll<HTMLElement>(".story-steps li"));
  const labels = {
    client: document.getElementById("lbl-client"),
    gate: document.getElementById("lbl-gate"),
    servers: document.getElementById("lbl-servers"),
  };
  if (!root || !canvas || !counter || !tip || !gateBtn) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return; // no WebGL: the static step list stays visible
  }
  root.classList.add("story--live");
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));

  const css = (name: string) =>
    new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.position.set(-5, 10, 6);
  scene.add(sun);

  const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  const mClient = mat();
  const mGate = mat();
  mGate.transparent = true;
  const mServer = SERVERS.map(() => mat());
  const mTile = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });

  const client = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1, 2.4), mClient);
  client.position.set(-6.2, 0.5, 0);
  const gate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 6.6), mGate);
  gate.position.set(0, 1.2, 0);
  const grid = new THREE.GridHelper(30, 30, 0x888888, 0x888888);
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.18;
  scene.add(client, gate, grid);

  const serverMeshes = SERVERS.map((s, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 1), mServer[i]);
    m.position.set(6.4, 0.35, (i - 2) * 1.3);
    m.userData.i = i;
    scene.add(m);
    return m;
  });

  // One instanced tile per ~1k tokens
  const tileInfo: { s: number; k: number; kept: boolean; order: number; w: number }[] = [];
  SERVERS.forEach((s, si) => {
    const keptN = Math.max(1, Math.round((s.tiles * s.after) / s.before));
    for (let k = 0; k < s.tiles; k++) {
      tileInfo.push({ s: si, k, kept: k < keptN, order: 0, w: s.before / s.tiles });
    }
    tileInfo.filter((t) => t.s === si).forEach((t) => (t.w = t.kept ? s.after / keptN : 0));
  });
  tileInfo.forEach((t, i) => (t.order = i / tileInfo.length));
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.07, 0.5), mTile, tileInfo.length);
  tiles.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(tileInfo.length * 3), 3);
  scene.add(tiles);

  let cAccent = new THREE.Color();
  let cCut = new THREE.Color();
  let cMuted = new THREE.Color();
  let cText2 = new THREE.Color();
  function theme() {
    cAccent = css("--accent");
    cCut = css("--cut");
    cMuted = css("--text-3");
    cText2 = css("--text-2");
    mClient.color = css("--ink");
    mGate.color = cAccent;
    mTile.color.set(0xffffff);
  }
  theme();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme);

  // State
  const enabled = SERVERS.map(() => true);
  let gateOn = true;
  let target = 0;
  let p = 0;
  let mx = 0;
  let my = 0;
  let hover = -1;

  ScrollTrigger.create({
    trigger: root,
    start: "top top",
    end: "bottom bottom",
    onUpdate: (self) => (target = self.progress),
  });

  gateBtn.addEventListener("click", () => {
    gateOn = !gateOn;
    gateBtn.setAttribute("aria-pressed", String(gateOn));
    gateBtn.textContent = gateOn ? "Narrowband gate: on" : "Narrowband gate: off";
  });

  // Hover + click on server blocks
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(e: PointerEvent): number {
    const r = canvas!.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(serverMeshes)[0];
    return hit ? (hit.object.userData.i as number) : -1;
  }
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    mx = ((e.clientX - r.left) / r.width) * 2 - 1;
    my = ((e.clientY - r.top) / r.height) * 2 - 1;
    hover = pick(e);
    canvas.style.cursor = hover >= 0 ? "pointer" : "";
    if (hover >= 0) {
      const s = SERVERS[hover];
      tip.hidden = false;
      tip.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`;
      tip.textContent = `${s.name}: ${s.before.toLocaleString("en-US")} tokens${gateOn ? `, ${s.after.toLocaleString("en-US")} with Narrowband` : ""}${enabled[hover] ? ". Click to remove" : ". Click to add back"}`;
    } else tip.hidden = true;
  });
  canvas.addEventListener("pointerleave", () => { hover = -1; tip.hidden = true; });
  canvas.addEventListener("click", (e) => {
    const i = pick(e);
    if (i >= 0) enabled[i] = !enabled[i];
  });

  function resize() {
    const w = root!.clientWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();

  let visible = true;
  new IntersectionObserver((en) => (visible = en[0]?.isIntersecting ?? true)).observe(root);

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const v = new THREE.Vector3();
  const place = (el: HTMLElement | null, x: number, y: number, z: number) => {
    if (!el) return;
    v.set(x, y, z).project(camera);
    el.style.transform = `translate(${((v.x + 1) / 2) * canvas!.clientWidth}px, ${((1 - v.y) / 2) * canvas!.clientHeight}px) translate(-50%, -100%)`;
  };

  let lastStep = -1;
  let lastCount = -1;

  function frame() {
    requestAnimationFrame(frame);
    if (!visible) return;
    p += (target - p) * 0.1;

    const step = Math.min(STEPS - 1, Math.floor(p * STEPS));
    if (step !== lastStep) {
      steps.forEach((li, i) => li.classList.toggle("on", i === step));
      lastStep = step;
    }

    // Tiles
    const travel = (p - 0.1) / 0.6;
    let arrived = 0;
    tileInfo.forEach((t, i) => {
      const live = enabled[t.s];
      const tt = clamp(travel * 1.35 - t.order * 0.35);
      const e = smooth(tt);
      const x = 5.2 - 10.6 * e;
      let y = tt === 0 ? 0.12 + t.k * 0.085 : 0.15;
      let sx = 1;
      let sc = live ? 1 : 0;
      col.copy(cAccent);
      if (gateOn && x < 0) {
        if (t.kept) {
          sx = 0.45;
        } else {
          const fall = clamp(-x / 2.2);
          y -= fall * 0.9;
          sc *= 1 - fall;
          col.copy(cCut);
        }
      }
      if (live && tt >= 0.999 && (!gateOn || t.kept)) {
        arrived += gateOn ? t.w : SERVERS[t.s].before / SERVERS[t.s].tiles;
      }
      dummy.position.set(x, y, (t.s - 2) * 1.3 + ((t.k % 3) - 1) * 0.12);
      dummy.scale.set(sx * sc, sc, sc);
      dummy.updateMatrix();
      tiles.setMatrixAt(i, dummy.matrix);
      tiles.setColorAt(i, col);
    });
    tiles.instanceMatrix.needsUpdate = true;
    if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;

    const n = Math.round(arrived);
    if (n !== lastCount) {
      counter!.textContent = n.toLocaleString("en-US");
      lastCount = n;
    }

    serverMeshes.forEach((m, i) => {
      mServer[i].color.copy(enabled[i] ? (hover === i ? cAccent : css("--text-2")) : cMuted);
      m.scale.y = enabled[i] ? 1 : 0.5;
    });
    mGate.opacity = gateOn ? 1 : 0.15;

    // Camera: scroll drift + pointer parallax
    const wide = camera.aspect < 0.85 ? 1.55 : 1;
    camera.position.set(mx * 1.1, (6.8 + p * 3) * wide, (11.5 - p * 2.5) * wide - my * 0.4);
    camera.lookAt(0, 0.5, 0);

    place(labels.client, -6.2, 1.2, 0);
    place(labels.gate, 0, 2.5, 0);
    place(labels.servers, 6.4, 1.2, -3.4);

    renderer.render(scene, camera);
  }
  frame();
}
