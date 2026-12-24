import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/core/Rendering/outlineRenderer';
import '@babylonjs/loaders/glTF/2.0';
import { CellMaterial } from '@babylonjs/materials/cell/cellMaterial';

const FINGERS = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
const RAD = Math.PI / 180;

// Per finger: [curl at joint 1, joint 2, joint 3, sideways spread, twist], in degrees.
const POSES = {
  rock: [[30, 50, 70, -4, -30], [82, 100, 62, 0, 0], [84, 102, 62, 0, 0], [84, 102, 62, 0, 0], [82, 100, 62, 0, 0]],
  paper: [[0, 0, 0, 14, 0], [2, 3, 2, 5, 0], [0, 2, 2, 1, 0], [0, 3, 2, -3, 0], [2, 4, 2, -8, 0]],
  scissors: [[30, 50, 70, -4, -30], [0, 2, 2, 13, 0], [0, 2, 2, -9, 0], [84, 102, 62, 0, 0], [82, 100, 62, 0, 0]],
};
const SNIP = POSES.scissors.map((f, i) => (i === 1 ? [0, 2, 2, -1, 0] : i === 2 ? [0, 2, 2, 1, 0] : f));

const lerp = (a, b, t) => a + (b - a) * t;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

function cell(scene, name, hex) {
  const m = new CellMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.computeHighLevel = true;
  return m;
}

/** One rigged hand. Points along +X with its thumb up; `mirror` makes it face the other way. */
class Hand {
  constructor(scene, container, stage, { mirror, skin, sleeve, trim }) {
    this.side = mirror ? -1 : 1;
    this.root = new TransformNode('hand', scene);
    this.root.parent = stage;
    this.root.scaling.x = this.side;
    this.body = new TransformNode('body', scene);
    this.body.parent = this.root;

    const inst = container.instantiateModelsToScene((n) => n, false, { doNotInstantiate: true });
    const model = inst.rootNodes[0];
    // Model space: fingers -Y, thumb -Z, palm -X. Turn that into fingers +X, thumb +Y, palm away from camera.
    const holder = new TransformNode('holder', scene);
    holder.parent = this.body;
    holder.rotationQuaternion = Quaternion.FromRotationMatrix(
      Matrix.FromValues(0, 0, 1, 0, -1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 1));
    holder.scaling.setAll(10);
    holder.position.set(0.5, 0.22, -0.42);
    model.parent = holder;

    for (const m of model.getChildMeshes()) {
      if (!m.getTotalVertices()) continue;
      const mat = cell(scene, 'skin', skin);
      mat.sideOrientation = m.material?.sideOrientation ?? mat.sideOrientation;
      m.material = mat;
      m.alwaysSelectAsActiveMesh = true;
      m.renderOutline = true;
      m.outlineColor = Color3.FromHexString('#1d1410');
      m.outlineWidth = 0.0022;
    }

    // Every joint in this file is a sibling, so keep each finger's chain here and solve it ourselves.
    const nodes = Object.fromEntries(model.getDescendants(false).map((n) => [n.name, n]));
    this.chains = FINGERS.map((f) => {
      const names = f === 'thumb'
        ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip']
        : ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
      let parentInv = Matrix.Identity();
      return names.map((n) => {
        const node = nodes[`${f}-${n}`];
        node.rotationQuaternion ??= Quaternion.Identity();
        const world = Matrix.Compose(Vector3.One(), node.rotationQuaternion, node.position);
        const local = world.multiply(parentInv);
        parentInv = Matrix.Invert(world);
        return { node, local };
      });
    });

    // Sleeve and cuff, hiding the open wrist.
    const lathe = (pts, hex) => {
      const s = CreateLathe('sleeve', { shape: pts.map(([r, y]) => new Vector3(r, y, 0)), tessellation: 40 }, scene);
      // The lathe's own normals are wrong in a right-handed scene; point them straight out from the arm.
      const at = s.getVerticesData('position');
      s.setVerticesData('normal', at.map((v, i) => {
        const j = i - (i % 3), len = Math.hypot(at[j], at[j + 2]) || 1;
        return i % 3 === 1 ? 0 : v / len;
      }));
      s.parent = this.body;
      s.rotation.z = Math.PI / 2;
      s.scaling.z = 0.9;
      s.material = cell(scene, 'cloth', hex);
      s.material.backFaceCulling = false;
      s.renderOutline = true;
      s.outlineColor = Color3.FromHexString('#1d1410');
      s.outlineWidth = 0.022;
      return s;
    };
    lathe([[0, 0.12], [0.4, 0.12], [0.47, 0.07], [0.47, 0.46], [0.4, 0.5], [0, 0.5]], trim);
    lathe([[0, 0.45], [0.52, 0.45], [0.55, 0.6], [0.62, 3], [0.72, 9]], sleeve);

    this.curl = POSES.rock.map((f) => [...f]);
    this.target = POSES.rock;
    this.speed = 14;
    this.reset();
    this.x = this.goal.x;
    this.y = this.tilt = this.roll = 0;
    this.phase = mirror ? 1.7 : 0;
  }

