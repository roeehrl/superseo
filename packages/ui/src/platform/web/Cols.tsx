import { Children, type ReactNode } from 'react';

export interface PlatformColsProps {
  children: ReactNode;
  min: number;
  gap: number;
}

export function Cols({ children, min, gap }: PlatformColsProps) {
  return (
    <div
      style={{
        display: 'grid',
        gap,
        gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))`,
        minWidth: 0,
      }}
    >
      {Children.map(children, (child) => (
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>{child}</div>
      ))}
    </div>
  );
}
