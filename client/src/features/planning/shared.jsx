import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

// Dynamically measures the Firebase Auth emulator warning banner (if present in this tab)
// so fixed bottom bars never overlap it at narrow mobile widths. Returns 0 in production.
export function useBottomBannerOffset() {
  const [offset, setOffset] = useState(0)
  useEffect(() => {
    let resizeObserver = null
    const measure = () => {
      const el = document.querySelector('.firebase-emulator-warning')
      if (!el) {
        setOffset(0)
        return
      }
      const rect = el.getBoundingClientRect()
      setOffset(rect.height > 0 ? Math.ceil(rect.height) : 0)
    }
    const attach = () => {
      resizeObserver?.disconnect()
      const el = document.querySelector('.firebase-emulator-warning')
      if (el && typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(measure)
        resizeObserver.observe(el)
      }
      measure()
    }
    attach()
    const mutationObserver = new MutationObserver(attach)
    mutationObserver.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', measure)
    return () => {
      resizeObserver?.disconnect()
      mutationObserver.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return offset
}

export const sideLabels = {
  bride: "Bride's Side",
  groom: "Groom's Side",
  joint: 'Both Families',
}

export function allowedSides(memberSide) {
  if (memberSide === 'bride') return ['bride', 'joint']
  if (memberSide === 'groom') return ['groom', 'joint']
  return ['joint']
}

export const sideBadgeClass = (side) =>
  'whitespace-nowrap inline-block ' +
  (side === 'groom'
    ? 'bg-surface-container text-on-surface'
    : 'bg-primary-container text-on-primary-container')

export function eventStatusBadge(event) {
  if (event.status === 'cancelled')
    return ['Cancelled', 'bg-error-container text-on-error-container']
  if (event.status === 'completed')
    return ['Completed', 'bg-surface-container text-on-surface-variant']
  if (event.status === 'postponed')
    return ['Postponed', 'bg-warning-container text-on-warning-container']
  if (event.published) return ['Published', 'bg-success-container text-on-success-container']
  return ['Draft', 'bg-warning-container text-on-warning-container']
}

export const formatINR = (paise) =>
  paise == null
    ? '—'
    : new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      }).format(paise / 100)

export const formatDate = (value, zone = 'Asia/Kolkata') => {
  if (!value) return ''
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: zone,
  })
}

export const formatShortDate = (value, zone = 'Asia/Kolkata') => {
  if (!value) return ''
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: zone,
  })
}

export const formatTime = (value, zone = 'Asia/Kolkata') => {
  if (!value) return ''
  return new Date(value).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: zone,
  })
}

export function toLocalDateTimeInput(iso) {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const local = new Date(ms - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

export function toIsoFromLocal(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function Drawer({ open, title, subtitle, onClose, children }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close panel"
        onClick={onClose}
        className="fixed inset-0 bg-on-surface/35"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-outline-variant bg-surface-container-lowest shadow-xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-outline-variant px-6 py-4">
          <div className="min-w-0">
            <h2 className="font-sans text-lg font-semibold text-on-surface">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-on-surface-variant">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>
  )
}

export function Notice({ text, tone = 'success' }) {
  if (!text) return null
  const cls =
    tone === 'error'
      ? 'bg-error-container text-on-error-container'
      : 'bg-primary-container text-on-primary-container'
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border border-outline-variant px-4 py-3 text-sm ${cls}`}
    >
      {text}
    </p>
  )
}
