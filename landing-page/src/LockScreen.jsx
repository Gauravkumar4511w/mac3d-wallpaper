// The Lock Screen section. The app can put a world on the Mac's own Lock
// Screen and screen saver, with widgets (mac app/Sources/LockWidgets.swift).
// This shows it live: the page's world behind a macOS-style clock and password
// field, with the app's widgets on frosted glass and the same settings to play
// with. The widgets show sample data; the app shows yours.
import { useEffect, useRef, useState } from 'react'
import { WorldVideo } from './WorldVideo.jsx'
import { useNow, hm } from './SceneView.jsx'
import './lockscreen.css'

const POSITIONS = [
  ['clock', 'Under the clock'],
  ['left', 'Left'],
  ['right', 'Right'],
]
const WIDGETS = [
  ['weather', 'Weather'],
  ['agenda', 'Today’s calendar'],
  ['message', 'Message'],
  ['name', 'World name'],
]
// hours from now, icon, °C
const HOURS = [
  [1, 'cloud-sun', 25],
  [2, 'sun', 26],
  [3, 'sun', 24],
  [4, 'cloud-sun', 23],
]
// hours from now, title, calendar colour
const EVENTS = [
  [1, 'Design review', '#ff9f0a'],
  [3, 'Lunch with Asha', '#30d158'],
  [6, 'Yoga', '#bf5af2'],
  [8, 'Call home', '#0a84ff'],
]

function Weather({ name }) {
  const cloud = <path d="M7.2 19h10.3a4 4 0 0 0 .5-7.97 5.6 5.6 0 0 0-10.7 1.3A3.35 3.35 0 0 0 7.2 19Z" fill="#fff" />
  const sun = (cx, cy, r) => (
    <g>
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <line
          key={a}
          x1={cx + Math.cos((a * Math.PI) / 180) * (r + 1.6)}
          y1={cy + Math.sin((a * Math.PI) / 180) * (r + 1.6)}
          x2={cx + Math.cos((a * Math.PI) / 180) * (r + 3.4)}
          y2={cy + Math.sin((a * Math.PI) / 180) * (r + 3.4)}
          stroke="#ffcc33"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ))}
      <circle cx={cx} cy={cy} r={r} fill="#ffcc33" />
    </g>
  )
  return (
    <svg className="ls-icon" viewBox="0 0 24 24" aria-hidden="true">
      {name === 'sun' && sun(12, 12, 4.6)}
      {name === 'cloud-sun' && (
        <>
          {sun(15.5, 8.5, 3.4)}
          {cloud}
        </>
      )}
    </svg>
  )
}

const at = (now, hours) => {
  const t = new Date(now)
  t.setMinutes(0, 0, 0)
  t.setHours(t.getHours() + hours)
  return t
}

