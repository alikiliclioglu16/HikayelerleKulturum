
export interface Bi {
  tr: string;
  en: string;
}

/** A clickable area on a pop-up layer, in 0..1 layer coordinates (x, y from top-left, w, h). */
export interface Hotspot {
  word: string;
  rect: [number, number, number, number];
}

/**
 * One standing pop-up layer on the right page.
 * Either `art` (a procedural illustration from src/art) or `src` (an image file, e.g. from ChatGPT/Gemini).
 */
export interface LayerSpec {
  art?: string;
  src?: string;
  /** Position from the back of the page (0) to the front (1). */
  z: number;
  /** Width as a fraction of the page width. */
  w: number;
  /** Height in page widths. */
  h: number;
  /** Horizontal offset from the page centre, in page widths. */
  x?: number;
  hotspots?: Hotspot[];
  /** Only used for the small pictures in the activities (the 3D models play this part in the book). */
  thumbOnly?: boolean;
  /**
   * A full-page backdrop, like a real pop-up book: the picture stands at the back edge of the right page, as wide as
   * the page with square corners, and `floor` (an image) is printed flat on the page in front of it as the scene's ground.
   */
  full?: boolean;
  /** Colour multiplied over the floor picture (e.g. a dark blue for a night street). */
  floorTint?: string;
  /** Colour multiplied over the backdrop picture too (an evening room with the lights down). */
  tint?: string;
  floor?: string;
}

/** A 3D model (GLB) standing on the pop-up page. */
export interface PageModel {
  /** A GLB model … */
  src?: string;
  /** … or a piece of the set drawn in code: "bed", "blanket", "nightstand". */
  proc?: string;
  /** Glossary word said when the model is tapped. */
  word?: string;
  /** Horizontal position from the page centre (-0.5 left edge … 0.5 right edge). */
  x: number;
  /** Depth from the back of the page (0) to the front (1). */
  z: number;
  /** Height in page widths. */
  h: number;
  /** Optional largest width/depth in page widths (for flat things like a rug). */
  w?: number;
  /** Steam rises from it while it is on the page (hot soup, a pot on the fire, bread out of the oven). */
  steam?: boolean;
  /** For `proc: "sheet"`: its depth (front to back) in page widths; `w` is its width. */
  d?: number;
  /** A picture laid on the model's top face (e.g. an ebru pattern on a blank sheet of paper), or the picture of a
   * `proc: "sheet"` (a flat picture lying on the page or floating on water). A path under /books/…. */
  decal?: string;
  /**
   * For `proc: "sahne"`: a second backdrop for the same page (the inside of the shop after the family went in): `decal`
   * is its picture, standing where the page's backdrop stands, `ground` the floor printed in front of it. It starts
   * faded out (`op: 0`) and the "fadeIn" act brings it in over the page's own backdrop.
   */
  ground?: string;
  /** With `id`: how much the thing shows at the start (0 faded out … 1, the default); "fadeIn"/"fadeOut" change it. */
  op?: number;
  /** For `proc: "sheet"`: a drawing on paper (matte), not a wet ebru sheet. */
  paper?: boolean;
  /** For `proc: "sheet"`: a see-through picture laid over another sheet (only what is drawn on it shows). */
  layer?: boolean;
  /** Tip the model forwards (degrees around its left–right axis): 90 stands a flat sheet up, facing the reader. */
  pitch?: number;
  /** Height above the page, e.g. a teapot standing on a table model. */
  y?: number;
  /** Turn, in degrees (0 faces the reader). */
  rotY?: number;
  /** Animation clip name (or part of it, e.g. "talk"), or "none" to stand still. */
  anim?: string;
  /** Walk from (x, z) to this point, playing the walk clip, then switch to `anim` (or idle). */
  walkTo?: [number, number];
  /** Keep walking back and forth between the start and `walkTo` (for animals). */
  patrol?: boolean;
  /** Clip used while walking (default "walk"; "run" makes a character run). */
  walkAnim?: string;
  /** Walking speed in page widths per second (default 0.11). */
  speed?: number;
  /** Turn to face this angle (degrees) after walking. */
  endRotY?: number;
  /** Seconds to wait before appearing. */
  delay?: number;
  /** Colour the model, e.g. "#D07A45" turns a grey pot into a copper cauldron. */
  tint?: string;
  /** A name for beats: a magic thing that takes part in the story (appear, rise, ring, shine … in three/acts.ts). */
  id?: string;
  /** With `id`: not there until a beat makes it appear or rise. */
  hidden?: boolean;
  /** For `proc: "panel"`: "bottom" turns and tilts it about the middle of its bottom edge (a shadow puppet), not the left edge. */
  pivot?: 'left' | 'bottom' | 'center';
  /** For `proc: "panel"`: not shaded by the lights, glowing as if lit from behind (a puppet on the lit screen). */
  unlit?: boolean;
  /** For `proc: "panel"`: stretch the picture's height by this much (a strip of soil made taller). */
  sy?: number;
  /** For `proc: "panel"`: a thin stick down from its middle (a shadow puppet held in the hand). */
  stick?: boolean;
  /** For `proc: "bubble"`: true when x, y is the speaker's head, so the tail's tip sits there and points at them. */
  tail?: boolean;
  /** For `proc: "bubble"`: the words in a speech bubble (a greeting floating in the air), and its colour; for
   * `proc: "writing"`: words written in crayon at the bottom right of a w × d see-through layer (a date under a drawing). */
  label?: string;
  color?: string;
  /** With `id`: a magic thing (a story wonder): a golden glow behind it, twinkles, a sparkle trail when it moves. */
  magic?: boolean;
  /** With `id`: starts this far from its place ([x, y, z] in page widths) until a beat moves it (e.g. the sun rising). */
  from?: [number, number, number];
  /** A table: things put down above it land on its top, this far up its height (0..1). */
  top?: number;
  /** Gentle life for still objects: trees sway, a pot wobbles, a lantern swings, a plant breathes. */
  fx?: 'sway' | 'wobble' | 'swing' | 'breathe' | 'bob' | 'spin' | 'grow' | 'wave' | 'glide' | 'float' | 'peck' | 'wheel' | 'rainfall' | 'flowX' | 'scrollX';
}

