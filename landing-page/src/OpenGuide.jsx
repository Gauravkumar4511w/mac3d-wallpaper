import { useEffect, useRef, useState } from 'react'
import { OPEN_GUIDE_EVENT } from './open-guide.js'

/* How to open the app the first time, step by step with small drawings of what
   macOS shows. The app isn't notarized yet, so macOS blocks the first launch of
   a browser download until the person approves it. It opens on its own when a
   Download button is clicked, and from the "here's how" links. */

// opens System Settings at Privacy & Security (Security & Privacy on macOS 12);
// the browser asks first
const PRIVACY_SETTINGS = 'x-apple.systempreferences:com.apple.preference.security'

const AppIcon = () => <img className="og-app" src="/icon.svg" alt="" />

/* The drawings: rough, small versions of the macOS screens, with the thing to
   click ringed. Decorative: the step text says the same. */
function Art({ kind }) {
  if (kind === 'drag') {
    return (
      <div className="og-art og-drag" aria-hidden="true">
        <span className="og-tile">
          <AppIcon />
          <small>mac3D Wallpaper</small>
        </span>
        <svg className="og-arrow" viewBox="0 0 40 16">
          <path d="M2 8h32m-6-6 6 6-6 6" />
        </svg>
        <span className="og-tile">
          <span className="og-folder">
            <svg viewBox="0 0 24 24">
              <path d="M12 5 5 19h3l1.6-3.4h4.8L16 19h3L12 5Zm-1.3 8L12 10l1.3 3h-2.6Z" />
            </svg>
          </span>
          <small>Applications</small>
        </span>
      </div>
    )
  }
  if (kind === 'blocked' || kind === 'confirm') {
    const blocked = kind === 'blocked'
    return (
      <div className="og-art" aria-hidden="true">
        <div className="og-alert">
          <AppIcon />
          <b>{blocked ? '“mac3D Wallpaper” Not Opened' : 'Are you sure you want to open it?'}</b>
          <span className="og-lines">
            <i />
            <i />
          </span>
          {blocked ? (
            <span className="og-buttons og-stack">
              <span className="og-btn">Move to Trash</span>
              <span className="og-btn og-blue og-ring">Done</span>
            </span>
          ) : (
            <span className="og-buttons">
              <span className="og-btn">Cancel</span>
              <span className="og-btn og-blue og-ring">Open</span>
            </span>
          )}
        </div>
      </div>
    )
  }
  if (kind === 'settings') {
    return (
      <div className="og-art" aria-hidden="true">
        <div className="og-settings">
          <span className="og-side">
            <i />
            <i />
            <span className="og-pill">Privacy &amp; Security</span>
            <i />
          </span>
          <span className="og-pane">
            <small>Security</small>
            <span className="og-row">
              <span>“mac3D Wallpaper” was blocked to protect your Mac.</span>
              <span className="og-btn og-ring">Open Anyway</span>
            </span>
          </span>
        </div>
      </div>
    )
  }
  // kind === 'menu': the Control-click menu on the app in Applications
  return (
    <div className="og-art og-menu-art" aria-hidden="true">
      <span className="og-tile">
        <AppIcon />
        <small>mac3D Wallpaper</small>
      </span>
      <span className="og-menu">
        <span className="og-item og-on og-ring">Open</span>
        <span className="og-item">Show Package Contents</span>
        <span className="og-item">Move to Trash</span>
      </span>
    </div>
  )
}

// Chromium browsers can tell the real macOS version (the user agent string
// always says 10.15); elsewhere the guide starts on macOS 15, the common case.
async function detectOldMac() {
  const ua = navigator.userAgentData
  if (ua?.platform !== 'macOS' || !ua.getHighEntropyValues) return false
  try {
    const { platformVersion } = await ua.getHighEntropyValues(['platformVersion'])
    const major = parseInt(platformVersion, 10)
    return major >= 12 && major < 15
  } catch {
    return false
  }
}

export function OpenGuide({ terminal }) {
  const dialog = useRef(null)
  const [downloading, setDownloading] = useState(false)
  const [mac, setMac] = useState('new') // 'new': macOS 15 and later; 'old': 12 to 14

  useEffect(() => {
    const show = (e) => {
      setDownloading(Boolean(e.detail?.downloading))
      if (!dialog.current || dialog.current.open) return
      dialog.current.showModal()
      // focus the card rather than the first button (the ×), so no focus ring shows on open
      dialog.current.querySelector('.pro-thanks-card')?.focus()
    }
    window.addEventListener(OPEN_GUIDE_EVENT, show)
    detectOldMac().then((old) => old && setMac('old'))
    return () => window.removeEventListener(OPEN_GUIDE_EVENT, show)
  }, [])

  const close = () => dialog.current?.close()

  const steps =
    mac === 'new'
      ? [
          [
            'blocked',
            'Open it once',
            <>
              Open mac3D Wallpaper. macOS says it can’t verify the app, because it isn’t notarized by Apple yet. Click{' '}
              <b>Done</b>.
            </>,
          ],
          [
            'settings',
            'Allow it',
            <>
              Open <b>System Settings → Privacy &amp; Security</b>, scroll down to Security and click{' '}
              <b>Open Anyway</b> next to mac3D Wallpaper. Confirm with your password or Touch ID.
              <a className="btn ghost small og-settings-link" href={PRIVACY_SETTINGS}>
                Open Privacy &amp; Security
              </a>
            </>,
          ],
        ]
      : [
          [
            'menu',
            'Open it once',
            <>
              In Applications, Control-click (or right-click) <b>mac3D Wallpaper</b> and choose <b>Open</b>.
            </>,
          ],
          [
            'confirm',
            'Allow it',
            <>
              macOS asks if you’re sure, because the app isn’t notarized by Apple yet. Click <b>Open</b>.
            </>,
          ],
        ]

  return (
    // closing by clicking the backdrop: the click lands on the <dialog> itself
    <dialog
      className="pro-thanks open-guide"
      ref={dialog}
      aria-labelledby="open-guide-title"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="pro-thanks-card" tabIndex={-1}>
        <button type="button" className="pro-thanks-x" onClick={close} aria-label="Close">
          ×
        </button>
        <span className="kicker">{downloading ? 'Your download has started' : 'First launch'}</span>
        <h2 id="open-guide-title">Open it in three steps.</h2>

        <div className="og-tabs" role="group" aria-label="Your macOS version">
          {[
            ['new', 'macOS 15 or later'],
            ['old', 'macOS 12 to 14'],
          ].map(([v, label]) => (
            <button key={v} type="button" aria-pressed={mac === v} onClick={() => setMac(v)}>
              {label}
            </button>
          ))}
        </div>

        <ol className="og-steps">
          {[
            [
              'drag',
              'Install',
              <>
                Open <b>mac3D-Wallpaper.dmg</b> from your Downloads and drag the app onto <b>Applications</b>.
              </>,
            ],
            ...steps,
          ].map(([kind, title, text], i) => (
            <li key={`${mac}-${kind}`}>
              <Art kind={kind} />
              <div className="og-text">
                <span className="og-num">{i + 1}</span>
                <b className="og-title">{title}</b>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <p className="og-once">You only do this once. After that it opens like any other app.</p>

        <div className="og-alt">
          <p>Rather skip the approval? Paste this into Terminal instead, and it installs and opens the app:</p>
          {terminal}
        </div>

        <button type="button" className="btn primary og-done" onClick={close}>
          Got it
        </button>
      </div>
    </dialog>
  )
}
