import { cn } from '@/lib/utils'

export function BrandMark({ size = 32, className, wordmarkClassName, showWordmark = true }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 shrink-0', className)}>
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <rect x="1" y="1" width="34" height="34" rx="17" stroke="#B99B68" strokeWidth="1.2" />
        <path
          d="M11 24V13L18 19.5L25 13V24"
          stroke="#465846"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="18" cy="10.5" r="1.5" fill="#B99B68" />
      </svg>
      {showWordmark && (
        <span
          className={cn(
            'font-headline text-[22px] font-semibold leading-none tracking-tight text-on-surface',
            wordmarkClassName,
          )}
        >
          MakeMyMarriage
        </span>
      )}
    </span>
  )
}
