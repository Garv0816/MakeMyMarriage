import concurrently from 'concurrently'

const { result } = concurrently(
  [
    { command: 'npm run dev -w client', name: 'web' },
    { command: 'npm run dev -w server', name: 'api', env: { MONGODB_URI: '' } },
  ],
  { killOthersOn: ['failure', 'success'] },
)
result.catch(() => {
  process.exitCode = 1
})
