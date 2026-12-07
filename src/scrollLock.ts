import { useEffect } from 'react'

// While a sheet is open, the page behind must not move: on a phone, a swipe in the sheet's list otherwise scrolls the
// page underneath. Pinning the body (and putting it back at the same place) is what works on iOS Safari too.
let locks = 0, savedY = 0
export function useScrollLock() {
  useEffect(() => {
    const b = document.body
    if (locks++ === 0) {
      savedY = window.scrollY
      Object.assign(b.style, { position: 'fixed', top: `-${savedY}px`, left: '0', right: '0', overflow: 'hidden' })
    }
    return () => {
      if (--locks > 0) return
      Object.assign(b.style, { position: '', top: '', left: '', right: '', overflow: '' })
      window.scrollTo(0, savedY)
    }
  }, [])
}
