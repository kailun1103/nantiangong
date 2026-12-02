import { contact } from '../../data/site'

interface Props {
  title: string
  text: string
}

export default function EmptyState({ title, text }: Props) {
  return (
    <div className="border-y border-line py-12">
      <p className="font-serif text-xl tracking-[0.08em]">{title}</p>
      <p className="mt-3 text-ink-soft">{text}</p>
      <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="text-link mt-4">
        透過 LINE 詢問最新消息
      </a>
    </div>
  )
}
