import { useState, useRef, useSyncExternalStore, type PointerEvent } from 'react'
import {
  Minus,
  Plus,
  Scan,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Check,
  X,
  GitFork,
} from 'lucide-react'
import { strategy, branches, type Run, type Attempt } from '../shared.ts'
import { StrategyIcon } from './common.tsx'

type Props = {
  run?: Run
  demo: boolean
  paused: boolean
  toggle: () => void
  inspect: (a?: Attempt, branch?: number) => void
  create: () => void
}
const curve = (x: number, y: number, x2: number, y2: number) =>
  'M' +
  x +
  ' ' +
  y +
  ' C' +
  (x + (x2 - x) * 0.58) +
  ' ' +
  y +
  ', ' +
  (x + (x2 - x) * 0.42) +
  ' ' +
  y2 +
  ', ' +
  x2 +
  ' ' +
  y2
const small = matchMedia('(max-width: 740px)')
function subscribe(cb: () => void) {
  small.addEventListener('change', cb)
  return () => small.removeEventListener('change', cb)
}
export function Graph({ run: r, demo, paused, toggle, inspect, create }: Props) {
  const [scale, zoom] = useState(1),
    [pan, move] = useState({ x: 0, y: 0 }),
    [wide, expand] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const count = demo ? 3 : r?.agents || 3
  const compact = useSyncExternalStore(subscribe, () => small.matches)
  const height = compact ? Math.max(226, count * 70) : Math.max(310, count * 93)
  const [w, rootX, rootRight, midX, tipX] = compact
    ? [408, 6, 111, 161, 382]
    : [930, 42, 235, 379, 755]
  const ratio = compact ? 0.74 : 1
  const running = r?.status === 'Running' && !paused
  const reset = () => {
    move({ x: 0, y: 0 })
    zoom(1)
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as Element).closest('button,[role=button]')) return
    drag.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const hit = (label: string, fn: () => void) => ({
    tabIndex: 0,
    role: 'button',
    'aria-label': label,
    onClick: fn,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        fn()
      }
    },
  })
  return (
    <section
      ref={ref}
      className={'panel graph ' + (wide ? 'expanded' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') expand(false)
      }}
    >
      <div className="panelHead">
        <h2>Proof search</h2>
        {r && (
          <span className={'indicator ' + (running || r.status === 'Verified' ? 'green' : '')}>
            <i />
            {paused ? 'Paused' : r.status}
          </span>
        )}
        <div className="end actions">
          {r && (running || paused) && (
            <button className="square" aria-label={running ? 'Pause' : 'Resume'} onClick={toggle}>
              {running ? <Pause /> : <Play />}
            </button>
          )}
          <button
            className="square"
            aria-label={wide ? 'Collapse graph' : 'Expand graph'}
            onClick={() => {
              expand(!wide)
              reset()
            }}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      {r ? (
        <div
          className="canvas"
          onPointerDown={start}
          onPointerMove={(e) => {
            if (drag.current) move({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y })
          }}
          onLostPointerCapture={() => (drag.current = null)}
          onPointerUp={() => (drag.current = null)}
        >
          <div className="viewport">
            <svg
              viewBox={'0 0 ' + w + ' ' + height}
              style={{
                transform: 'translate(' + pan.x + 'px,' + pan.y + 'px) scale(' + scale + ')',
              }}
              className={running ? 'flow' : ''}
            >
              <defs>
                <linearGradient id="box" x2="0" y2="1">
                  <stop stopColor="#262533" />
                  <stop offset="1" stopColor="#1b1d24" />
                </linearGradient>
                <linearGradient id="tile" x2="1" y2="1">
                  <stop stopColor="#815db6" />
                  <stop offset="1" stopColor="#63458f" />
                </linearGradient>
              </defs>
              {branches.slice(0, count).map((_, i) => {
                const name = strategy(r, i)
                const y = (height / count) * (i + 0.5)
                const attempts = r.attempts.filter((a) => a.branch === i)
                const list = attempts.slice(-3)
                const spread = compact ? 22 : Math.min(39, (height / count - 30) / 2)
                return (
                  <g key={name}>
                    <path className="edge" d={curve(rootRight, height / 2, midX, y)} />
                    {list.map((a, j) => {
                      const lastY = y + spread * (j - (list.length - 1) / 2)
                      const active = a.state === 'active',
                        ok = a.state === 'verified'
                      return (
                        <g key={a.index}>
                          <path
                            className="edge"
                            d={curve(midX + 208 * ratio, y, tipX - 14 * ratio, lastY)}
                          />
                          <g
                            transform={'translate(' + tipX + ' ' + lastY + ') scale(' + ratio + ')'}
                            {...hit(name + ' attempt ' + a.index + ', ' + a.state, () =>
                              inspect(a, i),
                            )}
                          >
                            {active ? (
                              <>
                                <circle r="16" className="ring" />
                                <circle r="7" fill="#c8a2ff" className="pulse" />
                              </>
                            ) : (
                              <>
                                <circle
                                  r="14"
                                  fill={ok ? '#91f5bd' : '#505157'}
                                  stroke={ok ? '#afffd2' : '#b4b4bd'}
                                  strokeWidth="1.2"
                                />
                                {ok ? (
                                  <Check
                                    x="-8"
                                    y="-8"
                                    width="16"
                                    height="16"
                                    strokeWidth={2.6}
                                    color="#10372a"
                                  />
                                ) : (
                                  <X x="-8" y="-8" width="16" height="16" />
                                )}
                              </>
                            )}
                          </g>
                        </g>
                      )
                    })}
                    <g
                      transform={
                        'translate(' + midX + ' ' + (y - 21 * ratio) + ') scale(' + ratio + ')'
                      }
                      {...hit(name, () => inspect(undefined, i))}
                    >
                      <rect
                        width="208"
                        height="42"
                        rx="8"
                        fill="url(#box)"
                        stroke="#d4b8ee"
                        strokeWidth="1.35"
                      />
                      <svg x="17" y="10" width="22" height="22" viewBox="0 0 24 24">
                        <StrategyIcon i={i} />
                      </svg>
                      <text x="55" y="26.5">
                        {name}
                      </text>
                    </g>
                    {!compact && attempts.length > 3 && (
                      <text x="797" y={y + 5} className="mutedText">
                        +{attempts.length - 3} earlier
                      </text>
                    )}
                  </g>
                )
              })}
              <g
                transform={
                  'translate(' + rootX + ' ' + (height / 2 - 28 * ratio) + ') scale(' + ratio + ')'
                }
                {...hit(r.problem, () => inspect())}
              >
                <rect
                  width={compact ? 142 : 193}
                  height="56"
                  rx="10"
                  fill="url(#box)"
                  stroke="#ede1ff"
                  strokeWidth="1.65"
                />
                {!compact && (
                  <>
                    <rect x="19" y="11" width="34" height="34" rx="7" fill="url(#tile)" />
                    <text x="28" y="35" className="function">
                      ƒ
                    </text>
                  </>
                )}
                <text
                  x={compact ? 11 : 62}
                  y="35"
                  className="rootText"
                  style={{ fontSize: r.problem.length > 8 ? 18 : 20 }}
                >
                  {r.problem}
                </text>
              </g>
            </svg>
          </div>
          <div className="graphFooter">
            <div className="zoom">
              {[Minus, Plus, Scan].map((Icon, i) => (
                <button
                  key={i}
                  aria-label={['Zoom out', 'Zoom in', 'Fit graph'][i]}
                  onClick={() =>
                    i === 2 ? reset() : zoom(Math.min(2.6, Math.max(0.6, scale + (i ? 0.2 : -0.2))))
                  }
                >
                  <Icon />
                </button>
              ))}
            </div>
            <div className="legend">
              {['Active', 'Verified', 'Pruned'].map((n) => (
                <span key={n}>
                  <i />
                  {n}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="empty canvas">
          <GitFork />
          <h3>No local runs yet</h3>
          <button className="outline" onClick={create}>
            <Plus />
            New run
          </button>
        </div>
      )}
    </section>
  )
}