/** A 3D object on the reading table, around the book (world units, the book is 2 wide). */
export interface TableModel {
  /** A GLB model (the culture objects of the home shelf are in /models/culture). */
  src: string;
  word?: string;
  x: number;
  z: number;
  h: number;
  w?: number;
  rotY?: number;
  /** Steam rising from a hot drink. */
  steam?: boolean;
}

/** A character on a page and how it starts. */
export interface CastMember {
  id: string;
  x: number;
  z: number;
  /** Height above the page (e.g. lying on a bed). */
  y?: number;
  rotY?: number;
  /** Starting pose: "stand", "lying", "sitBed" … (see POSES in three/acts.ts). */
  pose?: string;
  /** 0 = standing, 1 = lying on its back. */
  lie?: number;
  eyes?: number;
  look?: string | null;
  /** Something in the hands from the start (see HELD in three/props.ts). */
  hold?: string;
  /** Acts inside the tablet screen (a video call) instead of on the page. */
  screen?: boolean;
  /** Not there until a beat brings it in ("enter": comes out of a door, behind something). Toy characters. */
  hidden?: boolean;
  /** Wears an apron from the start (toy characters; the "wearApron" act puts it on). */
  apron?: boolean;
  /**
   * Sitting inside something (a car): nothing of the character shows below this height over the page (in the same
   * units as `y`), as if hidden by the car's sides, until it stands up (the "stand" act).
   */
  clip?: number;
  /** Another model for the same character on this page (anne in her kitchen apron). */
  model?: string;
}

