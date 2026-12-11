import type { SocialAccount } from '../../lib/public-content/types'
import NewWindowHint from './NewWindowHint'

interface Props {
  accounts: SocialAccount[]
  className?: string
}

/** 社群帳號連結（Instagram、Facebook；一行一個：@帳號＋說明）；沒有帳號時不輸出任何東西 */
export default function SocialLinks({ accounts, className = '' }: Props) {
  if (accounts.length === 0) return null
  return (
    <ul className={`flex flex-col gap-1 ${className}`}>
      {accounts.map((account) => (
        <li key={account.url}>
          <a
            href={account.url}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all underline decoration-gold underline-offset-4 hover:text-vermilion"
          >
            {account.handle}
            <NewWindowHint />
          </a>
          {account.label && <span className="ml-2 text-ink-muted">{account.label}</span>}
        </li>
      ))}
    </ul>
  )
}
