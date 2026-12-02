import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'

export default function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex min-h-11 items-center gap-2 text-ink-soft transition-colors hover:text-vermilion">
      <ArrowLeft size={18} aria-hidden="true" />
      {label}
    </Link>
  )
}
