/**
 * Phones (iOS above all) may take the 3D drawing surface away when memory runs short or the app was in the
 * background for long; the picture would then freeze or go black. When that happens the page is opened again,
 * so the child sees the shelf or the book page they were on, not a dead screen.
 */
function reload() {
  // never in a loop: once in 20 seconds at most
  try {
    const last = Number(sessionStorage.getItem('glReload') || 0);
    if (Date.now() - last < 20000) return;
    sessionStorage.setItem('glReload', String(Date.now()));
  } catch {
    /* storage may be blocked: reload once anyway */
  }
  location.reload();
}

/**
 * Watch a scene's drawing surface. Returns `release`, called when the scene is closed: a surface given back on
 * purpose (or one the browser takes from a closed scene) must not reload the page.
 */
export function guardContext(canvas: HTMLCanvasElement) {
  let timer = 0;
  let released = false;
  const lost = (e: Event) => {
    if (released || !canvas.isConnected) return;
    e.preventDefault();
    window.clearTimeout(timer);
    // wait for the browser to give it back; if it does not, reload anyway
    timer = window.setTimeout(() => {
      if (!released && canvas.isConnected) reload();
    }, 2500);
  };
  const restored = () => {
    window.clearTimeout(timer);
    if (!released && canvas.isConnected) reload();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  return () => {
    released = true;
    window.clearTimeout(timer);
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
  };
}

/** True when this browser can draw the 3D scenes at all. */
export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
