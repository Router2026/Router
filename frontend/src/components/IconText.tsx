import type { CSSProperties, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** A line icon followed by text, aligned on one line. Used instead of emoji prefixes in labels. */
export default function IconText({ icon: Icon, children, size = 14, gap = 5, color, style }: Readonly<{
  icon: LucideIcon;
  children?: ReactNode;
  size?: number;
  gap?: number;
  /** Icon color; defaults to the text color. */
  color?: string;
  style?: CSSProperties;
}>) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap, verticalAlign: 'middle', ...style }}>
      <Icon size={size} color={color ?? 'currentColor'} strokeWidth={2} aria-hidden="true" style={{ flexShrink: 0 }} />
      {children}
    </span>
  );
}
