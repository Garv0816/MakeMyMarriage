import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useData, useRequest } from '../weddings/api'
import { names, modules, roleNames } from './labels'

function Access({ member, owner, events }) {
  const [scope, setScope] = useState(member?.scope || 'all')
  const [custom, customize] = useState(false)
  return (
    <>
      <label className="text-xs font-semibold text-on-surface">
        Role
        <select name="role" className="field" defaultValue={member?.role || 'organizer'}>
          {Object.entries(roleNames)
            .filter(([k]) => k !== 'owner' && (owner || k !== 'co-owner'))
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
      </label>
      <label className="text-xs font-semibold text-on-surface">
        Access ends (optional)
        <input
          className="field"
          type="datetime-local"
          name="until"
          defaultValue={
            member?.expiresAt
              ? new Date(
                  Date.parse(member.expiresAt) -
                    new Date(member.expiresAt).getTimezoneOffset() * 60000,
                )
                  .toISOString()
                  .slice(0, 16)
              : ''
          }
        />
      </label>
      <label className="text-xs font-semibold text-on-surface">
        Event access
        <select
          className="field"
          name="scope"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="all">All ceremonies</option>
          <option value="selected">Selected ceremonies</option>
        </select>
      </label>
      {scope === 'selected' && (
        <div className="rounded-lg border border-outline-variant bg-surface p-4 sm:col-span-2">
          <p className="mb-2 text-xs text-on-surface-variant">
            Unselected ceremonies stay hidden. An empty selection grants no ceremony access.
          </p>
          {events.map((e) => (
            <label className="flex items-center gap-2.5 py-1.5 text-sm" key={e.id}>
              <input
                className="size-4 rounded border-outline text-primary focus:ring-primary"
                type="checkbox"
                name="eventIds"
                value={e.id}
                defaultChecked={member?.eventIds?.includes(e.id)}
              />
              {e.name}
            </label>
          ))}
        </div>
      )}
      <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-on-surface sm:col-span-2">
        <input
          className="size-4 rounded border-outline text-primary focus:ring-primary"
          type="checkbox"
          name="custom"
          onChange={(e) => customize(e.target.checked)}
        />
        Customize module and export permissions
      </label>
      {custom && (
        <div className="rounded-lg border border-outline-variant bg-surface px-4 sm:col-span-2">
          {modules.map((m) => (
            <div
              key={m}
              className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-t border-outline-variant py-2.5 first:border-t-0"
            >
              <label htmlFor={'level-' + m} className="text-sm text-on-surface">
                {names[m]}
              </label>
              <select
                id={'level-' + m}
                name={m}
                className="rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs text-on-surface focus:border-primary focus:outline-none"
                defaultValue={member?.permissions[m] || 'none'}
              >
                {['none', 'view', 'edit', 'manage'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                <input
                  className="size-4 rounded border-outline text-primary focus:ring-primary"
                  type="checkbox"
                  name="exports"
                  value={m}
                  defaultChecked={member?.exports.includes(m)}
                />
                Export
              </label>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
function assignment(form) {
  return {
    role: form.get('role'),
    scope: form.get('scope'),
    eventIds: form.getAll('eventIds'),
    accessExpiresAt: form.get('until') ? new Date(form.get('until')).toISOString() : null,
    ...(form.has('custom')
      ? {
          permissions: Object.fromEntries(modules.map((m) => [m, form.get(m)])),
          exports: form.getAll('exports'),
        }
      : {}),
  }
}

export default function Team({ d, refresh }) {
  const base = 'weddings/' + d.id
  const team = useData(base + '/members?limit=100', 15000),
    pending = useData(base + '/organizer-invites?limit=100', 15000)
  const request = useRequest()
  const [busy, wait] = useState(false),
    [notice, show] = useState(''),
    [link, share] = useState(''),
    [selected, select] = useState('')
  const edit = team.data?.find((m) => m.id === selected)
  async function run(fn, success) {
    wait(true)
    show('')
    share('')
    try {
      await fn()
      show(success)
      team.refresh()
      pending.refresh()
      refresh()
    } catch (e) {
      show(e.message)
    } finally {
      wait(false)
    }
  }
  function submit(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget),
      element = e.currentTarget
    run(
      async () => {
        const data = assignment(form)
        if (edit) await request(base + '/members/' + edit.id, 'PATCH', data, edit.revision)
        else {
          const created = await request(base + '/organizer-invites', 'POST', {
            ...data,
            email: form.get('email'),
            side: form.get('side'),
          })
          share(created.link)
        }
        element.reset()
        select('')
      },
      edit
        ? 'Access updated.'
        : 'Invitation created. Share this link privately with the invited email address. It expires in seven days.',
    )
  }
  if (team.error || pending.error)
    return (
      <p
        role="alert"
        className="rounded-xl border border-outline-variant bg-error-container p-4 text-sm text-on-error-container"
      >
        {team.error || pending.error}
      </p>
    )
  if (!team.data || !pending.data)
    return <p className="text-sm text-on-surface-variant">Loading team…</p>
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline text-3xl font-semibold text-on-surface md:text-4xl">
          Organizers
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant tabular-nums">
          {d.teamSize} of 20 organizers · {d.side} family
        </p>
      </div>
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-outline-variant bg-primary-container px-4 py-3 text-sm text-on-primary-container"
        >
          {notice}
        </p>
      )}
      {link && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
          <input
            aria-label="Private invitation link"
            className="field mt-0 flex-1"
            readOnly
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <Button
            onClick={() =>
              navigator.clipboard
                .writeText(link)
                .catch(() => show('Select the link to copy it manually.'))
            }
          >
            Copy Link
          </Button>
        </div>
      )}
      <form
        key={selected}
        onSubmit={submit}
        className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6"
      >
        <h2 className="mb-5 font-headline text-2xl font-semibold text-on-surface">
          {edit ? 'Edit access · ' + edit.name : 'Invite organizer'}
        </h2>
        <fieldset className="grid gap-4 text-sm sm:grid-cols-2" disabled={busy}>
          {!edit && (
            <>
              <label className="text-xs font-semibold text-on-surface">
                Verified email
                <input className="field" name="email" type="email" required />
              </label>
              <label className="text-xs font-semibold text-on-surface">
                Family side
                <select className="field capitalize" name="side">
                  {(d.owner ? ['bride', 'groom', 'joint'] : [d.side]).map((side) => (
                    <option key={side}>{side}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <Access member={edit} owner={d.owner} events={d.eventOptions} />
          <div className="flex flex-wrap gap-3 pt-2 sm:col-span-2">
            <Button type="submit">{edit ? 'Save Access' : 'Create Invitation'}</Button>
            {edit && (
              <Button
                className="border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low"
                onClick={() => select('')}
              >
                Cancel
              </Button>
            )}
          </div>
        </fieldset>
      </form>
      <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
        <h2 className="mb-4 font-headline text-2xl font-semibold text-on-surface">Your team</h2>
        <div className="divide-y divide-outline-variant">
          {team.data.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-4 py-4 text-sm">
              <div className="mr-auto">
                <strong className="font-semibold text-on-surface">{m.name}</strong>
                <p className="mt-0.5 text-xs text-on-surface-variant capitalize">
                  {roleNames[m.role]} · {m.side}
                  {m.expiresAt ? ' · Until ' + new Date(m.expiresAt).toLocaleString('en-IN') : ''}
                </p>
              </div>
              {d.owner && m.role !== 'owner' && (
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                  <button
                    className="cursor-pointer rounded-lg border border-outline-variant px-3 py-1.5 text-on-surface hover:bg-surface-container-low"
                    disabled={busy}
                    onClick={() => {
                      select(m.id)
                      window.scrollTo(0, 0)
                    }}
                  >
                    Edit Access
                  </button>
                  <button
                    className="cursor-pointer rounded-lg border border-outline-variant px-3 py-1.5 text-primary hover:bg-primary-container"
                    disabled={busy}
                    onClick={() =>
                      window.confirm('Propose transferring ownership to ' + m.name + '?') &&
                      run(
                        () => request(base + '/transfers', 'POST', { toId: m.userId }),
                        'Waiting for recipient acceptance.',
                      )
                    }
                  >
                    Transfer Ownership
                  </button>
                  <button
                    disabled={busy}
                    className="cursor-pointer px-2 py-1.5 text-error hover:underline"
                    onClick={() =>
                      window.confirm('Revoke access for ' + m.name + '?') &&
                      run(
                        () => request(base + '/members/' + m.id, 'DELETE', undefined, m.revision),
                        'Access revoked.',
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
      <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
        <h2 className="mb-4 font-headline text-2xl font-semibold text-on-surface">
          Pending invitations
        </h2>
        {!pending.data.length && (
          <p className="text-sm text-on-surface-variant">No pending invitations.</p>
        )}
        <div className="divide-y divide-outline-variant">
          {pending.data.map((i) => (
            <div
              key={i.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
            >
              <span className="text-on-surface">
                {i.email}{' '}
                <span className="text-on-surface-variant">
                  · {roleNames[i.role]} · Expires{' '}
                  {new Date(i.expiresAt).toLocaleDateString('en-IN')}
                </span>
              </span>
              <button
                className="cursor-pointer text-xs font-semibold text-error hover:underline"
                disabled={busy}
                onClick={() =>
                  run(
                    () =>
                      request(base + '/organizer-invites/' + i.id, 'DELETE', undefined, i.revision),
                    'Invitation revoked.',
                  )
                }
              >
                Revoke
              </button>
            </div>
          ))}
        </div>
      </section>
      {d.side !== 'joint' && (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
          <h2 className="mb-4 font-headline text-2xl font-semibold text-on-surface">
            Private record access
          </h2>
          {d.grantOptions.length ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                const [resourceType, resourceId] = form.get('record').split(':')
                run(
                  () =>
                    request(base + '/grants', 'POST', {
                      resourceType,
                      resourceId,
                      userId: form.get('userId'),
                      expiresAt: form.get('until')
                        ? new Date(form.get('until')).toISOString()
                        : null,
                    }),
                  'Permission granted.',
                )
              }}
            >
              <label className="block text-xs font-semibold text-on-surface">
                Record
                <select name="record" required className="field">
                  {d.grantOptions.map((g) => (
                    <option value={g.type + ':' + g.id} key={g.id}>
                      {g.type} · {g.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-on-surface">
                Organizer
                <select name="userId" className="field" required>
                  {team.data
                    .filter((m) => m.side !== d.side)
                    .map((m) => (
                      <option key={m.id} value={m.userId}>
                        {m.name} · {m.side}
                      </option>
                    ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-on-surface">
                Expires
                <input className="field" type="datetime-local" name="until" />
              </label>
              <Button type="submit" disabled={busy}>
                Grant Access
              </Button>
            </form>
          ) : (
            <p className="text-sm text-on-surface-variant">No eligible private records.</p>
          )}
          <div className="mt-4 divide-y divide-outline-variant">
            {d.issuedGrants.map((g) => (
              <div key={g.id} className="flex items-center justify-between py-3 text-sm">
                <span>
                  {g.resourceType} · {team.data.find((m) => m.userId === g.userId)?.name}
                </span>
                <button
                  className="cursor-pointer text-xs font-semibold text-error hover:underline"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => request(base + '/grants/' + g.id, 'DELETE', undefined, g.revision),
                      'Grant revoked.',
                    )
                  }
                >
                  Revoke Grant
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
