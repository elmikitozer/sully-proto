// The app should feel like a native app on phones: the page itself never zooms.
// The viewport meta (user-scalable=no) and `touch-action: pan-x pan-y` on html/body cover Android
// and most browsers (touch-action also turns off double-tap zoom). iOS Safari ignores user-scalable=no, so we also cancel its pinch gestures here.
// The map keeps zooming: it reads raw pointer events (touch-action: none) and its own wheel handler.
const inMap = (t: EventTarget | null) => t instanceof Element && !!t.closest('.map')

export function lockPageZoom() {
  // iOS Safari pinch (gesture* events are WebKit-only). Pointer events still reach the map.
  const stop = (e: Event) => e.preventDefault()
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, stop, { passive: false })

  // Any other two-finger pinch outside the map.
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1 && !inMap(e.target)) e.preventDefault()
  }, { passive: false })

  // Trackpad pinch / ctrl+wheel over the map zooms the map only, not the page.
  document.addEventListener('wheel', (e) => {
    if (e.ctrlKey && inMap(e.target)) e.preventDefault()
  }, { passive: false })
}