export interface PageAudio {
  src: string;
  /** Start time in seconds of every word token, in reading order (and one more: when the last word ends). */
  marks: number[];
  /** End time in seconds of every word token, so a single tapped word can be heard in the narrator's voice. */
  ends?: number[];
}

export interface PageData {
  id: string;
  scene: string;
  title: Bi;
  text: Bi;
  culture?: Bi;
  /** Optional image-based layers; when missing the procedural scene is used. */
  layers?: LayerSpec[];
  /** Optional 3D models (GLB) on the pop-up, e.g. animals or characters. */
  models?: PageModel[];
  /** Story characters (rigged 3D models) acting on this page. */
  cast?: CastMember[];
  /** What the characters do, in story order; each beat starts at its cue word. */
  beats?: import('./three/acts').Beat[];
  /** Named spots the characters can look at or walk to: [x, y, z] in page coordinates (like models). */
  spots?: Record<string, [number, number, number]>;
  /** Soft sounds of the place under the page: birds (morning, a village) or crickets (night). */
  ambience?: 'birds' | 'crickets' | 'home' | 'kitchen' | 'village' | 'market' | 'school' | 'hall' | 'sea';
  /** Little lives on the page (see three/life.ts); without it they come from the ambience. An empty list: none. */
  life?: ('butterflies' | 'birds' | 'fireflies' | 'motes' | 'gulls' | 'petals' | 'leaves' | 'snow')[];
  /** Optional recorded narration. */
  audio?: PageAudio;
}

export interface QuizItem {
  q: Bi;
  options: Bi[];
  answer: number;
  page?: string;
}

export interface ValueHuntItem {
  page: string;
  answer: string;
  options: string[];
  why: Bi;
}

export interface Book {
  id: string;
  title: string;
  titleEn: string;
  culture: Bi;
  summary: Bi;
  values: string[];
  pages: PageData[];
  /**
   * The book's own music (see sfx.ts): an MP3 whose first `loop` seconds repeat; the rest is the reverb tail that
   * overlaps the next round, so it loops without a seam.
   */
  music?: { src: string; loop: number; gain?: number };
  glossary: Record<string, { en: string; icon?: string }>;
  quiz: QuizItem[];
  valueHunt: ValueHuntItem[];
  family: { task: Bi; talk: Bi[] };
  /** Culture objects on the reading table (defaults to a tea set and simit). */
  table?: TableModel[];
  /** Book cover colour in the reader. */
  coverColor?: string;
  /** The characters move as whole toys (hop, turn, lean, squash) instead of bending (see three/toy.ts). */
  toyCast?: boolean;
}

export interface BookListing {
  id: string;
  status: 'ready' | 'soon';
  title: string;
  titleEn: string;
  pages?: number;
  values: string[];
  blurb: Bi;
  /** The wall carpet shown while this book is chosen: a kilim motif and colours, or a picture (`src`, see public/halilar). */
  carpet?: { motif: string; field?: string; border?: string; src?: string; inset?: [number, number, number, number] };
  /** An animated 3D character that stands next to the book on the home shelf. */
  hero?: string;
  /**
   * The cover: drawn in code (`art`), or a picture (`src`, in the book's folder). `model` is a sculpted 3D book
   * (GLB) shown on the home shelf, and `live` says which parts of its cover move (see home3d/livingCover.ts).
   */
  cover: { art: string; color?: string; motif?: string; src?: string; /** false: the painting in `src` has no title, so the site frames it and writes the title. */ titled?: boolean; model?: string; /** The sculpted cover is a shadow box without a book of its own around it (a frame standing free, a tilted frame, a deep box): it is pressed thin and set into a book (back cover, spine and page edges), so it stands on the shelf like the others. */ shell?: boolean; /** For a sculpted cover whose painting has its title in it: a painting without one (a page's backdrop) to stand behind the figures. */ scene?: string; live?: import('./home3d/livingCover').LiveCover };
}
