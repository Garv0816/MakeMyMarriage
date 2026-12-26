import { useMemo, useState } from 'react'
import { CheckCircle2, ListChecks, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useData, useRequest } from '../weddings/api'
import { Drawer, Notice, formatShortDate, toIsoFromLocal, toLocalDateTimeInput } from './shared'

const priorityStyle = {
  urgent: ['Urgent', 'bg-error-container text-on-error-container'],
  high: ['High', 'bg-terracotta-container text-on-terracotta-container'],
  medium: ['Medium', 'bg-warning-container text-on-warning-container'],
  normal: ['Normal', 'bg-surface-container text-on-surface-variant'],
  low: ['Low', 'bg-surface-container-low text-on-surface-variant'],
}

const isDone = (status) => status === 'done' || status === 'completed'

function CommentsSection({ base, taskId }) {
  const comments = useData(base + '/tasks/' + taskId + '/comments?limit=100')
  const request = useRequest()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e) {
    e.preventDefault()
    if (!body.trim()) return
    setBusy(true)
    setErr('')
    try {
      await request(base + '/tasks/' + taskId + '/comments', 'POST', { body: body.trim() })
      setBody('')
      comments.refresh()
    } catch (error) {
      setErr(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 space-y-3 border-t border-outline-variant pt-5">
      <h3 className="font-sans text-sm font-semibold text-on-surface">Notes &amp; Updates</h3>
      {err && <Notice tone="error" text={err} />}
      {!comments.data ? (
        <p className="text-xs text-on-surface-variant">{comments.error || 'Loading notes…'}</p>
      ) : comments.data.length === 0 ? (
        <p className="text-xs text-on-surface-variant">No notes yet.</p>
      ) : (
        <ul className="space-y-2">
          {comments.data.map((c) => (
            <li
              key={c.id}
              className="rounded-lg border border-outline-variant bg-surface px-3.5 py-2.5 text-sm text-on-surface"
            >
              {c.body}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex gap-2">
        <input
          type="text"
          placeholder="Add a quick update…"
          className="field mt-0 flex-1"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <Button type="submit" disabled={busy || !body.trim()} className="min-h-11 px-4">
          Post
        </Button>
      </form>
    </div>
  )
}

export default function TasksPanel({ d, refresh }) {
  const base = 'weddings/' + d.id
  const tasksData = useData(base + '/tasks?limit=100')
  const eventsData = useData(d.enabledModules?.includes('events') ? base + '/events?limit=100' : '')
  const membersData = useData(d.teamAdmin ? base + '/members?limit=100' : '')
  const request = useRequest()

  const perm = d.permissions?.tasks || 'none'
  const canEdit = d.owner || ['edit', 'manage'].includes(perm)
  const canManage = d.owner || perm === 'manage'

  const [statusTab, setStatusTab] = useState('all')
  const [eventFilter, setEventFilter] = useState('all')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState(null)

  const [title, setTitle] = useState('')
  const [eventId, setEventId] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [priority, setPriority] = useState('normal')
  const [status, setStatus] = useState('pending')
  const [subtasks, setSubtasks] = useState([])
  const [newSubtask, setNewSubtask] = useState('')

  const eventsById = useMemo(() => {
    const map = new Map()
    for (const ev of eventsData.data || []) map.set(ev.id, ev)
    return map
  }, [eventsData.data])

  const membersById = useMemo(() => {
    const map = new Map()
    for (const m of membersData.data || []) map.set(m.userId, m)
    return map
  }, [membersData.data])

  const filtered = useMemo(() => {
    return (tasksData.data || []).filter((t) => {
      if (statusTab === 'pending' && t.status !== 'pending') return false
      if (statusTab === 'in-progress' && t.status !== 'in-progress') return false
      if (statusTab === 'done' && !isDone(t.status)) return false
      if (eventFilter !== 'all' && t.eventId !== eventFilter) return false
      return true
    })
  }, [tasksData.data, statusTab, eventFilter])

  const allTasks = tasksData.data || []
  const doneCount = allTasks.filter((t) => isDone(t.status)).length

  function openCreate() {
    setEditing(null)
    setTitle('')
    setEventId('')
    setAssigneeId('')
    setDueAt('')
    setPriority('normal')
    setStatus('pending')
    setSubtasks([])
    setNewSubtask('')
    setDrawerOpen(true)
  }

  function openEdit(task) {
    setEditing(task)
    setTitle(task.title || '')
    setEventId(task.eventId || '')
    setAssigneeId(task.assigneeId || '')
    setDueAt(toLocalDateTimeInput(task.dueAt))
    setPriority(task.priority || 'normal')
    setStatus(task.status || 'pending')
    setSubtasks((task.subtasks || []).map((s) => ({ title: s.title, done: Boolean(s.done) })))
    setNewSubtask('')
    setDrawerOpen(true)
  }

  async function toggleDone(task) {
    if (!canEdit) return
    setBusy(true)
    setNotice(null)
    try {
      const next = isDone(task.status) ? 'pending' : 'done'
      await request(base + '/tasks/' + task.id, 'PATCH', { status: next }, task.revision)
      tasksData.refresh()
      refresh()
    } catch (e) {
      setNotice({ tone: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  async function saveTask(e) {
    e.preventDefault()
    if (!title.trim()) return
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        title: title.trim(),
        eventId: eventId || null,
        assigneeId: assigneeId || null,
        dueAt: toIsoFromLocal(dueAt),
        priority,
        status,
        subtasks: subtasks.filter((s) => s.title.trim()),
      }
      if (editing) {
        await request(base + '/tasks/' + editing.id, 'PATCH', payload, editing.revision)
      } else {
        await request(base + '/tasks', 'POST', payload)
      }
      tasksData.refresh()
      refresh()
      setDrawerOpen(false)
      setNotice({ tone: 'success', text: editing ? 'Task updated.' : 'Task added.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function removeTask(task) {
    if (!window.confirm(`Delete task "${task.title}"?`)) return
    setBusy(true)
    setNotice(null)
    try {
      await request(base + '/tasks/' + task.id, 'DELETE', undefined, task.revision)
      tasksData.refresh()
      refresh()
      setDrawerOpen(false)
      setNotice({ tone: 'success', text: 'Task deleted.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  function addSubtask() {
    if (!newSubtask.trim()) return
    setSubtasks((prev) => [...prev, { title: newSubtask.trim(), done: false }])
    setNewSubtask('')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
            Task Planner
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant tabular-nums">
            {doneCount} of {allTasks.length} tasks completed across family organizers
          </p>
        </div>

        {canEdit && (
          <Button onClick={openCreate} className="min-h-10 self-start px-4 py-2 sm:self-auto">
            <Plus className="size-4" aria-hidden="true" />
            Add Task
          </Button>
        )}
      </div>

      {notice && <Notice text={notice.text} tone={notice.tone} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-outline-variant bg-surface-container-low p-1">
          {[
            ['all', 'All'],
            ['pending', 'Pending'],
            ['in-progress', 'In Progress'],
            ['done', 'Done'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusTab(id)}
              className={`min-h-9 cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                statusTab === id
                  ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(eventsData.data?.length || 0) > 0 && (
          <select
            aria-label="Filter by ceremony"
            className="min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-on-surface focus:border-primary focus:outline-none"
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
          >
            <option value="all">All ceremonies</option>
            {eventsData.data.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {tasksData.error ? (
        <Notice tone="error" text={tasksData.error} />
      ) : !tasksData.data ? (
        <p className="text-sm text-on-surface-variant">Loading tasks…</p>
      ) : filtered.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <ListChecks className="mx-auto size-8 text-primary/70" aria-hidden="true" />
          <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
            No tasks here yet
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Break down ceremony prep, vendor follow-ups, and family responsibilities.
          </p>
          {canEdit && (
            <Button onClick={openCreate} className="mt-5">
              <Plus className="size-4" aria-hidden="true" />
              Add First Task
            </Button>
          )}
        </section>
      ) : (
        <section className="divide-y divide-outline-variant rounded-xl border border-outline-variant bg-surface-container-lowest">
          {filtered.map((task) => {
            const done = isDone(task.status)
            const [pLabel, pCls] = priorityStyle[task.priority] || priorityStyle.normal
            const ev = task.eventId ? eventsById.get(task.eventId) : null
            const assignee = task.assigneeId ? membersById.get(task.assigneeId) : null
            const overdue = !done && task.dueAt && Date.parse(task.dueAt) < Date.now()
            const subTotal = task.subtasks?.length || 0
            const subDone = (task.subtasks || []).filter((s) => s.done).length
            return (
              <div
                key={task.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-surface/60"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <input
                    type="checkbox"
                    checked={done}
                    disabled={!canEdit || busy}
                    onChange={() => toggleDone(task)}
                    aria-label={`Mark ${task.title} as ${done ? 'pending' : 'done'}`}
                    className="mt-1 size-4 shrink-0 cursor-pointer rounded border-outline text-primary focus:ring-primary"
                  />
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-semibold ${
                        done ? 'text-on-surface-variant line-through' : 'text-on-surface'
                      }`}
                    >
                      {task.title}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-on-surface-variant">
                      {ev && <span>{ev.name}</span>}
                      {assignee && <span>· {assignee.name}</span>}
                      {task.dueAt && (
                        <span
                          className={overdue ? 'font-semibold text-on-terracotta-container' : ''}
                        >
                          · {overdue ? 'Overdue · ' : 'Due '}
                          {formatShortDate(task.dueAt, task.zone || d.zone)}
                        </span>
                      )}
                      {subTotal > 0 && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          · <CheckCircle2 className="size-3 text-primary" aria-hidden="true" />{' '}
                          {subDone}/{subTotal}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`rounded px-2.5 py-0.5 text-xs font-semibold ${pCls}`}>
                    {pLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEdit(task)}
                    className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                  >
                    {canEdit ? 'Manage' : 'View'}
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      )}

      <Drawer
        open={drawerOpen}
        title={editing ? (canEdit ? 'Edit Task' : editing.title) : 'Add Task'}
        subtitle="Assign due dates, checklists, and ceremony links."
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={saveTask} className="flex flex-col gap-4">
          <fieldset disabled={!canEdit || busy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Task Title
              <input
                type="text"
                required
                maxLength={150}
                placeholder="e.g., Finalize caterer menu tasting"
                className="field"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Status
                <select
                  className="field"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="pending">Pending</option>
                  <option value="in-progress">In Progress</option>
                  <option value="done">Done</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Priority
                <select
                  className="field"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Ceremony (optional)
                <select
                  className="field"
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                >
                  <option value="">General wedding task</option>
                  {(eventsData.data || []).map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Due Date &amp; Time
                <input
                  type="datetime-local"
                  className="field"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                />
              </label>
            </div>

            {d.teamAdmin && (membersData.data?.length || 0) > 0 && (
              <label className="text-xs font-semibold text-on-surface">
                Assignee (optional)
                <select
                  className="field"
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {membersData.data.map((m) => (
                    <option key={m.id} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3.5">
              <span className="text-xs font-semibold text-on-surface">Checklist</span>
              {subtasks.map((st, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={st.done}
                    onChange={() =>
                      setSubtasks((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, done: !item.done } : item)),
                      )
                    }
                    className="size-4 rounded border-outline text-primary focus:ring-primary"
                  />
                  <span
                    className={`flex-1 text-sm ${
                      st.done ? 'text-on-surface-variant line-through' : 'text-on-surface'
                    }`}
                  >
                    {st.title}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove subtask"
                    onClick={() => setSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                    className="cursor-pointer rounded p-1 text-on-surface-variant hover:text-error"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {canEdit && (
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Add checklist item…"
                    className="field mt-0 flex-1"
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        addSubtask()
                      }
                    }}
                  />
                  <Button
                    type="button"
                    onClick={addSubtask}
                    className="min-h-11 border border-outline-variant bg-surface-container-lowest px-3 text-on-surface hover:bg-surface-container-low"
                  >
                    Add
                  </Button>
                </div>
              )}
            </div>
          </fieldset>

          {canEdit && (
            <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
              {editing && canManage ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeTask(editing)}
                  className="cursor-pointer text-xs font-semibold text-error hover:underline"
                >
                  Delete Task
                </button>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={busy}>
                {editing ? 'Save Changes' : 'Add Task'}
              </Button>
            </div>
          )}
        </form>

        {editing && <CommentsSection base={base} taskId={editing.id} />}
      </Drawer>
    </div>
  )
}