  reset() {
    this.goal = { x: -2.9, y: 0, tilt: 0, roll: 0 };
    this.follow = 9;
    this.idle = true;
  }

  outlined() {
    const r = this.root.getScene().getOutlineRenderer();
    return this.root.getChildMeshes().every((m) => !m.renderOutline || m.subMeshes.every((s) => r.isReady(s, false)));
  }

  pose(p, speed = 14) { this.target = typeof p === 'string' ? POSES[p] : p; this.speed = speed; }

  snap(p) { this.pose(p); this.curl = this.target.map((f) => [...f]); this.solve(); }

  solve() {
    this.chains.forEach((chain, fi) => {
      const [a, b, c, spread, twist] = this.curl[fi];
      let parent = Matrix.Identity();
      chain.forEach(({ node, local }, i) => {
        const bend = Quaternion.RotationAxis(Vector3.Right(), -[a, b, c, 0][i] * RAD);
        const turn = i === 0
          ? Quaternion.RotationAxis(Vector3.Up(), spread * RAD).multiply(bend).multiply(Quaternion.RotationAxis(Vector3.Forward(), twist * RAD))
          : bend;
        const world = Matrix.FromQuaternionToRef(turn, new Matrix()).multiply(local).multiply(parent);
        world.decompose(undefined, node.rotationQuaternion, node.position);
        parent = world;
      });
    });
  }

  update(dt, time) {
    const k = 1 - Math.exp(-this.speed * dt);
    this.curl.forEach((f, i) => f.forEach((v, j) => (f[j] = lerp(v, this.target[i][j], k))));
    this.solve();
    const g = this.goal, m = 1 - Math.exp(-this.follow * dt);
    this.x = lerp(this.x, g.x, m);
    this.y = lerp(this.y, g.y, m);
    this.tilt = lerp(this.tilt, g.tilt, m);
    this.roll = lerp(this.roll, g.roll, m);
    const breathe = this.idle && !calm ? Math.sin(time * 2 + this.phase) : 0;
    this.root.position.set(this.side * this.x, this.y + breathe * 0.05, 0);
    this.body.rotation.set((28 + this.roll) * RAD, 0, (this.tilt + breathe * 1.5) * RAD);
  }
}

