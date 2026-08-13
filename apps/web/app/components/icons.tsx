type IconProps = { className?: string }

const base = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
}

export function OverviewIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <rect x="3" y="3" width="8" height="8" rx="1.5" />
            <rect x="13" y="3" width="8" height="5" rx="1.5" />
            <rect x="13" y="12" width="8" height="9" rx="1.5" />
            <rect x="3" y="15" width="8" height="6" rx="1.5" />
        </svg>
    )
}

export function InboxIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <path d="M3 12h4l2 3h6l2-3h4" />
            <path d="M5 12 6.5 5.5A2 2 0 0 1 8.45 4h7.1a2 2 0 0 1 1.95 1.5L19 12" />
            <rect x="3" y="12" width="18" height="7" rx="1.5" />
        </svg>
    )
}

export function HelpdeskIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.29c-.83.37-1.5 1.13-1.5 2.21v.5" />
            <circle cx="12" cy="17.5" r="0.75" fill="currentColor" stroke="none" />
            <circle cx="12" cy="12" r="9" />
        </svg>
    )
}

export function AppointmentsIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <rect x="3" y="4.5" width="18" height="16" rx="2" />
            <path d="M3 9.5h18" />
            <path d="M8 3v3M16 3v3" />
            <path d="M8 14l2.5 2.5L16 11" />
        </svg>
    )
}

export function RestaurantIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <path d="M6 2.5v8a2 2 0 0 0 4 0v-8M8 2.5v19M18 2.5c-2 1-2 4-2 6s.5 3 2 3v8.5" />
        </svg>
    )
}

export function CrmIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
            <path d="M16.5 5.5a3.5 3.5 0 0 1 0 6.9" />
            <path d="M18.5 14.2a6.5 6.5 0 0 1 3 5.8" />
        </svg>
    )
}

export function TemplatesIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M7 9h10M7 13h10M7 17h6" />
        </svg>
    )
}

export function BillingIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M2 10h20" />
            <path d="M6 15h4" />
        </svg>
    )
}

export function SettingsIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
    )
}

export function OperationsIcon(props: IconProps) {
    return (
        <svg {...base} {...props}>
            <path d="M12 2 3 7v10l9 5 9-5V7z" />
            <path d="M3 7l9 5 9-5" />
            <path d="M12 12v10" />
        </svg>
    )
}
