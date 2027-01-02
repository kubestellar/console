import { type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

type BadgeColor = 'green' | 'red' | 'yellow' | 'blue' | 'purple' | 'orange' | 'cyan' | 'gray'
type BadgeSize = 'xs' | 'sm' | 'md'
type BadgeVariant = 'default' | 'outline' | 'solid'

const COLOR_MAP: Record<BadgeColor, { bg: string; text: string; border: string; solid: string }> = {
  green:  { bg: 'bg-green-500/20',  text: 'text-badge-success', border: 'border-green-500/30',  solid: 'bg-green-700 text-white' },
  red:    { bg: 'bg-red-500/20',    text: 'text-badge-error',   border: 'border-red-500/30',    solid: 'bg-red-700 text-white' },
  yellow: { bg: 'bg-yellow-500/20', text: 'text-badge-warning', border: 'border-yellow-500/30', solid: 'bg-yellow-800 text-white' },
  blue:   { bg: 'bg-blue-500/20',   text: 'text-badge-info',    border: 'border-blue-500/30',   solid: 'bg-blue-700 text-white' },
  purple: { bg: 'bg-purple-500/20', text: 'text-badge-purple',  border: 'border-purple-500/30', solid: 'bg-purple-700 text-white' },
  orange: { bg: 'bg-orange-500/20', text: 'text-badge-orange',  border: 'border-orange-500/30', solid: 'bg-orange-700 text-white' },
  cyan:   { bg: 'bg-cyan-500/20',   text: 'text-badge-cyan',    border: 'border-cyan-500/30',   solid: 'bg-cyan-700 text-white' },
  gray:   { bg: 'bg-secondary',     text: 'text-foreground',    border: 'border-border',        solid: 'bg-secondary text-foreground' },
}

const SIZE_MAP: Record<BadgeSize, string> = {
  xs: 'text-2xs px-1.5 py-0.5',
  sm: 'text-xs px-1.5 py-0.5',
  md: 'text-xs px-2 py-1',
}

interface StatusBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'color'> {
  children?: ReactNode
  color: BadgeColor
  size?: BadgeSize
  variant?: BadgeVariant
  rounded?: 'default' | 'full'
  icon?: ReactNode
}

export function StatusBadge({
  children,
  color,
  size = 'sm',
  variant = 'default',
  rounded = 'default',
  icon,
  className,
  ...props
}: StatusBadgeProps) {
  const colors = COLOR_MAP[color]
  const roundedClass = rounded === 'full' ? 'rounded-full' : 'rounded'

  const variantClasses = {
    default: cn(colors.bg, colors.text),
    outline: cn(colors.bg, colors.text, 'border', colors.border),
    solid: colors.solid,
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-medium whitespace-nowrap',
        SIZE_MAP[size],
        roundedClass,
        variantClasses[variant],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </span>
  )
}

export type { BadgeColor, BadgeSize, BadgeVariant }
