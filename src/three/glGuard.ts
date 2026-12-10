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

export function guardContext(canvas: HTMLCanvasElement) {
  let timer = 0;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    window.clearTimeout(timer);
    // wait for the browser to give it back; if it does not, reload anyway
    timer = window.setTimeout(reload, 2500);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    window.clearTimeout(timer);
    reload();
  });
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
