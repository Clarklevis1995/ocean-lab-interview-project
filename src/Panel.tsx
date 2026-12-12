import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from './ui'

type Props = {
  children: ReactNode
  footer: ReactNode
  title: string
  close: () => void
  busy?: boolean
  modal?: boolean
}
export function Panel({ children, footer, title, close, busy, modal }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      aria-busy={!!busy}
      className={modal ? 'modal' : 'drawer'}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close()
      }}
    >
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button className="close" disabled={busy} onClick={close} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="content">{children}</div>
        <footer>{footer}</footer>
      </div>
    </dialog>
  )
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl>
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Guide({ children }: { children: ReactNode }) {
  return (
    <div className="guide">
      <Icon name="guide" />
      {children}
    </div>
  )
}
