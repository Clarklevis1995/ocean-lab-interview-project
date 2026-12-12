export function Icon({ name }: { name: string }) {
  return <img alt="" aria-hidden="true" src={'/art/' + name + '.svg'} />
}

export function Avatar({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
  const tones: Record<string, string> = {
    CY: 'mint',
    OM: 'amber',
    LP: 'lilac',
    AN: 'pink',
    NW: 'blue',
    IB: 'olive',
    AL: 'amber',
    BL: 'lilac',
  }
  return (
    <span aria-hidden="true" className={'avatar ' + (tones[initials] ?? 'mint')}>
      {initials}
    </span>
  )
}
export function Badge({ label }: { label: string }) {
  return <span className={'badge ' + label.toLowerCase().replaceAll(' ', '-')}>{label}</span>
}
export function Status({ value }: { value: string }) {
  return <Badge label={value === 'ACTIVE' ? 'Active' : 'Revoked'} />
}
export function dateLabel(iso: string) {
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso + 'T00:00:00Z'))
}
export function State({
  title,
  body,
  action,
  onAction,
  icon = 'alert-triangle',
}: {
  title: string
  body?: string
  action?: string
  onAction?: () => void
  icon?: string
}) {
  return (
    <div className="state" role="status">
      <div className="symbol">
        {icon === 'loading' ? <span className="spin" /> : <Icon name={icon} />}
      </div>
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action && (
        <button className="btn" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  )
}
