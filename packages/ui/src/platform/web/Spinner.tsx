import type { SpinnerDisplayProps } from '../../state/spinner.ts';

/** An inline SVG ring rotated by CSS animation so it respects reduced motion without JS timers. */
export function SpinnerView({ size, color, still }: SpinnerDisplayProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={still ? undefined : 'superseo-spin'}
      style={{ display: 'block', flexShrink: 0 }}
    >
      <circle cx={12} cy={12} r={9} stroke={color} strokeOpacity={0.22} strokeWidth={2.5} />
      <path d="M21 12a9 9 0 0 0-9-9" stroke={color} strokeWidth={2.5} strokeLinecap="round" />
    </svg>
  );
}
