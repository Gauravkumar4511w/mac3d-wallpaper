// Opens the first-launch guide (OpenGuide.jsx) from anywhere on the page.
export const OPEN_GUIDE_EVENT = 'mac3d:open-guide'
export const openGuide = (downloading = false) =>
  window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT, { detail: { downloading } }))
