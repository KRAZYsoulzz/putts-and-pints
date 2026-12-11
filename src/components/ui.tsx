import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { draftAfterScoreSave, commitScoreEdit, type ScoreEdit } from '../lib/score-edit'
import { parseMoney } from '../lib/validation'
import { DIVISION_LABEL, DIVISIONS, type Division } from '../lib/types'

export const money = (n: number) =>
  (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })

export const fmtDate = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

export function PageHead({ eyebrow, title, children }: { eyebrow?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="display page-title">{title}</h1>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  )
}

export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T
  options: { value: T; label: ReactNode; count?: number }[]
  onChange: (v: T) => void
  label?: string
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}{o.count != null && <span className="count">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function DivisionSeg({ value, onChange, counts }: {
  value: Division; onChange: (d: Division) => void; counts?: Record<Division, number>
}) {
  return <Seg label="Division" value={value} onChange={onChange}
    options={DIVISIONS.map(d => ({ value: d, label: DIVISION_LABEL[d], count: counts?.[d] }))} />
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
    className={`toggle ${on ? 'on' : ''}`} onClick={() => { if (!disabled) onChange(!on) }} />
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

let scrollLocks = 0
function lockPageScroll() {
  scrollLocks += 1
  if (scrollLocks === 1) document.body.style.overflow = 'hidden'
  return () => {
    scrollLocks = Math.max(0, scrollLocks - 1)
    if (scrollLocks === 0) document.body.style.overflow = ''
  }
}

function topDialog(root: HTMLElement) {
  const dialogs = document.querySelectorAll('[role="dialog"]')
  return dialogs.length > 0 && dialogs[dialogs.length - 1] === root
}

export function Dialog({ title, onClose, children, footer, layer = 'base', wide = false }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode
  /** Confirmations stack above the dialog that opened them. */
  layer?: 'base' | 'top'
  wide?: boolean
}) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  useEffect(() => {
    const root = dialogRef.current
    if (!root) return
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const unlock = lockPageScroll()
    const focusable = () => Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => !el.hasAttribute('disabled'))
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (active instanceof HTMLElement && root.contains(active) && active !== root) return
      const items = focusable()
      ;(items[0] ?? root).focus()
    })
    const onKey = (e: KeyboardEvent) => {
      if (!topDialog(root)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = focusable()
      if (items.length === 0) {
        e.preventDefault()
        root.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || active === root || !root.contains(active))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKey)
      unlock()
      previouslyFocused?.focus()
    }
  }, [])

  return (
    <div className={`scrim${layer === 'top' ? ' scrim-top' : ''}`} onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className={`dialog${wide ? ' dialog-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="dialog-head">
          <h2 id={titleId} className="display dialog-title">{title}</h2>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  )
}

/** Floating menu anchored at a point; closes on outside click / Escape. */
export function Menu({ x, y, onClose, children }: { x: number; y: number; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })
  useEffect(() => {
    const root = ref.current
    const items = () => Array.from(root?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
    const close = (e: Event) => { if (!root?.contains(e.target as Node)) onCloseRef.current() }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
      const buttons = items()
      if (buttons.length === 0) return
      e.preventDefault()
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'ArrowDown' ? (current + 1) % buttons.length
        : e.key === 'ArrowUp' ? (current <= 0 ? buttons.length - 1 : current - 1)
        : e.key === 'Home' ? 0
        : buttons.length - 1
      buttons[next]?.focus()
    }
    const onScroll = () => onCloseRef.current()
    items()[0]?.focus()
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', key)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [])
  const left = Math.max(8, Math.min(x, window.innerWidth - 240))
  const top = Math.max(8, Math.min(y, window.innerHeight - 320))
  const items = Children.map(children, child => {
    if (!isValidElement(child) || child.type !== 'button') return child
    return cloneElement(child as ReactElement<{ role?: string; type?: string }>, { role: 'menuitem', type: 'button' })
  })
  return <div ref={ref} className="menu" style={{ left, top }} role="menu" aria-label="Awards">{items}</div>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><div className="display">{title}</div>{children}</div>
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

/**
 * Dollar field that keeps what you're typing until you leave it.
 * Saving on every keystroke raced the live refetch and dropped or repeated digits.
 * Negatives are refused unless `allowNegative` (pot adjustments) is set.
 */
export function MoneyInput({ value, onChange, onReject, onEdit, allowNegative = false, silentInvalid = false, ...rest }: {
  value: number
  onChange: (n: number) => void
  /** Shown by the parent when a blur is rejected. Cleared when the director types again. */
  onReject?: (message: string) => void
  /** The director focused the field or changed the draft. */
  onEdit?: () => void
  allowNegative?: boolean
  /** Payout fields revert to the last saved amount, so a message about the rejected number would be stale. */
  silentInvalid?: boolean
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shown = draft ?? (Number.isFinite(value) ? String(value) : '')

  const reject = (message: string) => {
    setDraft(null)
    if (silentInvalid) {
      setError(null)
      onReject?.('')
      return
    }
    setError(onReject ? null : message)
    onReject?.(message)
  }

  const commit = (raw: string) => {
    const parsed = parseMoney(raw, allowNegative)
    if (!parsed.ok) {
      reject(parsed.error)
      return
    }
    setError(null)
    onReject?.('')
    setDraft(null)
    if (parsed.value !== value) onChange(parsed.value)
  }

  return (
    <div>
      <div className="input-money">
        <input
          className="input num"
          type="text"
          inputMode="decimal"
          value={shown}
          onFocus={e => { setDraft(Number.isFinite(value) ? String(value) : ''); e.target.select() }}
          onChange={e => { setError(null); onReject?.(''); onEdit?.(); setDraft(e.target.value) }}
          onBlur={e => commit(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur() }}
          {...rest}
        />
      </div>
      {error && <small className="field-error">{error}</small>}
    </div>
  )
}

/** Score cell. Draft while focused; clamped into 0..max on blur or Enter so a negative never hits the database. */
export function ScoreInput({ value, max, disabled, onCommit, onDirty }: {
  value: number | null
  max: number
  disabled?: boolean
  onCommit: (n: number | null) => void | Promise<boolean | void>
  onDirty?: (dirty: boolean) => void
}) {
  const editRef = useRef<ScoreEdit>({ draft: null, enterAlreadySaved: false })
  const dirtyRef = useRef(false)
  const onDirtyRef = useRef(onDirty)
  useEffect(() => { onDirtyRef.current = onDirty }, [onDirty])
  useEffect(() => () => {
    if (dirtyRef.current) onDirtyRef.current?.(false)
  }, [])
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? (value ?? '')
  const savedText = value == null ? '' : String(value)

  const reportDirty = (nextDirty: boolean) => {
    dirtyRef.current = nextDirty
    onDirty?.(nextDirty)
  }

  const publish = (edit: ScoreEdit, typed: string, commit: number | null | undefined) => {
    editRef.current = edit
    setDraft(edit.draft)
    reportDirty(edit.draft != null && edit.draft !== savedText)
    if (commit === undefined) return
    const restore = () => {
      const next = { draft: draftAfterScoreSave(typed, false), enterAlreadySaved: false }
      editRef.current = next
      setDraft(next.draft)
      reportDirty(true)
    }
    let pending: void | Promise<boolean | void>
    try {
      pending = onCommit(commit)
    } catch (err) {
      restore()
      throw err
    }
    if (pending && typeof (pending as Promise<boolean | void>).then === 'function') {
      void (pending as Promise<boolean | void>).then(ok => {
        if (ok === false) restore()
      }, err => {
        restore()
        return Promise.reject(err)
      })
    }
  }

  const commitFrom = (source: 'enter' | 'blur') => {
    const typed = editRef.current.draft ?? ''
    const result = commitScoreEdit(editRef.current, value, max, source)
    publish(result.edit, typed, result.commit)
  }

  return (
    <input
      className={`score ${value === max ? 'perfect' : ''}`}
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      disabled={disabled}
      aria-label={`Score, 0 to ${max}`}
      value={shown}
      onFocus={e => {
        const edit = { draft: savedText, enterAlreadySaved: false }
        editRef.current = edit
        setDraft(edit.draft)
        reportDirty(false)
        e.target.select()
      }}
      onChange={e => {
        const edit = { draft: e.target.value, enterAlreadySaved: false }
        editRef.current = edit
        setDraft(edit.draft)
        reportDirty(e.target.value !== savedText)
      }}
      onBlur={() => commitFrom('blur')}
      onKeyDown={e => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
        e.preventDefault()
        commitFrom('enter')
        e.currentTarget.blur()
      }}
    />
  )
}
