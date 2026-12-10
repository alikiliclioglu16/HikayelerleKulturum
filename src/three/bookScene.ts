import * as THREE from 'three';
import { guardContext } from './glGuard';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Tweens, ease } from './tween';
import { loadActor, loadGltf, play, type Actor } from '../home3d/actors';
import type { PageModel, TableModel } from '../types';
import { ReaderCinema, type Pose } from './readerCinema';
import { PROPS, HELD } from './props';
import { mangalaProp } from './mangala';
import { clockTower } from '../art/kit';
import { Performer, type State } from './performer';
import { POSES } from './acts';
import { Stage, type StageActor } from './stage';
import type { ActResult, Beat } from './acts';
import { PropActor } from './propActor';
import { ToyPerformer } from './toy';
import { Rain } from './rain';
import { PageText, pageLogo, type PageTextSpec } from './pageText';
import { Sparkles } from '../home3d/sparkles';
import { Party } from './party';
import { LIFE_BY_AMBIENCE, Life, type LifeKind } from './life';
import type { PageData } from '../types';
import { WallCarpet, type CarpetDesign } from '../home3d/carpet';
import type { BuiltLayer } from '../art/scenes';
import { iznikTile } from '../art/kit';
import { Pen, rng } from '../art/pen';

const PAGE_W = 1;
const PAGE_D = 1.36;
const COVER_T = 0.022;
const PAGE_T = 0.045;
const PAGE_TOP = COVER_T + PAGE_T;
/**
 * The story text printed flat on the left page: its width, its depth on the page and where its front edge is.
 * The camera looks low across the book, so print lying on the page looks squashed; the letters are therefore
 * printed STRETCH times taller (front to back) than they are wide, and seen from the camera they look their own shape.
 */
const CARD_W = 0.96;
const CARD_H = 1.14;
const CARD_Z = 0.5;
const CARD_YAW = 0;
const STRETCH = 1.35;
const FLAT = -Math.PI / 2;
/**
 * The far rows of print look smaller than the near ones, so the print is spread unevenly over the page: of its depth
 * t (0 at the front edge, 1 at the back), the share of the printed sheet below it is printShare(t); rows near the back
 * get more room. `printDepth` turns it back.
 */
const FAR = 0.4;
const printShare = (t: number) => (t - (FAR / 2) * t * t) / (1 - FAR / 2);
const printDepth = (s: number) => (1 - Math.sqrt(1 - 2 * FAR * s * (1 - FAR / 2))) / FAR;

/** Camera shots: from high above, the closed book, the whole open book, and close on the pop-up. */
export type ShotKind = 'overhead' | 'cover' | 'wide' | 'close' | 'zoom';

/** Things that always stand on the reading table, around the book: culture objects from the home shelf. */
const C = (id: string) => `/models/culture/${id}.glb`;
const DESK_DECOR: TableModel[] = [
  { src: C('ebru'), word: 'ebru', x: -3.3, z: -1.35, h: 0.36, rotY: 15 },
  { src: C('nazar'), word: 'nazar boncuğu', x: -1.5, z: 0.95, h: 0.28, rotY: 25 },
  { src: C('lokum'), word: 'lokum', x: -1.95, z: 1.0, h: 0.17, rotY: -10 },
  { src: C('cini'), word: 'çini', x: -1.1, z: -1.35, h: 0.34, rotY: 8 },
  { src: C('lale'), word: 'lale', x: 2.15, z: -0.3, h: 0.4 },
  { src: C('mangala'), word: 'mangala', x: -2.5, z: 0.4, h: 0.12, w: 0.5, rotY: -6 },
  { src: C('baglama'), word: 'bağlama', x: 3.0, z: -0.35, h: 0.5, rotY: -30 },
  // more of them close around the book, so the table looks lived in
  { src: C('galata'), word: 'Galata Kulesi', x: -1.85, z: -1.35, h: 0.44, rotY: 12 },
  { src: C('karagoz'), word: 'Karagöz', x: -0.35, z: -1.4, h: 0.36, rotY: 4 },
  { src: C('kiz-kulesi'), word: 'Kız Kulesi', x: 3.0, z: -1.35, h: 0.34, rotY: -12 },
  { src: C('davul'), word: 'davul', x: 1.75, z: -1.25, h: 0.24, rotY: 20 },
  { src: C('balon'), word: 'balon', x: -3.3, z: 0.45, h: 0.34, rotY: 0 },
  { src: C('peri-bacasi'), word: 'peri bacası', x: 1.7, z: 0.5, h: 0.36, rotY: -15 },
  { src: C('bayrak'), word: 'bayrak', x: -2.6, z: -1.35, h: 0.42, rotY: 30 },
];

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LayerObj {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  built: BuiltLayer;
  upright: number;
  width: number;
  height: number;
  /** The ground printed on the page in front of a full-page backdrop. */
  floor?: THREE.Mesh;
}

interface ModelObj {
  actor: Actor;
  fx: THREE.Group;
  spec: PageModel;
  word?: string;
  animated: boolean;
  phase: number;
  born: number;
  walk: { to: THREE.Vector3; from: THREE.Vector3; speed: number; patrol: boolean } | null;
  visible: boolean;
  /** Tail wagging until this clock time (an animal told to wag), with the tail bones and their rest turn. */
  wagUntil?: number;
  tail?: { bone: THREE.Object3D; rest: THREE.Quaternion }[];
}

interface PropObj {
  object: THREE.Object3D;
  /** The model inside `object`, which spins and squashes when touched. */
  inner: THREE.Object3D;
  word: string;
  anchor: THREE.Vector3;
  /** The culture object's id (its file name), for its own sound. */
  id: string;
  busy?: boolean;
}

export interface PickResult {
  word: string;
  x: number;
  y: number;
}

