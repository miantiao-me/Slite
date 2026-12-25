export function SliteLogo({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/slite.png"
      alt=""
      width={size}
      height={size}
      className={['shrink-0 rounded-full', className].filter(Boolean).join(' ')}
    />
  )
}