export async function createStage(canvas) {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: false });
  engine.setHardwareScalingLevel(1 / Math.min(devicePixelRatio || 1, 2));
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0, 0, 0, 0);
  const camera = new FreeCamera('cam', new Vector3(0, 0, 14), scene);
  camera.setTarget(Vector3.Zero());
  camera.fov = 0.5;
  const light = new DirectionalLight('sun', new Vector3(0.15, -0.55, -0.8), scene);
  light.intensity = 0.62;
  light.specular = Color3.Black();
  const fill = new HemisphericLight('fill', new Vector3(0, 0.3, 1), scene);
  fill.intensity = 0.5;
  fill.specular = Color3.Black();

  const container = await LoadAssetContainerAsync('/models/hand.glb', scene);
  const stage = new TransformNode('stage', scene);
  const me = new Hand(scene, container, stage, { mirror: false, skin: '#ffd9a8', sleeve: '#ffb928', trim: '#fbe9c6' });
  const op = new Hand(scene, container, stage, { mirror: true, skin: '#d99a66', sleeve: '#2f4fa8', trim: '#fbe9c6' });
  await scene.whenReadyAsync();

  let shake = 0, camY = 0;

  function layout() {
    engine.resize();
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const tall = w < h;
    stage.rotation.z = tall ? Math.PI / 2 : 0;
    // Room the scoreboard and the move picker take from the picture.
    const top = 74, bottom = h < 560 ? 130 : 210;
    const free = Math.max(h - top - bottom, 120);
    const [needW, needH] = tall ? [3.2, 6.4] : [7.2, 2.9];
    const perPx = Math.max(needW / w, needH / free);
    const viewH = perPx * h;
    camera.position.z = viewH / 2 / Math.tan(camera.fov / 2);
    camY = (-(bottom - top) / 2) * perPx;
  }

  /** Portraits of the three throws, used as button art so they match the 3D hands. */
  async function portraits() {
    const size = 256;
    const out = {};
    op.root.setEnabled(false);
    engine.setSize(size, size);
    stage.rotation.z = Math.PI / 2;
    camera.position.set(0, 0, 4.3);
    // Outline shaders compile on first use, so warm them up before taking pictures.
    for (let i = 0; i < 40 && (i < 2 || !me.outlined()); i++) { scene.render(); await wait(25); }
    for (const move of ['rock', 'paper', 'scissors']) {
      me.snap(move);
      me.root.position.set(0, 0, 0);
      stage.position.y = move === 'rock' ? -0.55 : -0.85;
      me.body.rotation.set(20 * RAD, 0, 0);
      scene.render();
      const c = document.createElement('canvas');
      c.width = c.height = size;
      c.getContext('2d').drawImage(canvas, 0, 0, size, size);
      out[move] = c.toDataURL();
    }
    stage.position.y = 0;
    me.snap('rock');
    op.root.setEnabled(true);
    return out;
  }

  const images = await portraits();
  layout();
  addEventListener('resize', layout);

  let time = 0;
  engine.runRenderLoop(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    time += dt;
    me.update(dt, time);
    op.update(dt, time);
    shake *= Math.exp(-9 * dt);
    camera.position.x = Math.sin(time * 71) * shake;
    camera.position.y = camY + Math.cos(time * 63) * shake;
    scene.render();
  });

  const both = (fn) => { fn(me); fn(op); };
  return {
    images,
    idle() { both((h) => { h.reset(); h.pose('rock'); }); },
    preview(move) { me.pose(move); me.goal.x = -2.7; },
    /** Three pumps, then both hands open on the same beat. `beat(i)` fires on each. */
    async throwHands(mine, theirs, beat, alive) {
      both((h) => { h.pose('rock', 20); h.idle = false; h.follow = 16; h.goal.x = -2.5; });
      await wait(260);
      for (let i = 0; i < 3; i++) {
        if (!alive()) return;
        both((h) => { h.goal.y = 0.35; h.goal.tilt = 26; });
        await wait(230);
        if (!alive()) return;
        both((h) => { h.goal.y = -0.12; h.goal.tilt = -5; h.follow = 26; });
        beat(i);
        shake = calm ? 0 : 0.05;
        await wait(230);
      }
      if (!alive()) return;
      both((h) => { h.goal.y = 0.4; h.goal.tilt = 30; });
      await wait(260);
      if (!alive()) return;
      both((h) => { h.goal = { x: -2.25, y: 0, tilt: 0, roll: 0 }; });
      me.pose(mine, 32);
      op.pose(theirs, 32);
      shake = calm ? 0 : 0.14;
      beat(3);
      await wait(520);
    },
    /** outcome: 1 I win, -1 I lose, 0 draw. */
    async finish(outcome, winningMove, alive) {
      if (!outcome) {
        both((h) => { h.goal.x = -2.05; });
        await wait(140);
        if (alive()) both((h) => { h.goal.x = -2.6; });
        return;
      }
      const [w, l] = outcome > 0 ? [me, op] : [op, me];
      if (winningMove === 'rock') {
        w.goal = { x: -1.9, y: 0.7, tilt: 30, roll: 0 };
        await wait(230);
        if (!alive()) return;
        w.goal = { x: -1.5, y: 0, tilt: -8, roll: 0 };
        await wait(90);
      } else if (winningMove === 'scissors') {
        w.goal.x = -1.75;
        for (let i = 0; i < 2; i++) {
          w.pose(SNIP, 40);
          await wait(120);
          if (!alive()) return;
          w.pose('scissors', 40);
          await wait(120);
          if (!alive()) return;
        }
      } else {
        w.goal = { x: -1.6, y: 0.45, tilt: 8, roll: 0 };
        await wait(240);
        if (!alive()) return;
        w.goal = { x: -1.35, y: 0.1, tilt: -6, roll: 0 };
        await wait(100);
      }
      if (!alive()) return;
      shake = calm ? 0 : 0.16;
      l.follow = 12;
      l.goal = { x: -3.3, y: -0.3, tilt: -16, roll: 20 };
    },
  };
}
