import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../auth/Session'
import { Button } from '@/components/ui/button'
import { useData, useRequest } from '../weddings/api'
import { modules, names } from './labels'

export default function SettingsPanel({ d, refresh }) {
  const base = 'weddings/' + d.id
  const settings = useData(base + '/settings'),
    request = useRequest(),
    navigate = useNavigate()
  const { call } = useSession()
  const [notice, show] = useState(''),
    [busy, wait] = useState(false)
  async function perform(action) {
    wait(true)
    try {
      await action()
      refresh()
      settings.refresh()
      show('Settings saved.')
    } catch (e) {
      show(e.message)
    } finally {
      wait(false)
    }
  }
  async function lifecycle(action) {
    if (
      !window.confirm(
        action === 'delete'
          ? 'Delete this wedding? Recovery is available for 30 days.'
          : action + ' this wedding?',
      )
    )
      return
    await perform(async () => {
      if (action === 'delete') await request(base, 'DELETE', undefined, d.revision)
      else await request(base + '/' + action, 'POST', {})
      await call('GET')
      navigate('/weddings')
    })
  }
  if (!settings.data)
    return (
      <p className="text-sm text-on-surface-variant">{settings.error || 'Loading settings…'}</p>
    )
  const s = settings.data
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline text-3xl font-semibold text-on-surface md:text-4xl">
          Wedding settings
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          Configure invitation theme, budget visibility, and active modules.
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
      <form
        key={s.revision}
        className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6"
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          perform(() =>
            request(
              base + '/settings',
              'PATCH',
              {
                enabledModules: data.getAll('modules'),
                theme: data.get('theme'),
                budgetVisibility: data.get('visibility'),
              },
              s.revision,
            ),
          )
        }}
      >
        <fieldset className="space-y-6" disabled={busy || d.state === 'archived'}>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-on-surface">
              Invitation theme
              <select className="field capitalize" name="theme" defaultValue={s.theme}>
                {[
                  'minimal-ivory',
                  'royal-heritage',
                  'botanical-sage',
                  'champagne-luxury',
                  'traditional-indian',
                  'modern-editorial',
                ].map((t) => (
                  <option key={t} value={t}>
                    {t.replaceAll('-', ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-on-surface">
              Budget visibility
              <select className="field" name="visibility" defaultValue={s.budgetVisibility}>
                <option value="owner">Owner only</option>
                <option value="finance">Owner and finance managers</option>
                <option value="team">Team with finance access</option>
              </select>
            </label>
          </div>
          <div className="border-t border-outline-variant pt-5">
            <h2 className="font-headline text-2xl font-semibold text-on-surface">
              Enabled modules
            </h2>
            <p className="mt-1 text-sm text-on-surface-variant">
              Hidden modules retain their records. Private family permissions always apply.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {modules.map((m) => (
                <label
                  className="flex cursor-pointer items-center gap-3 rounded-lg border border-outline-variant bg-surface px-4 py-3 text-sm text-on-surface hover:bg-surface-container-low"
                  key={m}
                >
                  <input
                    className="size-4 rounded border-outline text-primary focus:ring-primary"
                    name="modules"
                    value={m}
                    type="checkbox"
                    defaultChecked={s.enabledModules.includes(m)}
                  />
                  <span>{names[m]}</span>
                </label>
              ))}
            </div>
          </div>
          <Button type="submit">Save Settings</Button>
        </fieldset>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-low p-5">
        <Button
          className="border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface"
          disabled={busy}
          onClick={() => lifecycle(d.state === 'archived' ? 'reopen' : 'archive')}
        >
          {d.state === 'archived' ? 'Reopen Wedding' : 'Archive Wedding'}
        </Button>
        <button
          disabled={busy}
          className="cursor-pointer text-sm font-semibold text-error hover:underline"
          onClick={() => lifecycle('delete')}
        >
          Delete Wedding
        </button>
      </div>
    </div>
  )
}
