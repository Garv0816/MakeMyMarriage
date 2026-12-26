import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, List } from 'lucide-react'
import { useData } from '../weddings/api'
import { Notice, formatTime } from './shared'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const typeStyle = {
  event: ['Ceremony', 'bg-primary text-on-primary'],
  timeline: ['Timeline', 'bg-primary-container text-on-primary-container'],
  task: ['Task Due', 'bg-warning-container text-on-warning-container'],
  deadline: ['Payment Due', 'bg-terracotta-container text-on-terracotta-container'],
}

const isoDate = (year, month, day) =>
  `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`

function dayKey(entry) {
  const raw = entry.startAt || entry.dueAt
  if (!raw) return ''
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: entry.zone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date(raw))
      .map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

export default function CalendarPanel({ d }) {
  const initial = d.date ? new Date(d.date + 'T00:00:00') : new Date()
  const [year, setYear] = useState(initial.getFullYear())
  const [month, setMonth] = useState(initial.getMonth())
  const [mode, setMode] = useState('month')
  const [selectedDay, setSelectedDay] = useState('')

  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const startWeekday = new Date(year, month, 1).getDay()
  const from = isoDate(year, month, 1)
  const to = isoDate(year, month, daysInMonth)

  const cal = useData(`weddings/${d.id}/calendar?from=${from}&to=${to}&limit=100`)

  const monthLabel = new Date(year, month, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  })

  const grouped = useMemo(() => {
    const map = new Map()
    for (const item of cal.data || []) {
      const k = dayKey(item)
      if (!k) continue
      const list = map.get(k) || []
      list.push(item)
      map.set(k, list)
    }
    return map
  }, [cal.data])

  const shiftMonth = (delta) => {
    const next = new Date(year, month + delta, 1)
    setYear(next.getFullYear())
    setMonth(next.getMonth())
    setSelectedDay('')
  }

  const goToday = () => {
    const now = new Date()
    setYear(now.getFullYear())
    setMonth(now.getMonth())
    setSelectedDay(isoDate(now.getFullYear(), now.getMonth(), now.getDate()))
  }

  const selectedItems = selectedDay ? grouped.get(selectedDay) || [] : []

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
            Shared Calendar
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            Ceremonies, run-of-show steps, tasks, and payment deadlines in one timeline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-surface-container-low p-1">
            <button
              type="button"
              onClick={() => setMode('month')}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === 'month'
                  ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <CalendarDays className="size-4" aria-hidden="true" />
              Month
            </button>
            <button
              type="button"
              onClick={() => setMode('agenda')}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                mode === 'agenda'
                  ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <List className="size-4" aria-hidden="true" />
              Agenda
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => shiftMonth(-1)}
            className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-outline-variant text-on-surface hover:bg-surface-container-low"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <h2 className="min-w-36 text-center font-headline text-2xl font-semibold text-on-surface">
            {monthLabel}
          </h2>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => shiftMonth(1)}
            className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-outline-variant text-on-surface hover:bg-surface-container-low"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            onClick={goToday}
            className="min-h-9 cursor-pointer rounded-lg border border-outline-variant px-3 py-1.5 font-semibold text-on-surface hover:bg-surface-container-low"
          >
            Today
          </button>
          <span className="hidden items-center gap-2 text-on-surface-variant sm:inline-flex">
            <span className="size-2.5 rounded-full bg-primary" /> Ceremony
            <span className="size-2.5 rounded-full bg-accent" /> Task
            <span className="size-2.5 rounded-full bg-terracotta" /> Payment
          </span>
        </div>
      </div>

      {cal.error ? (
        <Notice tone="error" text={cal.error} />
      ) : !cal.data ? (
        <p className="text-sm text-on-surface-variant">Loading calendar…</p>
      ) : mode === 'month' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest lg:col-span-8">
            <div className="grid grid-cols-7 border-b border-outline-variant bg-surface-container-low text-center text-xs font-semibold text-on-surface-variant">
              {weekdays.map((day) => (
                <div key={day} className="py-2.5">
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {Array.from({ length: startWeekday }).map((_, i) => (
                <div
                  key={'blank-' + i}
                  className="min-h-20 border-r border-b border-outline-variant bg-surface/50"
                />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const day = idx + 1
                const key = isoDate(year, month, day)
                const items = grouped.get(key) || []
                const active = selectedDay === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedDay(key)}
                    className={`flex min-h-20 cursor-pointer flex-col items-start gap-1 border-r border-b border-outline-variant p-2 text-left transition-colors ${
                      active ? 'bg-primary-container/50' : 'hover:bg-surface'
                    }`}
                  >
                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        items.length ? 'text-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {day}
                    </span>
                    <div className="w-full space-y-1">
                      {items.slice(0, 2).map((item) => {
                        const [, cls] = typeStyle[item.type] || typeStyle.event
                        return (
                          <span
                            key={item.id}
                            className={`block truncate rounded px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}
                          >
                            {item.title}
                          </span>
                        )
                      })}
                      {items.length > 2 && (
                        <span className="block text-[10px] font-semibold text-on-surface-variant">
                          +{items.length - 2} more
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-5 lg:col-span-4">
            <h3 className="font-headline text-2xl font-semibold text-on-surface">
              {selectedDay
                ? new Date(selectedDay + 'T00:00:00').toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })
                : 'Select a day'}
            </h3>
            {!selectedDay ? (
              <p className="mt-2 text-sm text-on-surface-variant">
                Click any date on the calendar to inspect scheduled ceremonies and tasks.
              </p>
            ) : selectedItems.length === 0 ? (
              <p className="mt-2 text-sm text-on-surface-variant">
                Nothing scheduled on this day yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-outline-variant">
                {selectedItems.map((item) => {
                  const [label, cls] = typeStyle[item.type] || typeStyle.event
                  const linkTo =
                    item.type === 'task'
                      ? `/weddings/${d.id}/tasks`
                      : item.type === 'deadline'
                        ? `/weddings/${d.id}/finance`
                        : `/weddings/${d.id}/events`
                  return (
                    <li key={item.id} className="space-y-1 py-3">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${cls}`}
                      >
                        {label}
                      </span>
                      <p className="text-sm font-semibold text-on-surface">{item.title}</p>
                      <p className="text-xs text-on-surface-variant tabular-nums">
                        {formatTime(item.startAt || item.dueAt, item.zone || d.zone)}
                      </p>
                      <Link
                        to={linkTo}
                        className="inline-block text-xs font-semibold text-primary hover:underline"
                      >
                        Open section
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      ) : (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest">
          {cal.data.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-on-surface-variant">
              Nothing scheduled in {monthLabel}.
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {cal.data.map((item) => {
                const [label, cls] = typeStyle[item.type] || typeStyle.event
                const when = item.startAt || item.dueAt
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${cls}`}>
                          {label}
                        </span>
                        <span className="text-xs text-on-surface-variant tabular-nums">
                          {new Date(when).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            timeZone: item.zone || d.zone,
                          })}{' '}
                          · {formatTime(when, item.zone || d.zone)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-on-surface">{item.title}</p>
                    </div>
                    <Link
                      to={`/weddings/${d.id}/${
                        item.type === 'task'
                          ? 'tasks'
                          : item.type === 'deadline'
                            ? 'finance'
                            : 'events'
                      }`}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      View
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
