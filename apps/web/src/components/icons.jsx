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

export function PhoneIcon(props) {
    return (
        <Icon {...props}>
            <rect x="7" y="3" width="10" height="18" rx="2.5" />
            <path d="M11 17.5h2" />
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

export function CloseIcon(props) {
    return (
        <Icon {...props}>
            <path d="M6 6l12 12M18 6L6 18" />
        </Icon>
    );
}

export function CheckIcon(props) {
    return (
        <Icon {...props}>
            <path d="M5 12.5l4.5 4.5L19 7.5" />
        </Icon>
    );
}

export function PencilIcon(props) {
    return (
        <Icon {...props}>
            <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z" />
            <path d="M14.5 6.5l3 3" />
        </Icon>
    );
}

export function TagIcon(props) {
    return (
        <Icon {...props}>
            <path d="M3.5 5.5a2 2 0 012-2H12l8.5 8.5-8 8L4 11.5z" />
            <circle cx="8.2" cy="8.2" r="1" />
        </Icon>
    );
}

export function CopyIcon(props) {
    return (
        <Icon {...props}>
            <rect x="9" y="8" width="11" height="13" rx="2" />
            <path d="M5 16V5a2 2 0 012-2h9" />
        </Icon>
    );
}

export function TrashIcon(props) {
    return (
        <Icon {...props}>
            <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
        </Icon>
    );
}

export function MicIcon(props) {
    return (
        <Icon {...props}>
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0014 0M12 18v3" />
        </Icon>
    );
}

export function MicOffIcon(props) {
    return (
        <Icon {...props}>
            <path d="M15 9.5V6a3 3 0 00-5.7-1.3M9 9v2a3 3 0 004.6 2.5" />
            <path d="M5 11a7 7 0 0011.3 5.5M19 11a7 7 0 01-.6 2.8M12 18v3M3 3l18 18" />
        </Icon>
    );
}

export function HeadphonesOffIcon(props) {
    return (
        <Icon {...props}>
            <path d="M4 15v-3a8 8 0 0113.7-5.6M20 12v3" />
            <path d="M4 15h3v5H5a1 1 0 01-1-1zM20 15h-3v5h2a1 1 0 001-1zM3 3l18 18" />
        </Icon>
    );
}

export function ReloadIcon(props) {
    return (
        <Icon {...props}>
            <path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7" />
        </Icon>
    );
}

export function FullScreenIcon(props) {
    return (
        <Icon {...props}>
            <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
        </Icon>
    );
}

export function ExitFullScreenIcon(props) {
    return (
        <Icon {...props}>
            <path d="M9 3v4a2 2 0 0 1-2 2H3M15 3v4a2 2 0 0 0 2 2h4M9 21v-4a2 2 0 0 0-2-2H3M15 21v-4a2 2 0 0 1 2-2h4" />
        </Icon>
    );
}
