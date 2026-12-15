import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const canvas = document.querySelector('#fighter-models');
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1200);
camera.position.set(0, 0, 700);
scene.add(new THREE.AmbientLight(0xffffff, 1.7));
const keyLight = new THREE.DirectionalLight(0xffe6c6, 2.2);
keyLight.position.set(-180, 280, 400);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x79cfff, 1.1);
fillLight.position.set(200, 80, 260);
scene.add(fillLight);

const actors = new Map();
const paletteByName = name => {
  const key = name.toLowerCase();
  if (key.includes('hair')) return 'hair';
  if (key.includes('outfit') || key.includes('armor')) return 'suit';
  if (key.includes('weapon')) return 'accent';
  return null;
};
let sourceScene;
let sourceClips = [];
let lastTime = 0;
let viewportWidth = 0;
let viewportHeight = 0;

function resize(width, height) {
  if (width === viewportWidth && height === viewportHeight) return;
  viewportWidth = width;
  viewportHeight = height;
  renderer.setSize(width, height, false);
  camera.left = -width / 2;
  camera.right = width / 2;
  camera.top = height / 2;
  camera.bottom = -height / 2;
  camera.updateProjectionMatrix();
}

function createActor(f, palette) {
  const root = new THREE.Group();
  const model = cloneSkeleton(sourceScene);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const height = Math.max(size.y, 0.001);
  const heightScale = 158 / height;
  model.scale.setScalar(heightScale);
  model.position.set(-center.x * heightScale, -bounds.min.y * heightScale, 0);
  model.traverse(object => {
    if (!object.isMesh) return;
    object.castShadow = false;
    object.receiveShadow = false;
    if (Array.isArray(object.material)) {
      object.material = object.material.map(material => recolor(material, palette));
    } else {
      object.material = recolor(object.material, palette);
    }
  });
  root.add(model);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 32),
    new THREE.MeshBasicMaterial({ color: 0x050812, transparent: true, opacity: 0.38, depthWrite: false })
  );
  shadow.scale.set(31, 7, 1);
  shadow.position.set(0, 3, -4);
  root.add(shadow);
  scene.add(root);
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map();
  for (const clip of sourceClips) {
    const action = mixer.clipAction(clip);
    actions.set(clip.name.toLowerCase(), action);
  }
  const actor = { root, mixer, actions, current: null, index: f.index, attackWasActive: false };
  actor.setAction = (kind, once = false) => {
    const entry = [...actions.entries()].find(([name]) => name.endsWith(`|${kind}`) || name.endsWith(kind));
    if (!entry || actor.current === entry[1]) return;
    const next = entry[1];
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.fadeIn(0.12).play();
    if (actor.current) actor.current.fadeOut(0.1);
    actor.current = next;
  };
  actor.setAction('idle');
  return actor;
}

function recolor(material, palette) {
  const copy = material.clone();
  const slot = paletteByName(copy.name);
  const color = palette[slot];
  if (color && copy.color) copy.color.set(color);
  return copy;
}

function update(fighters, now, groundY, width, height, roster, visible) {
  canvas.style.display = visible && actors.size ? 'block' : 'none';
  if (!sourceScene || !visible || !fighters.length) return;
  resize(width, height);
  const liveSides = new Set(fighters.map(f => f.side));
  for (const [side, actor] of actors) {
    if (!liveSides.has(side)) {
      scene.remove(actor.root);
      actor.mixer.stopAllAction();
      actors.delete(side);
    }
  }
  for (const f of fighters) {
    const palette = roster[f.index];
    let actor = actors.get(f.side);
    if (!actor || actor.index !== f.index) {
      if (actor) {
        scene.remove(actor.root);
        actor.mixer.stopAllAction();
      }
      actor = createActor(f, palette);
      actors.set(f.side, actor);
    }
    const moving = Math.abs(f.vx) > 8;
    const attacking = f.attack > 0;
    const kind = attacking ? 'attack' : moving ? 'run' : 'idle';
    actor.setAction(kind, attacking);
    const scale = Math.max(0.7, Math.min(1.12, height / 760));
    actor.root.position.set(f.x - width / 2, height / 2 - (groundY + f.y), 0);
    actor.root.scale.set(f.facing < 0 ? -scale : scale, scale * (f.crouch ? 0.8 : 1), 1);
    actor.root.rotation.z = attacking ? Math.sin(f.attackTimer * 8) * 0.035 : Math.sin(now * 0.003 + f.side) * 0.012;
    const dt = lastTime ? Math.min(0.05, Math.max(0, (now - lastTime) / 1000)) : 0;
    actor.mixer.update(dt);
  }
  lastTime = now;
  renderer.render(scene, camera);
}

new GLTFLoader().load(
  '/public/models/rogue-warrior.glb',
  gltf => {
    sourceScene = gltf.scene;
    sourceClips = gltf.animations;
    canvas.dataset.modelStatus = 'ready';
    window.dispatchEvent(new CustomEvent('rift-models-ready'));
  },
  undefined,
  error => {
    canvas.dataset.modelStatus = 'error';
    console.error('Rift Clash character model could not be loaded; using the built-in fighters.', error);
  }
);

window.riftModels = {
  get ready() { return Boolean(sourceScene); },
  update
};
