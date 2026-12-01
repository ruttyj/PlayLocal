// The few line icons the shell uses, as inline SVG (no icon font to load). Each takes a size and
// inherits the text colour; they are decorative, so the button around them carries the label.

function Icon({ size = 18, children }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

export function BackIcon(props) {
    return (
        <Icon {...props}>
            <path d="M15 18l-6-6 6-6" />
        </Icon>
    );
}

export function ShareIcon(props) {
    return (
        <Icon {...props}>
            <path d="M7 17L17 7M9 7h8v8" />
        </Icon>
    );
}

export function SoundOnIcon(props) {
    return (
        <Icon {...props}>
            <path d="M4 9h4l5-4v14l-5-4H4z" />
            <path d="M17 9a4 4 0 010 6M19.5 6.5a7.5 7.5 0 010 11" />
        </Icon>
    );
}

export function SoundOffIcon(props) {
    return (
        <Icon {...props}>
            <path d="M4 9h4l5-4v14l-5-4H4z" />
            <path d="M17 10l4 4M21 10l-4 4" />
        </Icon>
    );
}

export function MenuIcon(props) {
    return (
        <Icon {...props}>
            <circle cx="5" cy="12" r="1" />
            <circle cx="12" cy="12" r="1" />
            <circle cx="19" cy="12" r="1" />
        </Icon>
    );
}

export function PlusIcon(props) {
    return (
        <Icon {...props}>
            <path d="M12 5v14M5 12h14" />
        </Icon>
    );
}