function canvasTexture(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

function woodCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9B5E36';
  g.fillRect(0, 0, 512, 512);
  const r = rng(5);
  // grain lines use whole sine periods so the texture tiles without seams
  for (let i = 0; i < 70; i++) {
    const y0 = r() * 512;
    const k = 1 + Math.floor(r() * 3);
    const amp = 2 + r() * 5;
    const ph = r() * Math.PI * 2;
    g.strokeStyle = r() > 0.5 ? 'rgba(70,35,15,0.18)' : 'rgba(255,220,180,0.10)';
    g.lineWidth = 1 + r() * 5;
    for (const dy of [-512, 0, 512]) {
      g.beginPath();
      for (let x = 0; x <= 512; x += 8) {
        const y = y0 + dy + Math.sin((x / 512) * Math.PI * 2 * k + ph) * amp;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  return c;
}

/** What is printed on the left page: the page title and the page number (and the logo in the corner). */
export interface LeftPageDeco {
  title: string;
  sub: string;
}

const logo = pageLogo;

function pageCanvas(side: 'left' | 'right', target?: HTMLCanvasElement, deco?: LeftPageDeco, ornament = false): HTMLCanvasElement {
  const c = target ?? document.createElement('canvas');
  // drawn at twice the size so the small print stays sharp; the layout below is in 512-wide units
  const W = 512;
  const H = Math.round(512 * PAGE_D);
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d')!;
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.fillStyle = '#FFFBF2';
  g.fillRect(0, 0, W, H);
  // gutter shadow near the spine
  const grad = side === 'left' ? g.createLinearGradient(W, 0, W - 90, 0) : g.createLinearGradient(0, 0, 90, 0);
  grad.addColorStop(0, 'rgba(120,90,60,0.28)');
  grad.addColorStop(1, 'rgba(120,90,60,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // thin border
  g.strokeStyle = 'rgba(28,63,140,0.35)';
  g.lineWidth = 3;
  g.strokeRect(26, 26, W - 52, H - 52);
  if (ornament) {
    // in the front corner of the page, under the printed story: the Houston Education Attaché's logo, drawn taller
    // than it is so that, seen low across the page, it looks its own shape; and a band of dots near the page's edge
    const img = logo();
    if (img.complete && img.naturalWidth) {
      const lh = H * 0.13;
      const lw = (img.naturalWidth / img.naturalHeight) * (lh / 1.5);
      g.drawImage(img, 44, H - 44 - lh, lw, lh);
    }
    g.save();
    g.globalAlpha = 0.5;
    g.fillStyle = '#1C3F8C';
    for (let x = 150; x < W - 44; x += 22) {
      g.beginPath();
      g.arc(x, H - 44, 3.4, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  if (deco) {
    const cx = W / 2 - 8;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#D2372C';
    let size = 38;
    g.font = `600 ${size}px "DynaPuff", system-ui`;
    while (g.measureText(deco.title).width > W - 110 && size > 24) {
      size -= 2;
      g.font = `600 ${size}px "DynaPuff", system-ui`;
    }
    g.fillText(deco.title, cx, 96);
    g.fillStyle = '#4A5675';
    g.font = '22px "Andika", system-ui';
    g.fillText(deco.sub, cx, 134);
    // the Houston Education Attaché's logo in the bottom right corner
    const img = logo();
    const lh = 120;
    const lw = img.naturalWidth ? (img.naturalWidth / img.naturalHeight) * lh : 93;
    const ly = H - 26 - 16 - lh;
    if (img.complete && img.naturalWidth) g.drawImage(img, W - 26 - 22 - lw, ly, lw, lh);
  }
  return c;
}

function tileCanvas(): HTMLCanvasElement {
  const pen = new Pen(256, 1);
  iznikTile(pen, 0, 0, 1000, 1);
  return pen.canvas;
}

/**
 * A flat cut-out standing up (a door leaf painted on paper): `w` wide, its height from the picture; its hinge, the
 * left edge, is the origin, so turning it opens it like a door.
 */
function picturePanel(tex: THREE.Texture, w: number, opt: { pivot?: 'left' | 'bottom' | 'center'; unlit?: boolean; stick?: boolean; sy?: number } = {}) {
  const img = tex.image as { width: number; height: number };
  const h = ((w * img.height) / img.width) * (opt.sy ?? 1);
  const geo = new THREE.PlaneGeometry(w, h);
  geo.translate(opt.pivot === 'bottom' || opt.pivot === 'center' ? 0 : w / 2, opt.pivot === 'center' ? 0 : h / 2, 0);
  const mat = opt.unlit
    ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide })
    : new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = !opt.unlit;
  const g = new THREE.Group();
  g.add(m);
  if (opt.stick) {
    // the puppet's stick, from its middle down and a little behind it
    const len = h * 0.85;
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, len, 6), new THREE.MeshStandardMaterial({ color: '#7A5230', roughness: 0.7 }));
    st.position.set(opt.pivot === 'bottom' ? 0 : w / 2, h * 0.5 - len / 2, -0.006);
    st.castShadow = true;
    g.add(st);
  }
  return g;
}

/**
 * A speech bubble in the air (a greeting in a child's own language): a rounded white cloud with a coloured
 * edge and a little tail, always facing the camera. `h` is its height in page widths.
 */
function speechBubble(label: string, color: string, h: number, tail = false, right = false) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = '600 64px "DynaPuff", system-ui';
  g.font = font;
  const tw = g.measureText(label).width;
  const pad = 40;
  c.width = Math.ceil(tw + pad * 2 + 12);
  c.height = 150;
  g.font = font;
  const w = c.width - 12;
  const bh = 112;
  g.fillStyle = 'rgba(30,40,70,0.18)';
  g.beginPath();
  g.roundRect(10, 10, w, bh, 52);
  g.fill();
  g.fillStyle = '#FFFFFF';
  g.strokeStyle = color;
  g.lineWidth = 7;
  g.beginPath();
  g.roundRect(4, 4, w, bh, 52);
  // the tail: near the left end, or near the right end for someone standing on the right of the page
  const [t0, tip, t1] = right ? [0.58, 0.76, 0.7] : [0.3, 0.24, 0.42];
  g.moveTo(w * t0, bh);
  g.lineTo(w * tip, bh + 32);
  g.lineTo(w * t1, bh);
  g.fill();
  g.stroke();
  g.fillStyle = '#FFFFFF';
  g.fillRect(w * t0 + 4, bh - 4, w * (t1 - t0) - 8, 10);
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 4 + w / 2, 4 + bh / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  // after the sparkles and confetti (9), so the words are never covered by them
  sprite.renderOrder = 10;
  const aspect = c.width / c.height;
  sprite.scale.set(h * aspect, h, 1);
  // the tip of the tail sits on the bubble's place (just over the speaker's head), so it points at the one talking
  if (tail) sprite.center.set((w * tip) / c.width, 1 - (bh + 32) / c.height);
  else sprite.position.y = h / 2;
  const grp = new THREE.Group();
  grp.add(sprite);
  return grp;
}

/**
 * Words written by a child's hand on a picture (a see-through layer of w × d page widths): crayon-like letters
 * at the bottom right corner, e.g. the date under a drawing.
 */
function crayonWriting(label: string, color: string, w: number, d: number) {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = Math.round((1200 * d) / w);
  const g = c.getContext('2d')!;
  const size = Math.round(c.height * 0.1);
  g.font = `600 ${size}px "DynaPuff", system-ui`;
  g.textAlign = 'right';
  g.textBaseline = 'alphabetic';
  const x = c.width * 0.95;
  const y = c.height * 0.93;
  g.fillStyle = color;
  // a few slightly shifted strokes, like a crayon going over the letters twice
  g.globalAlpha = 0.55;
  for (const [dx, dy] of [[0, 0], [2, -1], [-1, 2], [1, 1]]) g.fillText(label, x + dx, y + dy);
  g.globalAlpha = 1;
  // the paper's grain shows through the wax
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(0,0,0,${0.25 + Math.random() * 0.5})`;
    g.fillRect(x - size * 6 + Math.random() * size * 6.2, y - size * 1.1 + Math.random() * size * 1.4, 1 + Math.random() * 2.5, 1 + Math.random() * 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return pictureSheet(tex, w, d, false, true);
}

/** A flag waving: the cloth's points move in a travelling wave that grows away from the pole (left edge). */
function waveCloth(root: THREE.Object3D, t: number, ph: number) {
  root.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    let base = m.userData.waveBase as { pos: Float32Array; min: number; span: number; amp: number } | undefined;
    if (!base) {
      // own copy of the shape (the loaded model is shared between pages)
      m.geometry = m.geometry.clone();
      const pos = m.geometry.attributes.position.array as Float32Array;
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox!;
      base = { pos: Float32Array.from(pos), min: bb.min.x, span: Math.max(1e-6, bb.max.x - bb.min.x), amp: (bb.max.x - bb.min.x) * 0.06 };
      m.userData.waveBase = base;
    }
    const attr = m.geometry.attributes.position as THREE.BufferAttribute;
    const p = attr.array as Float32Array;
    for (let i = 0; i < p.length; i += 3) {
      const d = (base.pos[i] - base.min) / base.span;
      p[i + 2] = base.pos[i + 2] + Math.sin(d * 7.5 - t * 4.2 + ph) * base.amp * d;
      p[i + 1] = base.pos[i + 1] + Math.sin(d * 5 - t * 3.1 + ph) * base.amp * 0.25 * d;
    }
    attr.needsUpdate = true;
  });
}

/** A set piece built in code, wrapped like a loaded model. */
function procActor(name: string): Actor {
  return procActorFrom(PROPS[name]?.() ?? HELD[name]?.() ?? mangalaProp(name) ?? new THREE.Group());
}

const textures = new Map<string, Promise<THREE.Texture>>();
/** A picture for a sheet or a decal, loaded once. */
function loadPicture(url: string) {
  let p = textures.get(url);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(url).then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    });
    textures.set(url, p);
  }
  return p;
}

/** A flat picture lying face up (w wide, d deep): an ebru pattern on the water of the tekne, or on paper. */
function pictureSheet(tex: THREE.Texture, w: number, d: number, wet = false, layer = false) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    // a little of the picture's own light keeps its colours clear when the sheet stands in shade; a layer is a
    // see-through picture over another one (only what is drawn on it shows)
    new THREE.MeshStandardMaterial({ map: tex, emissive: '#FFFFFF', emissiveMap: tex, emissiveIntensity: 0.35, roughness: wet ? 0.22 : 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: layer ? -4 : -2, transparent: layer, alphaTest: layer ? 0.04 : 0 }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.0006;
  m.receiveShadow = true;
  const g = new THREE.Group();
  g.add(m);
  return g;
}

function procActorFrom(obj: THREE.Object3D): Actor {
  const root = new THREE.Group();
  root.add(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const hit = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
  hit.scale.set(Math.max(0.02, size.x), Math.max(0.02, size.y), Math.max(0.02, size.z));
  hit.position.y = size.y / 2;
  root.add(hit);
  return { root, mixer: new THREE.AnimationMixer(root), actions: {}, current: null, hit, height: size.y };
}

export class BookScene {
  readonly renderer: THREE.WebGLRenderer;
  /** Stops the guard on the drawing surface (see glGuard) when the scene is closed. */
  private releaseContext: () => void;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
  private tweens = new Tweens();
  private raf = 0;
  private layers: LayerObj[] = [];
  private props: PropObj[] = [];
  private models: ModelObj[] = [];
  /** Magic things of the page that take part in the story (models with an `id`). */
  private things = new Map<string, PropActor>();
  private sparkles = new Sparkles(480);
  /** Confetti, hearts, music notes and steam (see party.ts). */
  private party = new Party();
  /** Rain from a magic cloud. */
  private rain = new Rain();
  /** Butterflies, birds, fireflies, dust in the sun: the page's little lives (see life.ts). */
  private life = new Life();
  /** Where the last thing left a character's hands (or a magic thing vanished), so the next one taken flies from there. */
  private lastRelease: { at: THREE.Vector3; time: number; word: string } | null = null;
  /** Something a character has just taken, waiting (hidden) for the other one to let go of it. */
  private pendingTake: { obj: THREE.Object3D; until: number; word: string } | null = null;
  /** True while the play is jumped to a moment (no flights then). */
  private seeking = false;
  private tableObjs: THREE.Object3D[] = [];
  private tableSession = 0;
  private cinema!: ReaderCinema;
  private clock = 0;
  /** Called after every rendered frame (for example to keep text in place while the camera drifts). */
  onFrame: (() => void) | null = null;
  private modelSession = 0;
  private lastTick = 0;
  private leftGroup = new THREE.Group();
  private turnGroup = new THREE.Group();
  private coverMat!: THREE.MeshLambertMaterial;
  private leftCanvas = document.createElement('canvas');
  /** The story text on a pop-up card standing on the left page (wide screens). */
  private pageText = new PageText(512, Math.round((512 * CARD_H) / CARD_W / STRETCH));
  private textSpec: PageTextSpec | null = null;
  private textNow = -1;
  private textFlash = new Set<number>();
  private flashTimer = 0;
  private cardCanvas = document.createElement('canvas');
  private cardTex!: THREE.CanvasTexture;
  private cardPivot = new THREE.Group();
  private cardBase = new THREE.Group();
  private cardYaw = CARD_YAW;
  private cardMesh!: THREE.Mesh;
  private cardUp = false;
  private cardSession = 0;
  /** The page's pop-up is standing (not folding, turning or opening). */
  private pageShown = false;
  /** The text is read from the card on the left page: the close shot frames both pages. */
  textOnPage = false;
  private leftTex!: THREE.CanvasTexture;
  private raycaster = new THREE.Raycaster();
  private ro: ResizeObserver;
  private regions: { close: Region; wide: Region } = { close: { x: 0, y: 0, w: 1, h: 1 }, wide: { x: 0, y: 0, w: 1, h: 1 } };
  private shotKind: ShotKind = 'close';
  private performers = new Map<string, Performer | ToyPerformer>();
  /** A story sound to play in `delay` seconds (see sfx.scene); `seconds` is how long rain lasts. */
  onSound: ((kind: string, delay: number, seconds?: number) => void) | null = null;
  /** The book's characters move as whole toys (hop, turn, lean) instead of bending (book.json → toyCast). */
  toyCast = false;
  private castBase = new Map<string, THREE.Vector3>();
  private castSession = 0;
  private spots: Record<string, [number, number, number]> = {};
  private focusWho: string | null = null;
  private frozen = false;
  /** A little scene shown on the tablet screen during a video call. */
  private screen: { scene: THREE.Scene; cam: THREE.PerspectiveCamera; rt: THREE.WebGLRenderTarget; used: boolean } | null = null;
  /** The page's play: characters acting in step with the narration. */
  stage: Stage | null = null;
  /** Loading progress of the page's characters (for a waiting message). */
  onCastProgress: ((loaded: number, total: number) => void) | null = null;
  private shotAz = 0;
  private shotCam = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
  private wall!: WallCarpet;
  private turnMesh!: THREE.Mesh;
  private turnBase!: Float32Array;
  private frameTimes: number[] = [];
  private lastFrame = 0;
  private quality = 2;
  private light!: THREE.DirectionalLight;
  reducedMotion = false;
  private disposed = false;
  onResize: (() => void) | null = null;

  constructor(readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' });
    this.releaseContext = guardContext(this.renderer.domElement);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'scene-canvas';
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(this.renderer.domElement);

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();
    const bg = new THREE.Color('#C9DCE8');
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg, 6, 14);

    this.buildWorld();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
  }

  /* ---------------- world ---------------- */

  private buildWorld() {
    const r = this.renderer;
    const hemi = new THREE.HemisphereLight('#FFF7EC', '#9C7A5E', 2.1);
    this.scene.add(hemi, this.sparkles.points, this.rain.points, this.party.group, this.life.group);
    this.party.floor = PAGE_TOP;
    const light = new THREE.DirectionalLight('#FFF1DC', 1.9);
    light.position.set(-2.2, 4.2, 2.6);
    light.target.position.set(0.3, 0, 0);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    const sc = light.shadow.camera;
    sc.left = -2.2;
    sc.right = 2.2;
    sc.top = 2;
    sc.bottom = -2;
    sc.near = 1;
    sc.far = 10;
    light.shadow.bias = -0.0008;
    light.shadow.radius = 4;
    this.light = light;
    this.scene.add(light, light.target);

    // a lacquered wooden table that catches the light
    const woodTex = canvasTexture(woodCanvas(), r);
    woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
    woodTex.repeat.set(4, 2.2);
    const desk = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 8),
      new THREE.MeshPhysicalMaterial({ map: woodTex, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.22 }),
    );
    desk.rotation.x = -Math.PI / 2;
    desk.position.z = 1.4;
    desk.receiveShadow = true;
    this.scene.add(desk);
    // the table edge and the room's wall behind it, with a carpet like the one on the home page
    const edgeMat = new THREE.MeshStandardMaterial({ color: '#5C351C', roughness: 0.5 });
    const tableEdge = new THREE.Mesh(new THREE.BoxGeometry(16, 0.08, 0.06), edgeMat);
    tableEdge.position.set(0, -0.04, -2.6);
    this.scene.add(tableEdge);
    const plaster = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 12),
      new THREE.MeshStandardMaterial({ color: '#2F6E70', roughness: 0.95 }),
    );
    plaster.position.set(0, 5.5, -3.4);
    this.scene.add(plaster);
    this.wall = new WallCarpet(-3.36, this.tweens, () => this.invalidate());
    this.wall.resize(-3.6, 3.6, 0.2, 3.4);
    this.scene.add(this.wall.group);

    // book
    const coverColor = new THREE.MeshLambertMaterial({ color: '#1C3F8C' });
    const edge = new THREE.MeshLambertMaterial({ color: '#EFE5D2' });
    const leftTex = canvasTexture(pageCanvas('left', this.leftCanvas), r);
    this.leftTex = leftTex;
    const rightTex = canvasTexture(pageCanvas('right'), r);
    // the printed page is lit a little from within, so the text reads clearly in every light
    const leftTop = new THREE.MeshLambertMaterial({ map: leftTex, emissive: '#ffffff', emissiveMap: leftTex, emissiveIntensity: 0.22 });
    const rightTop = new THREE.MeshLambertMaterial({ map: rightTex });

    const boardGeo = new THREE.BoxGeometry(PAGE_W + 0.05, COVER_T, PAGE_D + 0.08);
    const rightBoard = new THREE.Mesh(boardGeo, coverColor);
    rightBoard.position.set((PAGE_W + 0.05) / 2, COVER_T / 2, 0);
    rightBoard.receiveShadow = true;
    rightBoard.castShadow = true;
    this.scene.add(rightBoard);

    const blockGeo = new THREE.BoxGeometry(PAGE_W, PAGE_T, PAGE_D);
    const rightBlock = new THREE.Mesh(blockGeo, [edge, edge, rightTop, edge, edge, edge]);
    rightBlock.position.set(PAGE_W / 2, COVER_T + PAGE_T / 2, 0);
    rightBlock.receiveShadow = true;
    this.scene.add(rightBlock);

    // left half lives in a group hinged at the spine so the book can open
    this.coverMat = new THREE.MeshLambertMaterial({ color: '#1C3F8C' });
    this.leftGroup.position.set(0, PAGE_TOP, 0);
    const leftBoard = new THREE.Mesh(boardGeo, [coverColor, coverColor, coverColor, this.coverMat, coverColor, coverColor]);
    leftBoard.position.set(-(PAGE_W + 0.05) / 2, COVER_T / 2 - PAGE_TOP, 0);
    leftBoard.castShadow = true;
    leftBoard.receiveShadow = true;
    const leftBlock = new THREE.Mesh(blockGeo, [edge, edge, leftTop, edge, edge, edge]);
    leftBlock.position.set(-PAGE_W / 2, COVER_T + PAGE_T / 2 - PAGE_TOP, 0);
    leftBlock.receiveShadow = true;
    leftBlock.castShadow = true;
    this.leftGroup.add(leftBoard, leftBlock);
    this.scene.add(this.leftGroup);

    // the story text: printed on a transparent sheet lying on the left page (it fades in and out with the pages)
    this.cardCanvas.width = this.pageText.W * 2;
    this.cardCanvas.height = this.pageText.H * 2;
    const cardTex = canvasTexture(this.cardCanvas, r);
    this.cardTex = cardTex;
    const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H, 1, 32);
    cardGeo.translate(0, CARD_H / 2, 0);
    const uv = cardGeo.attributes.uv as THREE.BufferAttribute;
    const pos = cardGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, printShare(pos.getY(i) / CARD_H));
    const card = new THREE.Mesh(
      cardGeo,
      new THREE.MeshLambertMaterial({
        map: cardTex,
        emissive: '#ffffff',
        emissiveMap: cardTex,
        emissiveIntensity: 0.3,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    card.renderOrder = 1;
    this.cardMesh = card;
    this.cardPivot.add(card);
    this.cardPivot.rotation.x = FLAT;
    this.cardPivot.visible = false;
    const cardBase = this.cardBase;
    cardBase.position.set(-PAGE_W / 2, 0.002, CARD_Z);
    cardBase.rotation.y = CARD_YAW;
    cardBase.add(this.cardPivot);
    this.leftGroup.add(cardBase);

    // spine
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.06, COVER_T * 1.2, PAGE_D + 0.08), coverColor);
    spine.position.set(0, COVER_T * 0.6, 0);
    this.scene.add(spine);

    // the page that turns
    const turnGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_D, 28, 1);
    turnGeo.rotateX(-Math.PI / 2);
    turnGeo.translate(PAGE_W / 2, 0, 0);
    const turnMesh = new THREE.Mesh(turnGeo, new THREE.MeshLambertMaterial({ color: '#FFFBF2', side: THREE.DoubleSide }));
    turnMesh.castShadow = true;
    this.turnMesh = turnMesh;
    this.turnBase = Float32Array.from(turnGeo.attributes.position.array as Float32Array);
    this.turnGroup.add(turnMesh);
    this.turnGroup.position.set(0, PAGE_TOP + 0.003, 0);
    this.turnGroup.visible = false;
    this.scene.add(this.turnGroup);

    // warm light pool under the mosaic lamp on the table
    const spot = new THREE.SpotLight('#FFB872', 7, 5, 0.75, 0.85, 1.4);
    spot.position.set(-1.7, 1.2, -0.8);
    spot.target.position.set(-0.6, 0, 0.1);
    this.scene.add(spot, spot.target);

    this.cinema = new ReaderCinema(this.camera, light, hemi, this.scene);
    this.cinema.enabled = !this.reducedMotion;
    this.scene.add(this.cinema.group);
  }

  /** The carpet on the wall behind the table shows the book's design. */
  setWall(key: string, design: CarpetDesign) {
    this.wall.show(key, design, true);
  }

  private async loadDecor(spec: TableModel): Promise<THREE.Object3D | null> {
    return (await loadActor(spec.src, spec.h, spec.w)).root;
  }

  /** Objects on the table around the book: the room's own things plus the book's choice (`book.table`). */
  async setTable(list: TableModel[]) {
    const session = ++this.tableSession;
    for (const o of this.tableObjs) this.scene.remove(o);
    this.tableObjs = [];
    this.props = [];
    this.cinema.clearSteam();
    const r = this.renderer;
    const all = [...DESK_DECOR.filter((d) => !list.some((l) => l.word === d.word)), ...list];
    await Promise.all(
      all.map(async (spec) => {
        try {
          const obj = await this.loadDecor(spec);
          if (!obj || session !== this.tableSession || this.disposed) return;
          const g = new THREE.Group();
          g.position.set(spec.x, 0, spec.z);
          const inner = new THREE.Group();
          inner.add(obj);
          inner.rotation.y = THREE.MathUtils.degToRad(spec.rotY ?? 0);
          let lift = 0;
          if (spec.steam) {
            // a hot drink stands on an İznik tile coaster and steams
            const coaster = new THREE.Mesh(
              new THREE.BoxGeometry(spec.h * 1.5, 0.02, spec.h * 1.5),
              [0, 0, 1, 0, 0, 0].map((k) => (k ? new THREE.MeshLambertMaterial({ map: canvasTexture(tileCanvas(), r) }) : new THREE.MeshLambertMaterial({ color: '#E8EEF4' }))),
            );
            coaster.position.y = 0.01;
            coaster.castShadow = coaster.receiveShadow = true;
            g.add(coaster);
            lift = 0.02;
            this.cinema.addSteam(new THREE.Vector3(spec.x, spec.h * 0.92 + lift, spec.z));
          }
          inner.position.y = lift;
          g.add(inner);
          this.scene.add(g);
          this.tableObjs.push(g);
          const id = /\/([\w-]+)\.glb$/.exec(spec.src ?? '')?.[1] ?? spec.word ?? '';
          if (spec.word) this.props.push({ object: g, inner, word: spec.word, anchor: new THREE.Vector3(spec.x, spec.h + lift + 0.04, spec.z), id });
          this.invalidate();
        } catch (e) {
          console.warn('Masa nesnesi yüklenemedi', spec.src, e);
        }
      }),
    );
  }

  /** Calm mode: no camera drift or idle animation, shorter page animations. */
  setCalm(on: boolean) {
    this.reducedMotion = on || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.cinema.enabled = !this.reducedMotion;
    if (!this.cinema.enabled) this.cinema.reset();
    for (const p of this.performers.values()) p.calm = this.reducedMotion;
    for (const p of this.things.values()) p.calm = this.reducedMotion;
    this.invalidate();
  }

  /* ---------------- layout + camera shots ---------------- */

  /**
   * Screen areas for the shots (CSS pixels): `close` is where the pop-up should sit (beside the text card),
   * `wide` is the whole space between the top bar and the controls.
   */
  setLayout(close: Region, wide: Region) {
    this.regions = { close, wide };
    this.cinema.setView(this.size.w, this.size.h, this.renderer.getPixelRatio());
    this.cinema.setShot(this.computeShot(this.shotKind), 0);
    this.invalidate();
  }

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.cinema.setView(w, h, this.renderer.getPixelRatio());
    this.onResize?.();
    this.invalidate();
  }

  get size() {
    return { w: this.container.clientWidth, h: this.container.clientHeight };
  }

  /** Move the camera to a shot. `az` turns the camera around the book (degrees), so pages are seen from different sides. */
  shot(kind: ShotKind, ms = 1400, az?: number, arc = 0) {
    this.shotKind = kind;
    if (az !== undefined) this.shotAz = az;
    this.cinema.setShot(this.computeShot(kind), this.reducedMotion ? 0 : ms / 1000, arc);
    this.invalidate();
  }

  private computeShot(kind: ShotKind): Pose {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const cfg = {
      overhead: { min: V(-2.1, 0, -1.4), max: V(2.2, 0.3, 1.5), cy: 0, el: 82, az: -28, reg: this.regions.wide, lim: 0.98 },
      cover: { min: V(-0.05, 0, -0.75), max: V(1.1, 0.12, 0.75), cy: 0.05, el: 50, az: 18, reg: this.regions.wide, lim: 0.5 },
      wide: { min: V(-1.12, 0, -0.8), max: V(1.12, 0.4, 0.8), cy: 0.12, el: 52, az: this.shotAz * 0.5, reg: this.regions.wide, lim: 0.9 },
      // "Yakından bak": only the pop-up on the right page, close up
      zoom: { min: V(0.22, 0.04, -0.4), max: V(0.86, 0.56, 0.28), cy: 0.26, el: 15, az: this.shotAz * 0.6, reg: this.regions.wide, lim: 1.0 },
      close: this.textOnPage
        ? // both pages seen from low in front, like a stage: the text card on the left and the pop-up on the right stand
          // up facing the reader, so the words read clearly and the characters and the backdrop are seen whole
          { min: V(-0.98, 0, -0.58), max: V(1.0, 0.88, 0.5), cy: 0.4, el: 25, az: this.shotAz * 0.12, reg: this.regions.wide, lim: 0.99 }
        : { min: V(0.02, 0, -0.66), max: V(1.0, 0.86, 0.46), cy: 0.34, el: 21, az: this.shotAz, reg: this.regions.close, lim: 1.02 },
    }[kind];
    const center = cfg.min.clone().add(cfg.max).multiplyScalar(0.5);
    center.y = cfg.cy;
    let tighten = 1;
    const hp = kind === 'close' || kind === 'zoom' ? this.focusPoint() : null;
    if (hp) {
      // lean towards the character who acts or speaks (or the magic thing), keeping the others in the picture
      // with the text on the page the lean is small, so the whole book stays in the picture
      const k = this.textOnPage && kind === 'close' ? 0.14 : kind === 'zoom' ? 0.6 : 1;
      center.x += (hp.x - center.x) * 0.45 * k;
      center.z += (hp.z - center.z) * 0.35 * k;
      center.y += (hp.y * 0.85 - center.y) * 0.4 * k;
      tighten = this.textOnPage ? 1 : 0.8;
    }
    const el = THREE.MathUtils.degToRad(cfg.el);
    const az = THREE.MathUtils.degToRad(cfg.az);
    const dir = V(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const corners: THREE.Vector3[] = [];
    for (const x of [cfg.min.x, cfg.max.x]) for (const y of [cfg.min.y, cfg.max.y]) for (const z of [cfg.min.z, cfg.max.z]) corners.push(V(x, y, z));
    const cam = this.shotCam;
    cam.fov = this.camera.fov;
    cam.aspect = Math.max(10, cfg.reg.w) / Math.max(10, cfg.reg.h);
    cam.updateProjectionMatrix();
    let lo = 0.3;
    let hi = 40;
    const v = V(0, 0, 0);
    for (let i = 0; i < 26; i++) {
      const d = (lo + hi) / 2;
      cam.position.copy(center).addScaledVector(dir, d);
      cam.lookAt(center);
      cam.updateMatrixWorld();
      let ok = true;
      for (const c of corners) {
        v.copy(c).project(cam);
        if (Math.abs(v.x) > cfg.lim || Math.abs(v.y) > cfg.lim * 0.97 || v.z > 1) {
          ok = false;
          break;
        }
      }
      if (ok) hi = d;
      else lo = d;
    }
    const pos = center.clone().addScaledVector(dir, hi * tighten);
    if (kind === 'close' && this.textOnPage) {
      // the text card turns square to this camera's view, so its lines run straight across the screen
      this.cardYaw = Math.atan2(dir.x, dir.z);
    }
    return { pos, target: center, region: { ...cfg.reg } };
  }

  /** Pixels per world unit at distance 1 (for particles sized in world units). */
  private pxScale() {
    const cam = this.camera as THREE.PerspectiveCamera;
    return this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
  }

  toScreen(p: THREE.Vector3) {
    const { w, h } = this.size;
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
  }

  /* ---------------- rendering ---------------- */

  invalidate() {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private frame(now: number) {
    this.raf = 0;
    this.tweens.update(now);
    const raw = this.lastTick ? Math.min(0.25, (now - this.lastTick) / 1000) : 0.016;
    const dt = Math.min(0.05, raw);
    this.lastTick = now;
    this.clock += dt;
    let alive = false;
    // camera moves keep real time, so they end on time even when frames are slow
    if (!document.hidden && this.cinema.update(this.frozen ? 0 : raw)) alive = true;
    if (this.stage && this.stage.tick(this.frozen ? 0 : raw)) alive = true;
    if (!this.frozen && this.rain.update(dt)) {
      this.rain.setScale(this.pxScale());
      alive = true;
    }
    const yawGap = this.cardYaw - this.cardBase.rotation.y;
    if (Math.abs(yawGap) > 0.0005) {
      this.cardBase.rotation.y += this.cardUp ? yawGap * Math.min(1, raw * 3) : yawGap;
      alive = true;
    }
    if (this.pendingTake && this.clock > this.pendingTake.until) {
      // nobody handed it over: it pops in by itself
      const o = this.pendingTake.obj;
      this.pendingTake = null;
      this.popIn(o);
    }
    if (this.sparkles.update(this.frozen ? 0 : raw * 1000)) {
      const cam = this.camera as THREE.PerspectiveCamera;
      this.sparkles.setScale(this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))));
      alive = true;
    }
    if (!this.reducedMotion && this.party.update(this.frozen || !(this.stage?.playing ?? true) ? 0 : dt)) {
      const cam = this.camera as THREE.PerspectiveCamera;
      this.party.setScale(this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))));
      alive = true;
    }
    if (!this.reducedMotion && !this.frozen && this.stage && this.life.update(dt)) alive = true;
    if (!this.reducedMotion && this.models.length && !this.frozen) {
      this.updateModels(dt);
      alive = true;
    }
    if (this.screen?.used) {
      this.renderer.setRenderTarget(this.screen.rt);
      this.renderer.render(this.screen.scene, this.screen.cam);
      this.renderer.setRenderTarget(null);
    }
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
    if (this.tweens.active || alive) {
      if (this.lastFrame) this.trackPerf(now - this.lastFrame);
      this.lastFrame = now;
      this.invalidate();
    } else {
      this.lastFrame = 0;
      this.lastTick = 0;
    }
  }

  /**
   * A happy animal wags its tail: the bones named tail… swing from side to side about the world's up axis
   * (on top of the walking clip, if any), quickly and widest at the tip, then come back to rest.
   */
  private wagTail(m: ModelObj, t: number) {
    if (!m.tail) {
      m.tail = [];
      m.actor.root.traverse((n) => {
        if (/^tail(?!start)/i.test(n.name)) m.tail!.push({ bone: n, rest: n.quaternion.clone() });
      });
    }
    const left = m.wagUntil! - t;
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const fade = THREE.MathUtils.clamp(left / 0.4, 0, 1);
    m.tail.forEach(({ bone, rest }, i) => {
      if (!m.animated) bone.quaternion.copy(rest);
      if (left <= 0) return;
      // the up axis in the bone's own space, so the swing is side to side whatever way the bone points
      bone.parent!.getWorldQuaternion(q);
      const axis = up.clone().applyQuaternion(q.multiply(bone.quaternion).invert());
      bone.rotateOnAxis(axis.normalize(), Math.sin(t * 16 + i * 0.6) * (0.32 + i * 0.08) * fade);
    });
    if (left <= 0) m.wagUntil = undefined;
  }

  /**
   * The room darkens ("Oda karardı"): the whole picture is exposed darker, but what gives its own light (the lit
   * shadow screen, the coloured puppets on it: models marked unlit or glowing) keeps its brightness.
   */
  private roomDim = 1;
  private dimmers: PropActor[] = [];
  private updateDim() {
    let k = 1;
    for (const a of this.dimmers) k = Math.min(k, a.dimLevel);
    if (Math.abs(k - this.roomDim) < 0.002) return;
    this.roomDim = k;
    this.renderer.toneMappingExposure = 1.04 * k;
    for (const m of this.models) {
      if (!m.spec.unlit && !/Isigi$|Sonuk$/.test(m.spec.proc ?? '')) continue;
      m.actor.root.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (!mat || !(mat as THREE.Material & { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) return;
        const base = (mat.userData.baseColor ??= mat.color.clone()) as THREE.Color;
        mat.color.copy(base).multiplyScalar(1 / k);
      });
    }
    this.invalidate();
  }

  /** Idle life for the 3D models on the page: clips, walking, swaying trees, a wobbling pot. */
  private updateModels(dt: number) {
    const t = this.clock;
    this.updateDim();
    for (const m of this.models) {
      if (!m.visible) continue;
      if (m.animated) m.actor.mixer.update(dt);
      if (m.wagUntil !== undefined) this.wagTail(m, t);
      const r = m.actor.root;
      if (m.walk) {
        const d = m.walk.to.clone().sub(r.position);
        d.y = 0;
        const len = d.length();
        const step = m.walk.speed * dt;
        if (len <= step && m.walk.patrol) {
          // turn round and walk back
          const w = m.walk;
          [w.to, w.from] = [w.from, w.to];
        } else if (len <= step) {
          r.position.x = m.walk.to.x;
          r.position.z = m.walk.to.z;
          m.walk = null;
          const end = THREE.MathUtils.degToRad(m.spec.endRotY ?? m.spec.rotY ?? 0);
          const from = r.rotation.y;
          this.tweens.add(500, 0, 1, (k) => (r.rotation.y = from + (end - from) * k), ease.inOut);
          play(m.actor, m.spec.anim && m.spec.anim !== 'none' ? m.spec.anim : 'idle', 0.4);
        } else {
          r.position.addScaledVector(d.normalize(), step);
          r.rotation.y = Math.atan2(d.x, d.z);
        }
      }
      const ph = m.phase;
      const g = m.fx;
      switch (m.spec.fx) {
        case 'sway':
          g.rotation.z = Math.sin(t * 1.1 + ph) * 0.035 + Math.sin(t * 2.3 + ph) * 0.01;
          g.rotation.x = Math.sin(t * 0.9 + ph * 2) * 0.02;
          break;
        case 'swing':
          g.rotation.z = Math.sin(t * 1.6 + ph) * 0.08;
          break;
        case 'wobble': {
          // every few seconds a little shake, as if something inside moved
          const k = (t + ph) % 3.2;
          const amp = k < 0.7 ? Math.sin((k / 0.7) * Math.PI) : 0;
          g.rotation.z = Math.sin(t * 28) * 0.06 * amp;
          g.position.y = Math.abs(Math.sin(t * 14)) * 0.012 * amp;
          break;
        }
        case 'breathe':
          g.scale.set(1, 1 + Math.sin(t * 1.4 + ph) * 0.03, 1);
          break;
        case 'bob':
          g.position.y = (Math.sin(t * 1.5 + ph) * 0.5 + 0.5) * 0.03;
          g.rotation.z = Math.sin(t * 1.1 + ph) * 0.05;
          break;
        case 'spin':
          g.rotation.y += dt * 0.6;
          break;
        case 'glide': {
          // a gull on the wind: wide slow loops, banking into the turns, now and then a few wing beats
          const a = t * 0.45 + ph;
          // an ellipse seen from the front: it turns smoothly at both ends instead of flipping round
          g.position.set(Math.sin(a) * 0.09, Math.sin(a * 1.7) * 0.025, Math.cos(a) * 0.035);
          g.rotation.y = Math.atan2(Math.cos(a) * 0.09, -Math.sin(a) * 0.035);
          g.rotation.z = Math.sin(a) * 0.3;
          const k = (t + ph) % 4.5;
          const flap = k < 1.2 ? Math.sin(k * 14) * 0.6 : Math.sin(t * 1.3 + ph) * 0.06;
          const l = g.getObjectByName('wingL');
          const r = g.getObjectByName('wingR');
          if (l) l.rotation.z = -flap;
          if (r) r.rotation.z = flap;
          break;
        }
        case 'peck': {
          // a hen pecking: now and then a quick dip of the head, a little turn
          const k = (t + ph) % 2.6;
          g.rotation.x = k < 0.5 ? Math.sin((k / 0.5) * Math.PI) * 0.55 : 0;
          g.rotation.y = Math.sin(t * 0.4 + ph) * 0.6;
          break;
        }
        case 'rainfall':
          // rain falling: the streaks' tile slides down
          g.traverse((o) => {
            const map = ((o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)?.map;
            if (map) map.offset.y += dt * 1.9;
          });
          break;
        case 'flowX':
          // a stream flowing along
          g.traverse((o) => {
            const map = ((o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)?.map;
            if (map) map.offset.x -= dt * 0.35;
          });
          break;
        case 'scrollX':
          // the view from a moving train: the landscape strip slides by
          g.traverse((o) => {
            const map = ((o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)?.map;
            if (map) map.offset.x += dt * 0.045;
          });
          break;
        case 'wheel':
          // a water wheel turning slowly
          g.rotation.z -= dt * 0.7;
          break;
        case 'float':
          // something floating on small waves
          g.position.y = Math.sin(t * 1.6 + ph) * 0.006;
          g.rotation.z = Math.sin(t * 1.2 + ph) * 0.08;
          g.rotation.x = Math.sin(t * 0.9 + ph * 2) * 0.06;
          break;
        case 'wave':
          waveCloth(g, t, ph);
          break;
        case 'grow': {
          // a plant grows up out of the soil, then sways a little
          const k = Math.min(1, Math.max(0, (t - m.born - 0.4) / 3.5));
          const e = 1 - Math.pow(1 - k, 3);
          g.scale.set(0.35 + 0.65 * e, 0.08 + 0.92 * e, 0.35 + 0.65 * e);
          g.rotation.z = Math.sin(t * 1.3 + ph) * 0.03 * e;
          break;
        }
      }
    }
  }

  /** Lower the resolution and switch off shadows on slow devices. */
  private trackPerf(dt: number) {
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 24) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    if (avg > 40 && this.quality > 0) {
      this.quality--;
      if (this.quality === 1) this.renderer.setPixelRatio(1);
      if (this.quality === 0) {
        this.renderer.shadowMap.enabled = false;
        this.light.castShadow = false;
        this.scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (m) m.needsUpdate = true;
        });
      }
      this.resize();
    }
  }

  private wait(ms: number) {
    return this.tweens.add(ms, 0, 1, () => {}, ease.linear).then(() => undefined);
  }

  private dur(ms: number) {
    return this.reducedMotion ? 0 : ms;
  }

  /* ---------------- book animation ---------------- */

  /** Print the page title, the page number and the logo on the left page. */
  setLeftPage(deco: LeftPageDeco | null) {
    this.textSpec = null;
    void this.lowerCard(0);
    pageCanvas('left', this.leftCanvas, deco ?? undefined);
    this.leftTex.needsUpdate = true;
    this.invalidate();
    // the logo may still be loading: print the page again once it is there
    const img = logo();
    if (deco && !img.complete) img.addEventListener('load', () => this.setLeftPage(deco), { once: true });
  }

  /** Print the page's story text on the card that stands on the left page (title, text, page number, logo). */
  setPageText(spec: PageTextSpec) {
    const hadText = !!this.textSpec;
    this.textSpec = spec;
    this.textNow = -1;
    this.textFlash.clear();
    if (!hadText) {
      // the page under the card has only an ornament
      pageCanvas('left', this.leftCanvas, undefined, true);
      this.leftTex.needsUpdate = true;
      const lg = logo();
      if (!lg.complete)
        lg.addEventListener(
          'load',
          () => {
            if (!this.textSpec) return;
            pageCanvas('left', this.leftCanvas, undefined, true);
            this.leftTex.needsUpdate = true;
            this.invalidate();
          },
          { once: true },
        );
    }
    const g = this.cardCanvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    this.pageText.setText(g, spec);
    this.drawLeft();
    const img = logo();
    if (!img.complete) img.addEventListener('load', () => this.textSpec === spec && this.drawLeft(), { once: true });
    // fonts may arrive after the first print: set the text again with the right widths
    document.fonts?.ready.then(() => {
      if (this.textSpec !== spec) return;
      this.pageText.setText(this.cardCanvas.getContext('2d')!, spec);
      this.drawLeft();
    });
    if (this.pageShown && !this.cardUp) void this.raiseCard(0);
  }

  private get cardMat() {
    return this.cardMesh.material as THREE.MeshLambertMaterial;
  }

  /** The story text appears on the left page (fades in like fresh ink). */
  private raiseCard(delay: number) {
    this.cardSession++;
    this.cardUp = true;
    this.cardPivot.visible = true;
    const mat = this.cardMat;
    const p = this.tweens.add(this.dur(600), mat.opacity, 1, (v) => (mat.opacity = v), ease.out, this.dur(delay));
    this.invalidate();
    return p;
  }

  /** The story text fades from the left page (and is hidden once gone). */
  private lowerCard(ms: number) {
    const session = ++this.cardSession;
    const mat = this.cardMat;
    if (!this.cardUp) {
      mat.opacity = 0;
      this.cardPivot.visible = false;
      return Promise.resolve();
    }
    this.cardUp = false;
    const p = this.tweens.add(this.dur(ms), mat.opacity, 0, (v) => (mat.opacity = v), ease.in);
    this.invalidate();
    return p.then(() => {
      if (session === this.cardSession) this.cardPivot.visible = false;
      this.invalidate();
    });
  }

  /** Mark the word being read (word index, -1 for none). */
  highlightWord(wi: number) {
    if (wi === this.textNow || !this.textSpec) return;
    this.textNow = wi;
    this.drawLeft();
  }

  /**
   * The narrator has just read a word that names something in the pop-up: that thing gives a little jump and
   * sparkles, so the children see what the word means as they hear it.
   */
  pulseWord(lemma: string) {
    if (this.reducedMotion || this.seeking) return;
    const key = lemma.toLocaleLowerCase('tr');
    const v = new THREE.Vector3();
    let n = 0;
    for (const m of this.models) {
      const w = (m.spec.word ?? '').toLocaleLowerCase('tr');
      if (!w || w !== key || n >= 3) continue;
      const root = m.actor.root;
      if (!root.visible || !root.parent) continue;
      let hidden = false;
      root.traverseAncestors((a) => (hidden ||= !a.visible));
      if (hidden) continue;
      n++;
      const size = Math.min(0.12, this.sizeOf(root));
      this.sparkles.burst(root.getWorldPosition(v).add(new THREE.Vector3(0, size * 0.6, 0)), new THREE.Vector3(size, size, 0.03), 16, 0.9);
      if (m.spec.fx || m.spec.id) continue;
      const fx = m.fx;
      const y0 = fx.position.y;
      const s0 = fx.scale.x;
      void this.tweens.add(this.dur(560), 0, 1, (k) => {
        const j = Math.sin(Math.PI * k);
        fx.position.y = y0 + j * size * 0.35;
        fx.scale.setScalar(s0 * (1 + j * 0.12));
      }).then(() => {
        fx.position.y = y0;
        fx.scale.setScalar(s0);
      });
    }
    if (n) this.invalidate();
  }

  /** Light up words for a moment (after a tap on the word or on its thing in the pop-up). */
  flashWords(list: number[]) {
    if (!this.textSpec || !list.length) return;
    list.forEach((w) => this.textFlash.add(w));
    this.drawLeft();
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      this.textFlash.clear();
      if (this.textSpec) this.drawLeft();
    }, 1400);
  }

  private drawLeft() {
    const g = this.cardCanvas.getContext('2d')!;
    g.setTransform(2, 0, 0, 2, 0, 0);
    this.pageText.draw(g, this.textNow, this.textFlash);
    this.cardTex.needsUpdate = true;
    this.invalidate();
  }

  /** The word of the text card under a screen point, and where it is on the screen. */
  pickPageWord(clientX: number, clientY: number) {
    if (!this.textSpec || !this.cardUp) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.cardMesh, false)[0];
    if (!hit?.uv) return null;
    const px = hit.uv.x * this.pageText.W;
    const py = (1 - hit.uv.y) * this.pageText.H;
    const b = this.pageText.hit(px, py);
    if (!b) return null;
    // the top middle of the word, on the screen
    const u = (b.x + b.w / 2) / this.pageText.W;
    const v = b.y / this.pageText.H;
    const p = this.cardMesh.localToWorld(new THREE.Vector3((u - 0.5) * CARD_W, printDepth(1 - v) * CARD_H, 0));
    return { wi: b.wi, ...this.toScreen(p) };
  }

  /** Whether the point is on the text card standing on the left page (but not necessarily on a word). */
  onTextCard(clientX: number, clientY: number) {
    if (!this.textSpec || !this.cardUp) return false;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.intersectObject(this.cardMesh, false).length > 0;
  }

  /** The shot the camera is in now. */
  get currentShot() {
    return this.shotKind;
  }

  setCover(canvas: HTMLCanvasElement) {
    const tex = canvasTexture(canvas, this.renderer);
    tex.center.set(0.5, 0.5);
    tex.rotation = Math.PI;
    this.coverMat.map = tex;
    this.coverMat.color.set('#ffffff');
    this.coverMat.needsUpdate = true;
  }

  /** Close the book at once (before the opening shot). */
  closeNow() {
    this.leftGroup.rotation.z = -Math.PI;
    this.pageShown = false;
    void this.lowerCard(0);
    this.invalidate();
  }

  /** The book closes: the left half (its cover underneath) turns over onto the right page. */
  async close() {
    this.pageShown = false;
    this.tweens.add(this.dur(1300), this.leftGroup.rotation.z, -Math.PI, (v) => (this.leftGroup.rotation.z = v), ease.inOut);
    this.invalidate();
    await this.wait(this.dur(1300));
  }

  async open(fromClosed: boolean) {
    if (!fromClosed) {
      this.leftGroup.rotation.z = 0;
      this.invalidate();
      return;
    }
    this.leftGroup.rotation.z = -Math.PI;
    this.invalidate();
    await this.wait(this.dur(450));
    this.tweens.add(this.dur(1100), -Math.PI, 0, (v) => (this.leftGroup.rotation.z = v), ease.inOut);
    this.invalidate();
    await this.wait(this.dur(1100));
  }

  private makeLayer(b: BuiltLayer): LayerObj {
    if (b.spec.full) return this.makeFullLayer(b);
    const width = b.spec.w * PAGE_W;
    const height = b.spec.h;
    const geo = new THREE.PlaneGeometry(width, height);
    geo.translate(0, height / 2, 0);
    const tex = canvasTexture(b.canvas, this.renderer);
    const mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
    const pivot = new THREE.Group();
    const depth = PAGE_D - 0.14;
    pivot.position.set(PAGE_W / 2 + (b.spec.x ?? 0) * PAGE_W, PAGE_TOP + 0.002, -PAGE_D / 2 + 0.06 + b.spec.z * depth);
    pivot.add(mesh);
    const upright = b.spec.z < 0.2 ? -0.07 : 0;
    pivot.rotation.x = -Math.PI / 2 + 0.01;
    pivot.visible = false;
    this.scene.add(pivot);
    return { pivot, mesh, built: b, upright, width, height };
  }

  /**
   * A full-page backdrop: the picture stands along the back edge of the right page, as wide as the page, like the
   * back half of a pop-up page folded up; the scene's ground is printed flat on the page in front of it.
   */
  private makeFullLayer(b: BuiltLayer): LayerObj {
    const width = PAGE_W;
    const height = (PAGE_W * b.canvas.height) / b.canvas.width;
    const geo = new THREE.PlaneGeometry(width, height);
    geo.translate(0, height / 2, 0);
    const tex = canvasTexture(b.canvas, this.renderer);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const pivot = new THREE.Group();
    pivot.position.set(PAGE_W / 2, PAGE_TOP + 0.002, -PAGE_D / 2 + 0.004);
    pivot.add(mesh);
    pivot.rotation.x = -Math.PI / 2 + 0.01;
    pivot.visible = false;
    this.scene.add(pivot);
    let floor: THREE.Mesh | undefined;
    if (b.floor) {
      const depth = PAGE_D - 0.006;
      const fgeo = new THREE.PlaneGeometry(PAGE_W, depth);
      fgeo.rotateX(-Math.PI / 2);
      const ftex = canvasTexture(b.floor, this.renderer);
      floor = new THREE.Mesh(fgeo, new THREE.MeshLambertMaterial({ map: ftex, transparent: true, opacity: 0, depthWrite: false }));
      floor.receiveShadow = true;
      floor.position.set(PAGE_W / 2, PAGE_TOP + 0.0012, -PAGE_D / 2 + 0.004 + depth / 2);
      floor.visible = false;
      this.scene.add(floor);
    }
    return { pivot, mesh, built: b, upright: 0, width, height, floor };
  }

  private disposeLayer(l: LayerObj) {
    if (l.floor) {
      this.scene.remove(l.floor);
      l.floor.geometry.dispose();
      const fm = l.floor.material as THREE.MeshLambertMaterial;
      fm.map?.dispose();
      fm.dispose();
    }
    this.scene.remove(l.pivot);
    l.mesh.geometry.dispose();
    const m = l.mesh.material as THREE.MeshLambertMaterial;
    m.map?.dispose();
    m.dispose();
    l.mesh.customDepthMaterial?.dispose();
  }

  /** Fold the current pop-up down, turn the page, pop the next one up. */
  async showPage(next: BuiltLayer[], direction: 1 | -1 | 0) {
    const old = this.layers;
    const fold = this.dur(320);
    this.pageShown = false;
    // fold the old pop-up flat, front layers first, and the text card with it
    const folds = old
      .slice()
      .reverse()
      .map((l, i) =>
        this.tweens.add(fold, l.pivot.rotation.x, -Math.PI / 2 + 0.01, (v) => (l.pivot.rotation.x = v), ease.in, i * this.dur(60)),
      );
    folds.push(this.lowerCard(340));
    // the printed ground fades with the fold
    for (const l of old) {
      const f = l.floor;
      if (!f) continue;
      const fm = f.material as THREE.MeshLambertMaterial;
      folds.push(this.tweens.add(fold, fm.opacity, 0, (v) => (fm.opacity = v), ease.in));
    }
    this.invalidate();
    await Promise.all(folds);
    old.forEach((l) => this.disposeLayer(l));
    this.layers = [];

    if (direction !== 0) {
      this.turnGroup.visible = true;
      const from = direction > 0 ? 0 : Math.PI;
      const to = direction > 0 ? Math.PI : 0;
      this.tweens.add(this.dur(900), from, to, (v) => this.curl(v, direction), ease.inOut);
      this.invalidate();
      await this.wait(this.dur(900));
      this.turnGroup.visible = false;
    }

    this.layers = next.map((b) => this.makeLayer(b));
    // the pop-up stands up with a music box
    if (next.length && !this.seeking) this.onSound?.('popup', 0);
    const pops = this.layers.map((l, i) => {
      l.pivot.visible = true;
      if (l.floor) {
        const fm = l.floor.material as THREE.MeshLambertMaterial;
        l.floor.visible = true;
        void this.tweens.add(this.dur(500), 0, 1, (v) => (fm.opacity = v), ease.out);
      }
      return this.tweens.add(this.dur(620), -Math.PI / 2 + 0.01, l.upright, (v) => (l.pivot.rotation.x = v), ease.back, i * this.dur(110));
    });
    // the text card rises together with the pop-up
    if (this.textSpec) pops.push(this.raiseCard(120));
    this.pageShown = true;
    this.invalidate();
    await Promise.all(pops);
  }

  private pagePoint(x: number, z: number) {
    const depth = PAGE_D - 0.14;
    return new THREE.Vector3(PAGE_W / 2 + x * PAGE_W, PAGE_TOP + 0.003, -PAGE_D / 2 + 0.06 + z * depth);
  }

  /**
   * Bend the turning page: the spine side leads, the free edge lags behind and curls,
   * like a real paper page. `theta` goes 0 → π (forwards) or π → 0 (backwards).
   */
  private curl(theta: number, direction: 1 | -1) {
    const pos = this.turnMesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const base = this.turnBase;
    const lag = Math.sin(theta) * 1.1 * direction;
    for (let i = 0; i < arr.length; i += 3) {
      const u = base[i] / PAGE_W;
      // integrate the bent page from the spine: the angle grows less towards the free edge
      const n = 12;
      let x = 0;
      let y = 0;
      for (let k = 0; k < n; k++) {
        const uu = ((k + 0.5) / n) * u;
        const a = theta - lag * uu * uu;
        x += Math.cos(a) * (u / n) * PAGE_W;
        y += Math.sin(a) * (u / n) * PAGE_W;
      }
      arr[i] = x;
      arr[i + 1] = y;
    }
    pos.needsUpdate = true;
    this.turnMesh.geometry.computeVertexNormals();
    this.turnGroup.rotation.z = 0;
    this.turnGroup.position.y = PAGE_TOP + 0.004;
  }

  /** Freeze the scene (narration paused): characters, animals and the camera stop where they are. */
  freeze(on: boolean) {
    this.frozen = on;
    if (on) {
      // remember that the play was running, so it goes on from the same moment when the reading goes on
      if (this.stage?.playing) {
        this.stage.pause();
        this.frozeStage = this.stage;
      }
    } else if (this.frozeStage) {
      if (this.frozeStage === this.stage) this.stage.resume();
      this.frozeStage = null;
    }
    this.invalidate();
  }
  /** The play that freeze(true) stopped (and freeze(false) starts again). */
  private frozeStage: Stage | null = null;

  /** The camera leans towards a character (or back to the whole pop-up). */
  focus(who: string | null) {
    if (who === this.focusWho) return;
    this.focusWho = who;
    if (this.shotKind === 'close' || this.shotKind === 'zoom') this.shot(this.shotKind, 1600);
  }

  /** Where the camera leans in the close shot: the head of the character in focus, or the magic thing. */
  private focusPoint(): THREE.Vector3 | null {
    if (!this.focusWho) return null;
    const who = this.performers.get(this.focusWho);
    if (who) return who.headPosition();
    const thing = this.things.get(this.focusWho);
    if (!thing) return null;
    const at = thing.group.getWorldPosition(new THREE.Vector3());
    at.y += thing.height * 0.6;
    return at;
  }

  /**
   * The little show of a beat: confetti at a cheer, hearts at a hug or a kissed hand, notes at a dance or a drum,
   * stars when someone is handed something.
   */
  private beatShow(b: Beat, t: number, now: number) {
    if (this.seeking || this.reducedMotion) return;
    const who = this.performers.get(b.who);
    if (!who) return;
    const head = () => who.headPosition();
    const d = Math.max(0, t - now);
    const P = this.party;
    switch (b.do) {
      case 'cheer':
        P.after(d + 0.25, () => P.confetti(head().add(new THREE.Vector3(0, 0.05, 0)), 40));
        break;
      case 'hug':
      case 'kissHand':
      case 'kissForehead':
      case 'blowKiss':
      case 'fixBow':
        P.after(d + 0.5, () => P.hearts(head().add(new THREE.Vector3(0, 0.05, 0)), 5));
        break;
      case 'dance':
      case 'drum':
        P.after(d + 0.2, () => P.notes(head().add(new THREE.Vector3(0, 0.06, 0)), b.len ?? 4));
        break;
      case 'spin':
      case 'twirl':
        P.after(d + 0.2, () => P.stars(head(), 6));
        break;
    }
  }

  /**
   * The sounds of a beat: a tap each time a toy lands from a hop, a knock, a cheer; for magic things a sparkle,
   * a pot's clink, the alarm clock, rain. A beat can name its own `sound` (or null for silence).
   */
  private beatSound(b: Beat, t: number, res: ActResult, now: number) {
    const play = this.onSound;
    if (this.seeking || !play) return;
    const d = t - now;
    // a drummer's beats are always heard one by one (a `sound` on the beat would give only one boom)
    if (b.sound !== undefined && b.do !== 'drum') {
      if (b.sound) play(b.sound, d);
      return;
    }
    if (this.things.has(b.who)) {
      // the shadow puppets: the tef while they talk, a slap as they bow, the nareke when one comes on
      const word = this.models.find((m) => m.spec.id === b.who)?.spec.word;
      if (word === 'Karagöz' || word === 'Hacivat') {
        if (b.do === 'jiggle') play('tef', d);
        else if (b.do === 'tip') play('sak', d);
        else if (b.do === 'switchOn' || (b.do === 'slide' && (b.len ?? 0) >= 1)) {
          if (this.clock + d - this.lastNareke > 5) {
            this.lastNareke = this.clock + d;
            play('nareke', d);
          }
        }
        return;
      }
      if (b.do === 'ring') play(b.who === 'saat' ? 'alarm' : 'clink', d);
      else if (b.do === 'rain') play('rain', d + 0.2, b.len ?? 4);
      else if (['appear', 'vanish', 'rise', 'sink', 'shine', 'grow', 'spin', 'whirl'].includes(b.do)) play(b.do, d);
      else if (b.do === 'lift') play('lift', d);
      else if (b.do === 'flick') {
        play('lift', d);
        play('damla', d + 0.5);
      } else if (b.do === 'draw') {
        play('lift', d);
        play('cizgi', d + 0.5);
      }
      return;
    }
    // steps: a walk is heard softly (every third step), and when several walk at once their steps do not pile up
    const walking = b.do === 'walkTo' || b.do === 'enter' || b.do === 'exit';
    let n = 0;
    for (const k of res.keys) {
      if (k.root?.sq !== 0.9) continue;
      if (walking && n++ % 3 !== 0) continue;
      const at = this.clock + (k.t - now);
      if (walking && Math.abs(at - this.lastStep) < 0.45) continue;
      if (walking) this.lastStep = at;
      play('hop', k.t - now);
    }
    if (b.do === 'drum') {
      // düm, tek, düm, tek: every beat of the act sounds, the boom and the crack in turn
      let i = 0;
      for (const k of res.keys) if (k.root?.sq === 0.92) play(i++ % 2 ? 'tek' : 'davul', k.t - now);
    }
    if (['cheer', 'knock', 'angry', 'put'].includes(b.do)) play(b.do, d);
    else if (b.do === 'twirl' || b.do === 'spin') play('spin', d);
    else if (b.do === 'hopOut') play('hop', d + 0.7);
  }

  private lastNareke = -9;
  private lastStep = -9;

  /**
   * Something (`word`) left a character's hands, or a magic thing vanished: a character who takes the same
   * thing gets it from there.
   */
  private released(at: THREE.Vector3, word: string, obj?: THREE.Object3D) {
    const wait = this.pendingTake;
    if (wait && wait.word === word && wait.obj !== obj && !this.seeking) {
      this.pendingTake = null;
      this.fly(wait.obj, at);
      return;
    }
    this.lastRelease = { at, time: this.clock, word };
  }

  /** Someone other than `taker` still has this thing in hand, or it is still on the page as a magic thing. */
  private stillElsewhere(word: string, taker: Performer | ToyPerformer) {
    for (const p of this.performers.values()) if (p !== taker && p.heldWord === word) return true;
    return this.models.some((m) => m.word === word && m.spec.id && this.things.get(m.spec.id)?.group.visible);
  }

  /**
   * Something has just come into a toy character's hands. Handed over by another (or a magic thing that just
   * vanished), it flies from there in a little arc with a trail of sparkles; when the other one has not let go
   * yet, it waits hidden until they do. Taken out of nowhere, it pops in with a burst.
   */
  private arrive(obj: THREE.Object3D, taker: Performer | ToyPerformer) {
    // taken while out of sight (behind a door): it simply comes in with them
    if (this.seeking || this.reducedMotion || !obj.parent || !taker.root.visible || obj.userData.quiet) return;
    const word = (obj.userData.word as string | undefined) ?? '';
    const r = this.lastRelease;
    if (r && r.word === word && this.clock - r.time < 1.2) {
      this.lastRelease = null;
      this.fly(obj, r.at);
    } else if (word && this.stillElsewhere(word, taker)) {
      obj.visible = false;
      this.pendingTake = { obj, until: this.clock + 2.5, word };
      this.invalidate();
    } else this.popIn(obj);
  }

  private sizeOf(obj: THREE.Object3D) {
    return new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).length() * 0.5 || 0.04;
  }

  private fly(obj: THREE.Object3D, at: THREE.Vector3) {
    const host = obj.parent;
    if (!host) return;
    obj.visible = true;
    const home = obj.position.clone();
    const spin = obj.rotation.y;
    const v = new THREE.Vector3();
    const size = this.sizeOf(obj);
    host.updateMatrixWorld(true);
    const from = host.worldToLocal(at.clone());
    const lift = 0.1 + from.distanceTo(home) * 0.35;
    let last = 0;
    obj.position.copy(from);
    this.onSound?.('fly', 0);
    void this.tweens
      .add(this.dur(760), 0, 1, (k) => {
        obj.position.lerpVectors(from, home, k);
        obj.position.y += Math.sin(Math.PI * k) * lift;
        obj.rotation.y = spin + k * Math.PI * 2;
        if (k - last > 0.05) {
          last = k;
          this.sparkles.burst(obj.getWorldPosition(v), new THREE.Vector3(size * 0.5, size * 0.5, 0.02), 5, 0.45);
        }
      })
      .then(() => {
        obj.position.copy(home);
        obj.rotation.y = spin;
        this.sparkles.burst(obj.getWorldPosition(v), new THREE.Vector3(size, size, 0.04), 18, 0.9);
      });
    this.invalidate();
  }

  private popIn(obj: THREE.Object3D) {
    if (!obj.parent) return;
    obj.visible = true;
    const size = this.sizeOf(obj);
    this.onSound?.('pop', 0);
    const s0 = obj.scale.clone();
    obj.scale.setScalar(0.001);
    void this.tweens.add(this.dur(520), 0.001, 1, (k) => obj.scale.copy(s0).multiplyScalar(Math.max(0.001, k)), ease.back);
    this.sparkles.burst(obj.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(size, size, 0.04), 22, 1);
    this.invalidate();
  }

  private target(self: Performer | ToyPerformer, name: string): THREE.Vector3 | null {
    const head = self.headPosition();
    const side = (s: number) => head.clone().add(new THREE.Vector3(s * 0.45, 0.02, 0.15).applyQuaternion(self.root.quaternion));
    switch (name) {
      case 'reader':
        return this.camera.position.clone();
      case 'up':
        return head.clone().add(new THREE.Vector3(0, 0.6, 0.12));
      case 'left':
        return side(1);
      case 'right':
        return side(-1);
      case 'down':
        return head.clone().add(new THREE.Vector3(0, -0.4, 0.2).applyQuaternion(self.root.quaternion));
    }
    const other = this.performers.get(name);
    if (other) return other.headPosition();
    const spot = this.spots[name];
    if (spot) return this.pagePoint(spot[0], spot[2]).setY(PAGE_TOP + spot[1]);
    const m = this.models.find((x) => x.spec.id === name) ?? this.models.find((x) => x.word === name);
    if (m) return m.actor.root.position.clone().add(new THREE.Vector3(0, m.actor.height * 0.6, 0));
    // a thing painted on a backdrop (the corridor window): the middle of its hotspot
    for (const l of this.layers) {
      const h = l.built.hotspots.find((s) => s.word === name);
      if (!h) continue;
      const [x, y, w, hh] = h.rect;
      l.mesh.updateMatrixWorld();
      return l.mesh.localToWorld(new THREE.Vector3((x + w / 2 - 0.5) * l.width, (1 - y - hh / 2) * l.height, 0.01));
    }
    return null;
  }

  /** The video-call screen: İzmir behind the grandparents, filmed by its own little camera. */
  private ensureScreen() {
    if (this.screen) return this.screen;
    const scene = new THREE.Scene();
    const pen = new Pen(1024, 0.75);
    const g = pen.c.createLinearGradient(0, 0, 0, pen.H);
    g.addColorStop(0, '#7EC4EE');
    g.addColorStop(1, '#D6EEF9');
    pen.rect(0, 0, 1000, pen.H, g as unknown as string);
    pen.rect(0, pen.H * 0.62, 1000, pen.H * 0.38, '#3D7FC1');
    for (let i = 0; i < 6; i++) pen.line([80 + i * 160, pen.H * 0.7 + (i % 2) * 30, 150 + i * 160, pen.H * 0.7 + (i % 2) * 30], 'rgba(255,255,255,0.6)', 6);
    clockTower(pen, 820, pen.H * 0.66, 420);
    const tex = new THREE.CanvasTexture(pen.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.05), new THREE.MeshBasicMaterial({ map: tex }));
    back.position.set(0, 0.4, -0.5);
    scene.add(back);
    scene.add(new THREE.HemisphereLight('#FFF7EC', '#9C7A5E', 2.4));
    const sun = new THREE.DirectionalLight('#FFF1DC', 1.6);
    sun.position.set(1, 2, 2);
    scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, 4 / 3, 0.05, 10);
    cam.position.set(0, 0.36, 1.45);
    cam.lookAt(0, 0.3, 0);
    const rt = new THREE.WebGLRenderTarget(640, 480);
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.screen = { scene, cam, rt, used: false };
    return this.screen;
  }

  /** A tablet on a stand whose screen shows the video call. */
  private tablet() {
    const s = this.ensureScreen();
    const g = new THREE.Group();
    const w = 0.42;
    const h = 0.315;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.014), new THREE.MeshStandardMaterial({ color: '#2B2F3A', roughness: 0.4 }));
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: s.rt.texture, toneMapped: false }));
    glass.position.z = 0.0075;
    const panel = new THREE.Group();
    panel.add(body, glass);
    panel.position.y = 0.2 + h / 2;
    panel.rotation.x = -0.12;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.05, 0.2, 16), new THREE.MeshStandardMaterial({ color: '#5A6070', roughness: 0.5 }));
    stand.position.y = 0.1;
    g.add(panel, stand);
    g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    s.used = true;
    return g;
  }

  /** Load the page's characters, put them in their start places and prepare the page's play. */
  async setCast(page: PageData) {
    const session = ++this.castSession;
    this.stage = null;
    this.life.clear();
    this.focusWho = null;
    for (const p of this.performers.values()) {
      p.leave();
      p.root.parent?.remove(p.root);
    }
    this.performers.clear();
    if (this.screen) this.screen.used = (page.models ?? []).some((m) => m.proc === 'tablet');
    this.castBase.clear();
    this.spots = page.spots ?? {};
    const cast = page.cast ?? [];
    if (!cast.length && !this.things.size) {
      this.onCastProgress?.(0, 0);
      return;
    }
    let loaded = 0;
    if (cast.length) this.onCastProgress?.(0, cast.length);
    else this.onCastProgress?.(0, 0);
    const list = await Promise.all(
      cast.map((c) =>
        (this.toyCast ? ToyPerformer.load(c.id, c.model) : Performer.load(c.id, undefined, c.model)).then(
          (p) => {
            this.onCastProgress?.(++loaded, cast.length);
            return p;
          },
          (e) => {
            console.warn('Karakter yüklenemedi', c.id, e);
            this.onCastProgress?.(++loaded, cast.length);
            return null;
          },
        ),
      ),
    );
    if (session !== this.castSession || this.disposed) return;
    const starts = new Map<string, State>();
    cast.forEach((c, i) => {
      const p = list[i];
      if (!p) return;
      const base = c.screen ? new THREE.Vector3(c.x, c.y ?? 0, c.z) : this.pagePoint(c.x, c.z);
      if (!c.screen) base.y += c.y ?? 0;
      this.castBase.set(c.id, base);
      if (p instanceof ToyPerformer) p.clipY = c.clip !== undefined ? base.y - (c.y ?? 0) + c.clip : null;
      starts.set(c.id, {
        pose: { ...(POSES[c.pose ?? 'stand'] ?? POSES.stand) },
        root: { x: 0, y: 0, z: 0, rotY: c.rotY ?? 0, lie: c.lie ?? 0, ...(c.hidden ? { show: 0 } : {}), ...(c.apron ? { apron: 1 } : {}), ...(c.pose === 'sit' && this.toyCast ? { sit: 1 } : {}), ...(c.clip !== undefined && c.pose === 'sit' ? { inCar: 1 } : {}) },
        eyes: c.eyes ?? 1,
        look: c.look ?? null,
        hold: c.hold ?? null,
      });
      p.targets = (name) => (c.screen && name === 'reader' ? this.ensureScreen().cam.position.clone() : this.target(p, name));
      p.makeProp = (name) => (HELD[name] ? HELD[name]() : null);
      p.surfaceAt = (pt) => this.surfaceAt(pt);
      p.calm = this.reducedMotion;
      if (p instanceof ToyPerformer) {
        p.onRelease = (at, obj) => this.released(at, (obj.userData.word as string | undefined) ?? '', obj);
        p.onTake = (obj) => this.arrive(obj, p);
      }
      this.performers.set(c.id, p);
      (c.screen ? this.ensureScreen().scene : this.scene).add(p.root);
    });
    const actors = new Map<string, StageActor>(this.performers);
    for (const spec of page.models ?? []) {
      const prop = spec.id ? this.things.get(spec.id) : undefined;
      if (!prop || !spec.id) continue;
      const f = spec.from ?? [0, 0, 0];
      starts.set(spec.id, { pose: {}, root: { x: f[0], y: f[1], z: f[2], rotY: 0, lie: 0, show: spec.hidden ? 0 : 1, tilt: 0, glow: 0.45, dim: 1, op: spec.op ?? 1 }, eyes: 1, look: null });
      prop.calm = this.reducedMotion;
      prop.onBurst = (at, half, k) => this.sparkles.burst(at, half, Math.max(3, Math.round(30 * k)), 1.1 * Math.max(0.4, k));
      prop.onRain = (at, width, seconds) => this.rain.start(at, Math.max(0.22, width), seconds, PAGE_TOP + 0.005);
      prop.onGone = (at) => this.released(at, spec.word ?? '');
      prop.onWag = (seconds) => {
        const m = this.models.find((x) => x.spec.id === spec.id);
        if (m) m.wagUntil = this.clock + seconds;
        this.invalidate();
      };
      actors.set(spec.id, prop);
    }
    this.rain.stop();
    this.lastRelease = null;
    this.pendingTake = null;
    this.stage = new Stage(actors, starts, page.beats ?? []);
    this.dimmers = [...actors.values()].filter((a): a is PropActor => a instanceof PropActor);
    // the page's little lives: from its own list, or from its sound
    const kinds = (page.life ?? LIFE_BY_AMBIENCE[page.ambience ?? ''] ?? []) as LifeKind[];
    const a = this.pagePoint(-0.46, 0.06);
    const b = this.pagePoint(0.46, 0.95);
    this.life.set(this.reducedMotion ? [] : kinds, { x0: a.x, x1: b.x, z0: a.z, z1: b.z, y: PAGE_TOP, sky: 0.82 });
    this.stage.onFocus = (who) => this.focus(who);
    this.stage.onBeat = (b, t, res, now) => {
      this.beatSound(b, t, res, now);
      this.beatShow(b, t, now);
    };
    // steam over hot things (book.json → models[].steam), while they are on the page
    this.party.clear();
    for (const m of this.models) {
      if (!m.spec.steam) continue;
      const thing = m.spec.id ? this.things.get(m.spec.id) : undefined;
      const root = m.actor.root;
      const at = new THREE.Vector3();
      const h = m.actor.height ?? m.spec.h;
      this.party.steam(at, Math.max(0.03, (m.spec.w ?? m.spec.h) * 0.5), () => {
        if (thing && !thing.group.visible) return false;
        (thing?.group ?? root).getWorldPosition(at);
        at.y += h * 0.95;
        return true;
      });
    }
    this.seeking = true;
    this.stage.reset(this.castBase);
    this.seeking = false;
    // appear with a soft pop, like the paper layers (and a kalimba "plink")
    if (this.performers.size) this.onSound?.('cast', 0);
    for (const p of this.performers.values()) {
      p.root.scale.setScalar(0.001);
      this.tweens.add(this.dur(500), 0.001, 1, (v) => p.root.scale.setScalar(v), ease.back);
    }
    this.invalidate();
  }

  /**
   * Where something put down near a table (a page model with `top`) lands: the nearest spot on the table top,
   * a little in from its edges. Null when no table is within reach.
   */
  private surfaceAt(p: THREE.Vector3): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestD = 0.28;
    for (const m of this.models) {
      if (!m.spec.top) continue;
      const box = new THREE.Box3();
      m.actor.root.traverse((n) => {
        const mesh = n as THREE.Mesh;
        if (mesh.isMesh && mesh !== m.actor.hit) box.expandByObject(mesh);
      });
      if (box.isEmpty()) continue;
      const mx = (box.max.x - box.min.x) * 0.22;
      const mz = (box.max.z - box.min.z) * 0.25;
      const x = THREE.MathUtils.clamp(p.x, box.min.x + mx, box.max.x - mx);
      const z = THREE.MathUtils.clamp(p.z, box.min.z + mz, box.max.z - mz);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < bestD) {
        bestD = d;
        best = new THREE.Vector3(x, box.min.y + (box.max.y - box.min.y) * m.spec.top, z);
      }
    }
    return best;
  }

  /** Show the page's play frozen at `t` seconds (testing aid). */
  seekStage(t: number) {
    this.seeking = true;
    this.rain.stop();
    this.stage?.seek(t, this.castBase);
    this.seeking = false;
    this.rain.update(0.5);
    this.rain.setScale(this.pxScale());
    // a still frame is shown in the close shot, already leaning towards what is in focus
    this.shot(this.shotKind === 'zoom' ? 'zoom' : 'close', 0);
    this.frozen = true;
    this.invalidate();
  }

  /** Back to the page's first moment (when the page is shown again or "play again" is pressed). */
  resetStage() {
    if (!this.stage) return;
    this.rain.stop();
    this.seeking = true;
    this.stage.reset(this.castBase);
    this.seeking = false;
    this.focusWho = null;
    if (this.shotKind === 'close' || this.shotKind === 'zoom') this.shot(this.shotKind, 900);
    this.invalidate();
  }

  /** Names of the page's characters, for tapping them. */
  private pickPerformer(obj: THREE.Object3D) {
    for (const p of this.performers.values()) if (p.hit === obj) return p;
    return null;
  }

  /** 3D models (GLB) standing on the right page: characters, animals, trees, pots… */
  async setModels(list: PageModel[]) {
    const session = ++this.modelSession;
    this.things.clear();
    for (const spec of list) {
      if (!spec.id) continue;
      const prop = new PropActor(!!spec.magic);
      // a hidden thing stays out of sight until the page's play starts and a beat brings it in
      prop.group.visible = !spec.hidden;
      this.things.set(spec.id, prop);
    }
    const old = this.models;
    this.models = [];
    await Promise.all(
      old.map((m) =>
        this.tweens.add(this.dur(220), 1, 0.001, (v) => m.actor.root.scale.setScalar(v), ease.in).then(() => this.scene.remove(m.actor.root)),
      ),
    );
    this.invalidate();
    // every model pops up as soon as it has loaded, front ones a little later
    const rank = list.map((_, i) => i).sort((a, b) => list[a].z - list[b].z);
    const t0 = performance.now();
    await Promise.all(
      list.map(async (spec, i) => {
        let actor: Actor;
        try {
          actor =
            spec.proc === 'sheet'
              ? procActorFrom(pictureSheet(await loadPicture(spec.decal!), spec.w ?? 0.2, spec.d ?? spec.w ?? 0.2, !spec.paper, !!spec.layer))
              : spec.proc === 'writing'
              ? procActorFrom(crayonWriting(spec.label ?? '', spec.color ?? '#2B4C9A', spec.w ?? 0.2, spec.d ?? spec.w ?? 0.2))
              : spec.proc === 'panel'
              ? procActorFrom(picturePanel(await loadPicture(spec.decal!), spec.w ?? 0.3, { pivot: spec.pivot, unlit: spec.unlit, stick: spec.stick, sy: spec.sy }))
              : spec.proc === 'sahne'
              ? this.backdropActor(await loadPicture(spec.decal!), spec.ground ? await loadPicture(spec.ground) : null)
              : spec.proc === 'tablet'
              ? procActorFrom(this.tablet())
              : spec.proc === 'bubble'
                ? procActorFrom(speechBubble(spec.label ?? '', spec.color ?? '#1C3F8C', spec.h, !!spec.tail, !!spec.tail && spec.x > 0.15))
                : spec.proc
                  ? procActor(spec.proc)
                  : await loadActor(spec.src!, spec.h, spec.w);
          if (spec.src && spec.decal) {
            // a picture on the top face of the model (the same blank paper with a different ebru pattern)
            const tex = await loadPicture(spec.decal);
            const box = new THREE.Box3().setFromObject(actor.root.children[0]);
            const size = box.getSize(new THREE.Vector3());
            const pic = pictureSheet(tex, size.x * 0.94, size.z * 0.94);
            pic.position.set((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
            actor.root.add(pic);
          }
        } catch (e) {
          console.warn('Model yüklenemedi', spec.src, e);
          return;
        }
        if (session !== this.modelSession || this.disposed) return;
        const wait = Math.max(0, rank.indexOf(i) * 90 + (spec.delay ?? 0) * 1000 - (performance.now() - t0));
        this.placeModel(actor, spec, this.dur(wait));
      }),
    );
  }

  /**
   * A second backdrop for the page (`proc: "sahne"`, placed at x 0, z 0): the picture stands exactly where the page's
   * own backdrop stands, a hair in front of it, and its floor lies a hair above the page's floor, so fading it in
   * (the "fadeIn" act) turns the street into the inside of the shop.
   */
  private backdropActor(tex: THREE.Texture, ground: THREE.Texture | null): Actor {
    const g = new THREE.Group();
    const at = this.pagePoint(0, 0);
    const img = tex.image as { width: number; height: number };
    const height = (PAGE_W * img.height) / img.width;
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(PAGE_W, height).translate(0, height / 2, 0),
      new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }),
    );
    wall.receiveShadow = true;
    wall.position.set(0, PAGE_TOP + 0.002 - at.y, -PAGE_D / 2 + 0.006 - at.z);
    wall.renderOrder = 1;
    g.add(wall);
    if (ground) {
      const depth = PAGE_D - 0.006;
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(PAGE_W, depth).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ map: ground, transparent: true, depthWrite: false }),
      );
      floor.receiveShadow = true;
      floor.position.set(0, PAGE_TOP + 0.0016 - at.y, -PAGE_D / 2 + 0.004 + depth / 2 - at.z);
      floor.renderOrder = 1;
      g.add(floor);
    }
    const actor = procActorFrom(g);
    // not a thing to tap: the page's own backdrop keeps its words
    actor.hit.scale.setScalar(0.001);
    actor.height = 0.1;
    return actor;
  }

  /** Start downloading models for a page that will be shown soon. */
  prefetch(list: PageModel[]) {
    for (const spec of list) if (spec.src) void loadGltf(spec.src).catch(() => undefined);
  }

  private placeModel(actor: Actor, spec: PageModel, delay: number) {
    {
      // put the model inside an extra group so idle effects pivot around its feet
      const fx = new THREE.Group();
      const wrap = actor.root.children.filter((c) => c !== actor.hit);
      if (spec.pitch) {
        // tip a thing over (a sheet stood up on a rope or a board, a brush laid down on the table): it still stands
        // on its place, centred, so its moves and the tap box stay level with the page
        const tip = new THREE.Group();
        wrap.forEach((c) => tip.add(c));
        tip.rotation.x = THREE.MathUtils.degToRad(spec.pitch);
        tip.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(tip);
        const size = box.getSize(new THREE.Vector3());
        tip.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
        fx.add(tip);
        actor.hit.scale.set(Math.max(0.02, size.x), Math.max(0.02, size.y), Math.max(0.02, size.z));
        actor.hit.position.set(0, size.y / 2, 0);
        actor.height = size.y;
      } else wrap.forEach((c) => fx.add(c));
      // a magic thing in the story moves inside its own group (see PropActor), around its place on the page
      const prop = spec.id ? this.things.get(spec.id) : undefined;
      if (prop) {
        prop.group.clear();
        prop.group.add(fx);
        prop.fit(actor.height, fx);
        actor.root.add(prop.group);
      } else actor.root.add(fx);
      actor.root.position.copy(this.pagePoint(spec.x, spec.z));
      actor.root.position.y += spec.y ?? 0;
      actor.root.rotation.y = THREE.MathUtils.degToRad(spec.rotY ?? 0);
      if (spec.tint) {
        const tint = new THREE.Color(spec.tint);
        actor.root.traverse((n) => {
          const mesh = n as THREE.Mesh;
          if (!mesh.isMesh || mesh === actor.hit) return;
          const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
            const c = (m as THREE.MeshStandardMaterial).clone();
            c.color.copy(tint);
            // a texture atlas times the tint turns muddy: a tinted model is one flat colour
            (c as THREE.MeshStandardMaterial).map = null;
            if ('metalness' in c) {
              c.metalness = 0.25;
              c.roughness = 0.45;
            }
            return c;
          });
          mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
        });
      }
      const hasClips = Object.keys(actor.actions).length > 0;
      let walk: ModelObj['walk'] = null;
      if (hasClips && spec.walkTo && !this.reducedMotion) {
        walk = { to: this.pagePoint(spec.walkTo[0], spec.walkTo[1]), from: actor.root.position.clone(), speed: spec.speed ?? 0.11, patrol: !!spec.patrol };
        play(actor, spec.walkAnim ?? 'walk', 0);
      } else if (spec.walkTo && this.reducedMotion) {
        actor.root.position.copy(this.pagePoint(spec.walkTo[0], spec.walkTo[1]));
        actor.root.rotation.y = THREE.MathUtils.degToRad(spec.endRotY ?? spec.rotY ?? 0);
      }
      if (!walk && hasClips) {
        if (spec.anim === 'none') Object.values(actor.actions).forEach((a) => a.stop());
        else if (spec.anim) play(actor, spec.anim, 0);
      }
      actor.mixer.update(Math.random() * 2);
      actor.root.scale.setScalar(0.001);
      const obj: ModelObj = { actor, fx, spec, word: spec.word, animated: hasClips && spec.anim !== 'none', phase: Math.random() * 10, born: this.clock + delay / 1000, walk, visible: false };
      this.models.push(obj);
      this.scene.add(actor.root);
      this.tweens.add(this.dur(520), 0.001, 1, (v) => {
        actor.root.scale.setScalar(v);
        obj.visible = true;
      }, ease.back, delay);
    }
    this.invalidate();
  }

  private pickModel(hit: Pick<THREE.Intersection, "object">) {
    const m = this.models.find((x) => x.actor.hit === hit.object);
    if (!m || !m.word) return null;
    const r = m.actor.root;
    if (!this.reducedMotion) this.tweens.add(480, 0, 1, (k) => (m.fx.position.y = ease.hop(k) * 0.08), ease.linear);
    this.invalidate();
    const top = r.position.clone();
    top.y += m.actor.hit.scale.y * r.scale.y + 0.02;
    return { word: m.word, ...this.toScreen(top) };
  }

  /* ---------------- picking ---------------- */

  pick(clientX: number, clientY: number): PickResult | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const targets: THREE.Object3D[] = [
      ...this.layers.map((l) => l.mesh),
      ...this.props.map((p) => p.object),
      ...this.models.map((m) => m.actor.hit),
      ...[...this.performers.values()].flatMap((p) => (p.heldObject ? [p.hit, p.heldObject] : [p.hit])),
    ];
    const hits = this.raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      const holder = [...this.performers.values()].find((p) => {
        let o: THREE.Object3D | null = hit.object;
        while (o) {
          if (o === p.heldObject) return true;
          o = o.parent;
        }
        return false;
      });
      if (holder?.heldWord) return { word: holder.heldWord, ...this.toScreen(hit.point) };
      const who = this.pickPerformer(hit.object);
      if (who) return { word: who.def.name, ...this.toScreen(who.headPosition().add(new THREE.Vector3(0, 0.05, 0))) };
      const mp = this.pickModel(hit);
      if (mp) return mp;
      const layer = this.layers.find((l) => l.mesh === hit.object);
      if (layer && hit.uv) {
        const b = layer.built;
        const u = hit.uv.x;
        const v = 1 - hit.uv.y;
        const ax = Math.min(b.aw - 1, Math.max(0, Math.floor(u * b.aw)));
        const ay = Math.min(b.ah - 1, Math.max(0, Math.floor(v * b.ah)));
        if (b.alpha[ay * b.aw + ax] < 100) continue;
        const spots = b.hotspots
          .filter((h) => u >= h.rect[0] && u <= h.rect[0] + h.rect[2] && v >= h.rect[1] && v <= h.rect[1] + h.rect[3])
          .sort((a, c) => a.rect[2] * a.rect[3] - c.rect[2] * c.rect[3]);
        if (spots.length) {
          this.touchSpot(layer, spots[0].rect);
          const pt = this.hotspotPoint(layer, spots[0].rect);
          return { word: spots[0].word, ...pt };
        }
        if (!b.spec.full) this.hop(layer, 0.4);
        return null;
      }
      const prop = this.props.find((p) => {
        let o: THREE.Object3D | null = hit.object;
        while (o) {
          if (o === p.object) return true;
          o = o.parent;
        }
        return false;
      });
      if (prop) {
        this.hopProp(prop);
        return { word: prop.word, ...this.toScreen(prop.anchor) };
      }
    }
    return null;
  }

  /**
   * What is under the mouse in the pop-up, for a name tag shown on hover (nothing moves, nothing sounds):
   * a character's name, a thing's word, a named part of the picture; and where to show it.
   */
  hoverLabel(clientX: number, clientY: number): { word: string; x: number; y: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const perf = [...this.performers.values()];
    const hits = this.raycaster.intersectObjects(
      [...this.layers.map((l) => l.mesh), ...this.props.map((p) => p.object), ...this.models.map((m) => m.actor.hit), ...perf.flatMap((p) => (p.heldObject ? [p.hit, p.heldObject] : [p.hit]))],
      true,
    );
    const inside = (o: THREE.Object3D | null, root: THREE.Object3D) => {
      for (; o; o = o.parent) if (o === root) return true;
      return false;
    };
    for (const hit of hits) {
      const holder = perf.find((p) => p.heldObject && inside(hit.object, p.heldObject));
      if (holder?.heldWord) return { word: holder.heldWord, ...this.toScreen(holder.heldObject!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.05, 0))) };
      const who = this.pickPerformer(hit.object);
      if (who) return { word: who.def.name, ...this.toScreen(who.headPosition().add(new THREE.Vector3(0, 0.06, 0))) };
      const m = this.models.find((x) => x.actor.hit === hit.object);
      if (m) {
        if (!m.word) continue;
        const top = m.actor.root.position.clone();
        top.y += m.actor.hit.scale.y * m.actor.root.scale.y + 0.02;
        return { word: m.word, ...this.toScreen(top) };
      }
      const layer = this.layers.find((l) => l.mesh === hit.object);
      if (layer && hit.uv) {
        const b = layer.built;
        const u = hit.uv.x;
        const v = 1 - hit.uv.y;
        const ax = Math.min(b.aw - 1, Math.max(0, Math.floor(u * b.aw)));
        const ay = Math.min(b.ah - 1, Math.max(0, Math.floor(v * b.ah)));
        if (b.alpha[ay * b.aw + ax] < 100) continue;
        const spot = b.hotspots
          .filter((h) => u >= h.rect[0] && u <= h.rect[0] + h.rect[2] && v >= h.rect[1] && v <= h.rect[1] + h.rect[3])
          .sort((a, c) => a.rect[2] * a.rect[3] - c.rect[2] * c.rect[3])[0];
        return spot ? { word: spot.word, ...this.hotspotPoint(layer, spot.rect) } : null;
      }
      const prop = this.props.find((p) => inside(hit.object, p.object));
      if (prop?.word) return { word: prop.word, ...this.toScreen(prop.anchor) };
    }
    return null;
  }

  isPickable(clientX: number, clientY: number): boolean {
    if (this.pickPageWord(clientX, clientY)) return true;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects([...this.layers.map((l) => l.mesh), ...this.props.map((p) => p.object), ...this.models.map((m) => m.actor.hit), ...[...this.performers.values()].map((p) => p.hit)], true);
    for (const hit of hits) {
      if (this.pickPerformer(hit.object)) return true;
      if (this.models.some((m) => m.actor.hit === hit.object && m.word)) return true;
      const layer = this.layers.find((l) => l.mesh === hit.object);
      if (layer && hit.uv) {
        const b = layer.built;
        const u = hit.uv.x;
        const v = 1 - hit.uv.y;
        const ax = Math.min(b.aw - 1, Math.floor(u * b.aw));
        const ay = Math.min(b.ah - 1, Math.floor(v * b.ah));
        if (b.alpha[ay * b.aw + ax] < 100) continue;
        return b.hotspots.some((h) => u >= h.rect[0] && u <= h.rect[0] + h.rect[2] && v >= h.rect[1] && v <= h.rect[1] + h.rect[3]);
      }
      return true;
    }
    return false;
  }

  private hotspotPoint(layer: LayerObj, rect: [number, number, number, number]) {
    const cx = rect[0] + rect[2] / 2;
    const top = rect[1];
    const local = new THREE.Vector3((cx - 0.5) * layer.width, (1 - top) * layer.height, 0.01);
    layer.mesh.updateMatrixWorld();
    return this.toScreen(layer.mesh.localToWorld(local));
  }

  /** Find the object for a glossary word on the current page, make it hop and return where it is. */
  focusWord(lemma: string): { x: number; y: number } | null {
    const mm = this.models.find((m) => m.word === lemma);
    if (mm) return this.pickModel({ object: mm.actor.hit } as unknown as THREE.Intersection);
    for (const l of this.layers) {
      const spot = l.built.hotspots.find((h) => h.word === lemma);
      if (spot) {
        this.touchSpot(l, spot.rect);
        return this.hotspotPoint(l, spot.rect);
      }
    }
    const prop = this.props.find((p) => p.word === lemma);
    if (prop) {
      this.hopProp(prop);
      return this.toScreen(prop.anchor);
    }
    return null;
  }

  hasWord(lemma: string): boolean {
    if (this.models.some((m) => m.word === lemma)) return true;
    return this.layers.some((l) => l.built.hotspots.some((h) => h.word === lemma)) || this.props.some((p) => p.word === lemma);
  }

  /** A touched part of the picture answers: a paper cut-out hops; on a full-page backdrop the part itself glows. */
  private touchSpot(l: LayerObj, rect: [number, number, number, number]) {
    if (l.built.spec.full) this.glowSpot(l, rect);
    else this.hop(l);
  }

  private glowTexture?: THREE.CanvasTexture;
  /** A soft warm light the shape of a rounded box, for lighting up part of a picture. */
  private glowTex() {
    if (this.glowTexture) return this.glowTexture;
    // a glowing golden frame with a soft light inside (the frame sits 40 of 256 pixels in from each edge)
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.shadowColor = 'rgba(255, 196, 40, 1)';
    g.shadowBlur = 30;
    g.fillStyle = 'rgba(255, 246, 205, 0.22)';
    g.strokeStyle = '#FFD54A';
    g.lineWidth = 16;
    g.beginPath();
    g.roundRect(40, 40, 176, 176, 30);
    g.fill();
    g.stroke();
    g.stroke();
    this.glowTexture = new THREE.CanvasTexture(c);
    this.glowTexture.colorSpace = THREE.SRGBColorSpace;
    return this.glowTexture;
  }

  /** Light up one part of a full-page backdrop for a moment, with a few sparkles. */
  private glowSpot(l: LayerObj, rect: [number, number, number, number]) {
    const w = rect[2] * l.width;
    const hh = rect[3] * l.height;
    const mat = new THREE.MeshBasicMaterial({ map: this.glowTex(), transparent: true, opacity: 0, depthWrite: false });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * (256 / 176) + 0.03, hh * (256 / 176) + 0.03), mat);
    glow.position.set((rect[0] + rect[2] / 2 - 0.5) * l.width, (1 - rect[1] - rect[3] / 2) * l.height, 0.006);
    l.mesh.add(glow);
    l.mesh.updateMatrixWorld();
    this.sparkles.burst(glow.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(w * 0.5, hh * 0.5, 0.02), Math.round(10 + 14 * Math.min(1, w + hh)), 0.9);
    void this.tweens.add(this.reducedMotion ? 800 : 1600, 0, 1, (k) => (mat.opacity = Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (1 - Math.max(0, k - 0.6) / 0.4)), ease.linear).then(() => {
      l.mesh.remove(glow);
      glow.geometry.dispose();
      mat.dispose();
      this.invalidate();
    });
    this.invalidate();
  }

  private hop(l: LayerObj, amount = 1) {
    if (this.reducedMotion) return;
    const base = l.upright;
    this.tweens.add(520, 0, 1, (k) => (l.pivot.rotation.x = base - ease.hop(k) * 0.16 * amount), ease.linear);
    this.invalidate();
  }

  /** A table object was touched: it plays its sound, jumps high with a squash, spins round once and sparkles. */
  onPropTap: ((id: string) => void) | null = null;
  private hopProp(p: PropObj) {
    this.onPropTap?.(p.id);
    this.sparkles.burst(p.anchor.clone(), new THREE.Vector3(0.18, 0.18, 0.18), 18, 1);
    if (this.reducedMotion || p.busy) {
      this.invalidate();
      return;
    }
    p.busy = true;
    const r0 = p.inner.rotation.y;
    const s0 = p.inner.scale.clone();
    void this.tweens
      .add(780, 0, 1, (k) => {
        p.object.position.y = ease.hop(Math.min(1, k / 0.8)) * 0.22;
        p.inner.rotation.y = r0 + Math.PI * 2 * ease.inOut(Math.min(1, k / 0.8));
        // squash before the jump and on landing, stretch in the air
        const sq = k < 0.12 ? -Math.sin((k / 0.12) * Math.PI) * 0.16 : k > 0.8 ? -Math.sin(((k - 0.8) / 0.2) * Math.PI) * 0.12 : Math.sin(((k - 0.12) / 0.68) * Math.PI) * 0.08;
        p.inner.scale.set(s0.x * (1 - sq * 0.5), s0.y * (1 + sq), s0.z * (1 - sq * 0.5));
      }, ease.linear)
      .then(() => {
        p.inner.rotation.y = r0;
        p.inner.scale.copy(s0);
        p.object.position.y = 0;
        p.busy = false;
      });
    this.invalidate();
  }

  /** Now and then one of the table's objects gives a little wiggle, as if it wanted to be touched. */
  wiggleTableProp() {
    if (this.reducedMotion || !this.props.length) return;
    const p = this.props[Math.floor(Math.random() * this.props.length)];
    if (p.busy) return;
    // only one the camera sees
    const v = p.anchor.clone().project(this.camera);
    if (Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95 || v.z > 1) return;
    p.busy = true;
    void this.tweens
      .add(900, 0, 1, (k) => {
        p.inner.rotation.z = Math.sin(k * Math.PI * 4) * 0.12 * (1 - k);
        p.object.position.y = Math.sin(k * Math.PI) * 0.03;
      }, ease.linear)
      .then(() => {
        p.inner.rotation.z = 0;
        p.object.position.y = 0;
        p.busy = false;
      });
    this.sparkles.burst(p.anchor.clone(), new THREE.Vector3(0.1, 0.1, 0.1), 6, 0.7);
    this.invalidate();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.cinema.clearSteam();
    this.layers.forEach((l) => this.disposeLayer(l));
    this.scene.environment?.dispose();
    this.screen?.rt.dispose();
    this.renderer.dispose();
    // give the drawing surface back now: browsers keep only about 16 of them, and a page that opens one book
    // after another would otherwise lose the oldest ones (and phones run short of memory)
    this.releaseContext();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
