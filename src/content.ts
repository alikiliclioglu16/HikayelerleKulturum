import type { CultureDef } from './home3d/homeScene';
import type { Book, BookListing } from './types';
import { drawArtCover, drawCover, drawTitleCard } from './art/scenes';

const books = new Map<string, Promise<Book>>();
let listing: Promise<BookListing[]> | null = null;

export function loadListing(): Promise<BookListing[]> {
  listing ??= fetch('/books/index.json')
    .then((r) => {
      if (!r.ok) throw new Error('Kitap listesi yüklenemedi');
      return r.json();
    })
    .then((d: { books: BookListing[] }) => d.books);
  return listing;
}

export function loadBook(id: string): Promise<Book> {
  if (!books.has(id)) {
    books.set(
      id,
      fetch(`/books/${id}/book.json`).then((r) => {
        if (!r.ok) throw new Error('Kitap bulunamadı');
        return r.json();
      }),
    );
  }
  return books.get(id)!;
}

let culture: Promise<CultureDef[]> | null = null;
export function loadCulture(): Promise<CultureDef[]> {
  culture ??= fetch('/culture/items.json')
    .then((r) => {
      if (!r.ok) throw new Error('Kültür rafı yüklenemedi');
      return r.json();
    })
    .then((d: { items: CultureDef[] }) => d.items);
  return culture;
}

let fontsReady: Promise<unknown> | null = null;
export function fonts() {
  fontsReady ??= Promise.all([
    document.fonts.load('600 80px "DynaPuff"', 'Bayram Sabahı ğüşıöçİŞĞ'),
    document.fonts.load('20px "Andika"', 'ğüşıöç'),
    document.fonts.load('700 20px "Andika"', 'ğüşıöç'),
  ]).catch(() => undefined);
  return fontsReady;
}

const covers = new Map<string, HTMLCanvasElement>();

/** A cover as a canvas. Uses the image in `cover.src` when a book has real cover art. */
export async function coverCanvas(b: BookListing, px = 700): Promise<HTMLCanvasElement> {
  const key = `${b.id}:${px}`;
  const hit = covers.get(key);
  if (hit) return hit;
  await fonts();
  let c: HTMLCanvasElement;
  if (b.cover.src) {
    const img = new Image();
    img.src = `/books/${b.id}/${b.cover.src}`;
    await img.decode();
    if (b.cover.titled === false) c = drawArtCover(img, b.title, b.cover.color ?? '#1FA4A0', px);
    else {
      c = document.createElement('canvas');
      c.width = px;
      c.height = Math.round(px * 1.36);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    }
  } else {
    c = drawCover(b.cover.art, b.title, { color: b.cover.color, motif: b.cover.motif }, px);
  }
  covers.set(key, c);
  return c;
}

/**
 * For a sculpted (diorama) cover: the painted cover without its title, the scene behind the figures, and the title
 * on a clear card that hangs in front of them.
 */
export async function dioramaCanvases(b: BookListing, px = 700): Promise<{ backdrop: HTMLCanvasElement; title: HTMLCanvasElement }> {
  await fonts();
  let backdrop: HTMLCanvasElement;
  if (b.cover.scene || b.cover.src) {
    const img = new Image();
    img.src = `/books/${b.id}/${b.cover.scene ?? b.cover.src}`;
    await img.decode();
    if (b.cover.titled === false || b.cover.scene) backdrop = drawArtCover(img, b.title, b.cover.color ?? '#1FA4A0', px, false);
    else {
      // a painted cover with its own title: the title card hangs in front of it
      backdrop = document.createElement('canvas');
      backdrop.width = px;
      backdrop.height = Math.round(px * 1.36);
      backdrop.getContext('2d')!.drawImage(img, 0, 0, backdrop.width, backdrop.height);
    }
  } else backdrop = drawCover(b.cover.art, b.title, { color: b.cover.color, motif: b.cover.motif, noTitle: true }, px);
  return { backdrop, title: drawTitleCard(b.title, px) };
}

/** Copy a cached canvas so it can be placed in the page more than once. */
export function cloneCanvas(src: HTMLCanvasElement, label: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.drawImage(src, 0, 0);
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', label);
  return c;
}
