import { Flower2, RefreshCw } from 'lucide-react'
import { api } from '@/app/store'

export default function Home() {
  const { data, isFetching, isError, refetch } = api.useHealthQuery()
  return <main className="mx-auto max-w-5xl px-6 py-10">
    <header className="flex items-center gap-2 text-xl font-semibold text-[#465846]">
      <Flower2 /> MakeMyMarriage
    </header>
    <section className="my-12 rounded-[2rem] bg-[#e5ebdf] p-8 md:p-16">
      <p className="text-xs font-semibold uppercase tracking-[.2em]">Development workspace</p>
      <h1 className="my-8 text-5xl tracking-tight md:text-7xl">Every moment,<br/><em className="text-[#465846]">beautifully planned.</em></h1>
      <div className="flex flex-wrap items-center gap-4">
        <span role="status">{isFetching ? 'Checking API…' : isError || data?.data?.status !== 'ok' ? 'API unavailable' : 'Express API connected'}</span>
        <button className="inline-flex items-center gap-2 rounded-xl bg-[#465846] px-4 py-3 text-white" disabled={isFetching} onClick={() => refetch()}><RefreshCw size={16}/> Check again</button>
      </div>
    </section>
    <p>Local starter · No wedding data or cloud credentials required.</p>
  </main>
}