export function LockScreen({ scene, kicker }) {
  const [pos, setPos] = useState('clock')
  const [on, setOn] = useState({ weather: true, agenda: true, message: true, name: true })
  const now = useNow()
  // the lock screen's layout size (see lockscreen.css) and the scale that fits it
  const screen = useRef(null)
  const [fit, setFit] = useState({ s: 0.5, compact: false })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width
      const compact = w < 600
      setFit({ s: w / (compact ? 860 : 1200), compact })
    })
    ro.observe(screen.current)
    return () => ro.disconnect()
  }, [])

  const cards = []
  if (on.weather)
    cards.push(
      <div className="ls-card ls-weather" key="weather">
        <span className="ls-place">
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M11 1 1 5.4l4.4.9.9 4.7Z" fill="currentColor" />
          </svg>
          Dehradun
        </span>
        <div className="ls-now">
          <b>24°</b>
          <Weather name="cloud-sun" />
        </div>
        <span className="ls-sub">Partly cloudy · H 27° L 15°</span>
        <div className="ls-hours">
          {HOURS.map(([h, icon, t]) => (
            <span key={h}>
              <small>{at(now, h).toLocaleTimeString(undefined, { hour: 'numeric' })}</small>
              <Weather name={icon} />
              <b>{t}°</b>
            </span>
          ))}
        </div>
      </div>,
    )
  if (on.agenda)
    cards.push(
      <div className="ls-card ls-agenda" key="agenda">
        <span className="ls-weekday">{now.toLocaleDateString(undefined, { weekday: 'long' })}</span>
        <b className="ls-day">{now.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</b>
        <ul>
          {EVENTS.slice(0, 3).map(([h, title, color]) => (
            <li key={title}>
              <i style={{ background: color }} />
              <small>{at(now, h).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</small>
              <span>{title}</span>
            </li>
          ))}
        </ul>
        <span className="ls-more">1 more today</span>
      </div>,
    )
  if (on.message)
    cards.push(
      <div className="ls-card ls-message" key="message">
        <p>If found, please call 555‑0123</p>
      </div>,
    )

  const date = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <section className="section" id="lock-screen">
      <div className="section-head" data-reveal>
        <span className="kicker">{kicker}</span>
        <h2>
          Lock your Mac. <span className="dim">The world keeps moving.</span>
        </h2>
        <p>
          Put any world on your Mac’s own Lock Screen and screen saver, behind macOS’s clock and password, with widgets
          for the weather, your day and a note. Unlocking works just as it always has.
        </p>
      </div>

      <div className="ls" data-reveal>
        <div className="ls-device">
          <div
            ref={screen}
            className={`ls-screen pos-${pos}`}
            role="img"
            aria-label={`A Mac Lock Screen showing ${scene.name}, with the clock, ${fit.compact ? Math.min(2, cards.length) : cards.length} widgets and the password field`}
          >
            <WorldVideo key={scene.id} scene={scene} variant="hd" className="fade-in" />
            <div className={`ls-ui ${fit.compact ? 'compact' : ''}`} style={{ '--s': fit.s }} aria-hidden="true">
              <div className="ls-clock">
                <span>{date}</span>
                <b>{hm(now)}</b>
              </div>
              {cards.length > 0 && (
                <div className="ls-cards" key={pos}>
                  {cards.map((c, i) => (
                    <div className="ls-slot" style={{ '--i': i }} key={c.key}>
                      {c}
                    </div>
                  ))}
                </div>
              )}
              {on.name && (
                <div className="ls-caption">
                  <b>{scene.name}</b>
                  <span>{scene.tag}</span>
                </div>
              )}
              <div className="ls-login">
                <span className="ls-avatar" />
                <span className="ls-pass">Enter Password</span>
              </div>
            </div>
          </div>
          <div className="ls-stand" aria-hidden="true" />
        </div>

        <div className="ls-controls" aria-label="Try the app’s Lock Screen settings">
          <div className="ls-seg" role="group" aria-label="Widget position">
            {POSITIONS.map(([id, label]) => (
              <button type="button" key={id} aria-pressed={pos === id} onClick={() => setPos(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="ls-toggles">
            {WIDGETS.map(([id, label]) => (
              <button
                type="button"
                key={id}
                className="ls-toggle"
                role="switch"
                aria-checked={on[id]}
                onClick={() => setOn((o) => ({ ...o, [id]: !o[id] }))}
              >
                {label}
                <i aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="ls-points" data-reveal>
        <div>
          <b>The real Lock Screen</b>
          <span>Not a window on top: macOS keeps its clock, your password and Touch ID.</span>
        </div>
        <div>
          <b>Your screen saver too</b>
          <span>Follows your desktop’s world, or keeps one of its own.</span>
        </div>
        <div>
          <b>Private</b>
          <span>The forecast is for the city you pick. Calendar events never leave your Mac.</span>
        </div>
      </div>
      <p className="req ls-req">macOS 26 Tahoe or later · included free · the widgets above show sample data</p>
    </section>
  )
}
