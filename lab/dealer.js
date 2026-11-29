// The dealers: crazy-looking humanoids who stand there and roast your gambling. Built from
// simple shapes (no models to load), with googly eyes that wander, a mouth that flaps when
// they talk, and a few reactions (laugh, shock, mad).
//
// buildDealer(who) makes one as a THREE.Group, about 1 unit tall, feet at y = 0, facing +z.
//   Returns { group, update(seconds, dt), react(mood) }.
// mountDealer(container, { who }) puts one in a small window of its own (the strip at the top
//   of the 2D game screens). Returns { react(mood), dispose() }.
//
// who: 'gary' (blackjack: three eyes, green visor), 'vlad' (roulette: one huge eye, top hat,
// noodle neck), 'unit' (the machines: a dented robot), 'duchess' (baccarat: beehive, pearls);
// on the floor, 'zed' (the bartender: a zombie in a bow tie), 'penny' (the cashier), 'boss' (the pit
// boss, who slow-claps your big losses: react('clap')) and 'shark' (the loan shark).

import * as THREE from 'three';

const std = (color, rough = 0.55, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
const LOOKS = {
  gary: { skin: 0x7fc24a, suit: 0x2b2b33, vest: 0xa3242b, head: [0.34, 0.3, 0.3], neck: 0.04,
    eyes: [[-0.13, 0.09, 0.075], [0.11, 0.07, 0.06], [0.0, 0.2, 0.05]], mouth: 0.15, hat: 'visor', tie: 0xe9c46a },
  vlad: { skin: 0xb48ae0, suit: 0x16121f, vest: 0x16121f, head: [0.24, 0.3, 0.24], neck: 0.22,
    eyes: [[0, 0.07, 0.13]], mouth: 0.09, hat: 'top', tie: 0xd23a3a, stache: true },
  unit: { skin: 0x9aa7b4, suit: 0x3a4250, vest: 0x56606e, head: [0.3, 0.26, 0.26], neck: 0.05, box: true,
    eyes: [[-0.08, 0.05, 0.06], [0.09, 0.06, 0.05]], mouth: 0.14, hat: 'antenna', tie: 0x47d3ff },
  // the bartender on the casino floor: a zombie in a white shirt and black bow tie
  zed: { skin: 0x9bb58a, suit: 0xf2efe6, vest: 0x1b1b1b, head: [0.3, 0.32, 0.28], neck: 0.06,
    eyes: [[-0.11, 0.08, 0.085], [0.12, 0.04, 0.05]], mouth: 0.16, hat: '', tie: 0x111111 },
  // the cashier on the casino floor: an orange teller with a green visor and a moustache
  penny: { skin: 0xff9a4a, suit: 0x2a2a44, vest: 0x2a2a44, head: [0.36, 0.26, 0.28], neck: 0.04,
    eyes: [[-0.15, 0.06, 0.07], [0.15, 0.06, 0.07]], mouth: 0.13, hat: 'visor', tie: 0xe9b949, stache: true },
  // the pit boss: big, grey, sunglasses (two black eyes), slicked hair, does a slow clap
  boss: { skin: 0xc9b8a6, suit: 0x3a3a40, vest: 0x1b1b1f, head: [0.33, 0.3, 0.3], neck: 0.03, shades: true,
    eyes: [[-0.1, 0.06, 0.07], [0.1, 0.06, 0.07]], mouth: 0.14, hat: '', tie: 0xc8102e },
  // Sharky: the loan shark, blue-grey with a huge toothy grin, a fin and a top hat
  shark: { skin: 0x7f98ab, suit: 0x1a1a1a, vest: 0x6b0f1a, head: [0.4, 0.27, 0.3], neck: 0.02, fin: true,
    eyes: [[-0.2, 0.08, 0.045], [0.2, 0.08, 0.045]], mouth: 0.26, hat: 'top', tie: 0xd23a3a },
  // Sharky's goon: a wide slab in a black suit and shades, tiny head
  goon: { skin: 0x6a5646, suit: 0x111114, vest: 0x111114, head: [0.24, 0.2, 0.22], neck: 0.0, shades: true,
    eyes: [[-0.07, 0.04, 0.05], [0.07, 0.04, 0.05]], mouth: 0.08, hat: '', tie: 0x111114 },
  duchess: { skin: 0xf2a3b8, suit: 0x5a1f4a, vest: 0x5a1f4a, head: [0.38, 0.24, 0.28], neck: 0.03,
    eyes: [[-0.09, 0.05, 0.035], [0.09, 0.05, 0.035]], mouth: 0.12, hat: 'beehive', tie: 0xffffff, pearls: true },
};

export function buildDealer(who = 'gary') {
  const L = LOOKS[who] || LOOKS.gary;
  const g = new THREE.Group();
  const skin = std(L.skin, 0.6), suit = std(L.suit, 0.7), vest = std(L.vest, 0.6);
  const white = std(0xffffff, 0.25), black = std(0x0a0a0a, 0.3), lip = std(0x3a0d12, 0.6);

  // Body: a wobbly pear in a suit, little arms
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), suit);
  body.scale.set(1, 1.25, 0.8);
  body.position.y = 0.26;
  g.add(body);
  const front = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16, Math.PI * 0.35, Math.PI * 0.3), vest);
  front.scale.set(1.02, 1.26, 0.82);
  front.position.y = 0.26;
  g.add(front);
  const tie = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.06, 4), std(L.tie, 0.4));
  tie.rotation.set(Math.PI / 2, 0, Math.PI / 4);
  const tie2 = tie.clone(); tie2.rotation.z += Math.PI;
  tie.position.set(-0.035, 0.47, 0.15); tie2.position.set(0.035, 0.47, 0.15);
  tie.rotation.y = Math.PI / 2; tie2.rotation.y = -Math.PI / 2;
  g.add(tie, tie2);
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(0.17 * s, 0.4, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.2, 4, 10), suit);
    arm.position.y = -0.12;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), skin);
    hand.position.y = -0.25;
    pivot.add(arm, hand);
    pivot.rotation.z = 0.35 * s;
    g.add(pivot);
    arms.push(pivot);
  }
  // Neck (Vlad's goes on forever) and the head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, L.neck + 0.06, 12), skin);
  neck.position.y = 0.53 + L.neck / 2;
  g.add(neck);
  const head = new THREE.Group();
  head.position.y = 0.56 + L.neck + L.head[1] * 0.85;
  g.add(head);
  const skull = new THREE.Mesh(L.box ? new THREE.BoxGeometry(1, 1, 1, 2, 2, 2) : new THREE.SphereGeometry(1, 32, 24), skin);
  skull.scale.set(L.head[0], L.head[1], L.head[2]);
  if (L.box) { skull.scale.multiplyScalar(1.6); skull.rotation.z = 0.06; }
  head.add(skull);
  const front0 = L.box ? L.head[2] * 0.8 : L.head[2];
  // Googly eyes: a white ball with a black pupil that rolls around
  const eyes = L.eyes.map(([x, y, r]) => {
    const e = new THREE.Group();
    const z = Math.sqrt(Math.max(0, 1 - (x / L.head[0]) ** 2 - (y / L.head[1]) ** 2)) * front0 * (L.box ? 1 : 0.92);
    e.position.set(x, y, L.box ? front0 + 0.005 : z);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), white);
    ball.scale.z = 0.6;
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.45, 14, 10), black);
    pupil.position.z = r * 0.45;
    e.add(ball, pupil);
    head.add(e);
    return { e, pupil, r, at: new THREE.Vector2(), to: new THREE.Vector2(), next: 0 };
  });
  // The mouth: a dark slot that opens when they talk
  const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, L.mouth, 4, 10), lip);
  mouth.rotation.z = Math.PI / 2;
  mouth.position.set(0, -L.head[1] * 0.45, (L.box ? front0 + 0.01 : front0 * 0.86));
  head.add(mouth);
  const teeth = new THREE.Mesh(new THREE.BoxGeometry(L.mouth * 0.7, 0.012, 0.01), white);
  teeth.position.set(0, mouth.position.y + 0.012, mouth.position.z + 0.012);
  head.add(teeth);
  if (L.stache) {
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.07, 4, 8), black);
      st.position.set(0.045 * s, mouth.position.y + 0.035, mouth.position.z + 0.01);
      st.rotation.z = Math.PI / 2 + 0.35 * s;
      head.add(st);
    }
  }
  // Hats and hair
  if (L.hat === 'visor') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(L.head[0] * 0.92, 0.015, 8, 30), std(0x1d5c2a));
    band.rotation.x = Math.PI / 2;
    band.position.y = L.head[1] * 0.45;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.008, 24, 1, false, -Math.PI / 2 - 0.9, 1.8), std(0x2ea84a, 0.3, { transparent: true, opacity: 0.85 }));
    brim.position.set(0, L.head[1] * 0.45, L.head[2] * 0.75);
    head.add(band, brim);
  } else if (L.hat === 'top') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.015, 24), black);
    brim.position.y = L.head[1] * 0.9;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.26, 24), black);
    crown.position.y = L.head[1] * 0.9 + 0.13;
    crown.rotation.z = 0.12;
    head.add(brim, crown);
  } else if (L.hat === 'antenna') {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8), black);
    rod.position.set(0.05, L.head[1] * 0.85 + 0.08, 0);
    rod.rotation.z = -0.3;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff3b3b }));
    bulb.position.set(0.075, L.head[1] * 0.85 + 0.16, 0);
    head.add(rod, bulb);
    head.userData.bulb = bulb;
  } else if (L.hat === 'beehive') {
    const hive = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), std(0xffd35a, 0.8));
    hive.scale.set(0.9, 1.6, 0.9);
    hive.position.y = L.head[1] * 0.75 + 0.18;
    head.add(hive);
  }
  if (L.shades) {   // dark lenses over the eyes and a bar across
    for (const [x, y] of L.eyes.map(e => [e[0], e[1]])) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 20).rotateX(Math.PI / 2), black);
      lens.position.set(x, y, L.head[2] * 0.97);
      head.add(lens);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.015, 0.015), black);
    bar.position.set(0, L.eyes[0][1] + 0.03, L.head[2] * 0.98);
    head.add(bar);
  }
  if (L.fin) {   // a dorsal fin on top of the head, under the hat brim
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 3), skin);
    fin.scale.z = 0.3;
    fin.position.set(0, L.head[1] * 0.75, -L.head[2] * 0.55);
    fin.rotation.x = -0.5;
    head.add(fin);
  }
  if (L.pearls) {
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * (0.15 + 0.7 * (i / 10));
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), white);
      p.position.set(Math.cos(a) * 0.12 * -1, 0.5 - Math.sin(a) * 0.04, Math.sin(a) * 0.1 + 0.05);
      g.add(p);
    }
  }

  // ---- Motion ----
  const st = { mood: '', until: 0, t: 0 };
  const red = new THREE.Color(0xff2a2a), baseSkin = new THREE.Color(L.skin);
  function react(mood = 'talk') {
    st.mood = mood;
    st.until = st.t + (mood === 'talk' ? 1.4 : mood === 'clap' ? 5 : 1.8);
  }
  function update(t, dt) {
    st.t = t;
    const active = t < st.until ? st.mood : '';
    // Idle: a slow bob and sway, like he's judging you to music
    g.position.y = Math.sin(t * 2.1) * 0.008;
    head.rotation.z = Math.sin(t * 0.9) * 0.08;
    head.rotation.x = Math.sin(t * 0.7) * 0.05;
    body.scale.y = 1.25 + Math.sin(t * 2.1) * 0.015;
    arms[0].rotation.x = arms[1].rotation.x = 0;
    arms[0].rotation.z = -0.35 - Math.sin(t * 1.3) * 0.05;
    arms[1].rotation.z = 0.35 + Math.sin(t * 1.1) * 0.05;
    // The mouth flaps while talking or laughing
    const open = active === 'talk' ? Math.abs(Math.sin(t * 14)) : active === 'laugh' ? 0.6 + Math.abs(Math.sin(t * 22)) * 0.6 : active === 'shock' ? 1.3 : active === 'mad' ? 0.3 + Math.abs(Math.sin(t * 30)) * 0.3 : 0.1;
    mouth.scale.set(1, 1 + open * 2.2, 1);
    if (active === 'laugh') {
      head.rotation.x = -0.25 + Math.sin(t * 20) * 0.12;
      g.position.y += Math.abs(Math.sin(t * 20)) * 0.02;
      arms[0].rotation.z = -1.1 - Math.sin(t * 20) * 0.2;   // clutching his belly
      arms[1].rotation.z = 1.1 + Math.sin(t * 20) * 0.2;
    } else if (active === 'shock') {
      head.rotation.x = -0.2;
      arms[0].rotation.z = -2.4; arms[1].rotation.z = 2.4;   // hands up
    } else if (active === 'clap') {   // a slow, sarcastic clap
      const c = Math.max(0, Math.sin(t * 5));
      arms[0].rotation.set(-1.25, 0, -0.15 - c * 0.45);
      arms[1].rotation.set(-1.25, 0, 0.15 + c * 0.45);
      head.rotation.x = 0.1;
    } else if (active === 'mad') {
      head.rotation.z = Math.sin(t * 40) * 0.08;
      arms[0].rotation.z = -1.6 + Math.sin(t * 25) * 0.4;
      arms[1].rotation.z = 1.6 - Math.sin(t * 25) * 0.4;
    }
    skull.material.color.copy(baseSkin).lerp(red, active === 'mad' ? 0.45 : 0);
    // Googly eyes: each pupil wanders on its own, and they go huge when he's shocked
    for (const e of eyes) {
      if (t > e.next) { e.to.set((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.2); e.next = t + 0.4 + Math.random() * 1.6; }
      e.at.lerp(e.to, Math.min(1, dt * 12));
      e.pupil.position.set(e.at.x * e.r * 0.4, e.at.y * e.r * 0.4, e.r * 0.45);
      e.e.scale.setScalar(active === 'shock' ? 1.35 : 1);
    }
    if (head.userData.bulb) head.userData.bulb.visible = Math.floor(t * 3) % 2 === 0;
  }
  return { group: g, update, react };
}

export async function mountDealer(container, { who = 'gary' } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  container.textContent = '';
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff4e0, 0x2a1a3a, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(1, 2, 2.5);
  scene.add(key);
  const d = buildDealer(who);
  scene.add(d.group);
  // A bust: head and shoulders
  const box = new THREE.Box3().setFromObject(d.group);
  const top = box.max.y;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
  camera.position.set(0, top - 0.32, 2.3);
  camera.lookAt(0, top - 0.36, 0);
  let raf = 0, dead = false, last = performance.now(), w = 0, h = 0;
  function frame(now) {
    raf = 0;
    if (dead) return;
    raf = requestAnimationFrame(frame);
    if (now - last < 30) return;   // about 30 frames a second is plenty for a dealer
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const cw = container.clientWidth || 1, ch = container.clientHeight || 1;
    if (cw !== w || ch !== h) { w = cw; h = ch; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    d.update(now / 1000, dt);
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);
  return {
    react: d.react,
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
