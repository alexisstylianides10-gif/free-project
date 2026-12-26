/** Two paths that leave home and lead back to it. Together they draw a K. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="#17243A" />
      <rect x=".75" y=".75" width="62.5" height="62.5" rx="14.25" fill="none" stroke="#fff" strokeOpacity=".1" strokeWidth="1.5" />
      <path d="M22 15v34M43 17c0 9-8 15-21 15 13 0 21 6 21 15" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <circle cx="43" cy="17" r="6.2" fill="#7FA2E6" />
      <circle cx="43" cy="47" r="6.2" fill="#fff" />
    </svg>
  )
}
export function Wordmark({ size = 32 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Mark size={size} />
      <span className="font-semibold tracking-[0.16em]" style={{ fontSize: size * 0.47 }}>KINORA</span>
    </span>
  )
}
