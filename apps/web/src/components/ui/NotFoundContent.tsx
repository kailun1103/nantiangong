import { Link } from 'react-router'

interface Props {
  title: string
  text: string
  backTo: string
  backLabel: string
}

export default function NotFoundContent({ title, text, backTo, backLabel }: Props) {
  return (
    <section className="wrap py-24 md:py-32">
      <h1 className="text-[clamp(2rem,5vw,3rem)] tracking-[0.12em]">{title}</h1>
      <p className="mt-5 max-w-[32em] text-lg text-ink-soft">{text}</p>
      <div className="mt-10 flex flex-wrap gap-4">
        <Link to={backTo} className="btn btn-primary">
          {backLabel}
        </Link>
        <Link to="/" className="btn btn-outline">
          回到首頁
        </Link>
      </div>
    </section>
  )
}
