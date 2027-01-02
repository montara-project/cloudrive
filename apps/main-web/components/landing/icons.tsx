import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function StrokeIcon({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  )
}

export function CloudriveLogo({ className, dark = false }: { className?: string; dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className ?? ''}`}>
      <img
        src="/static/images/cloudrive.png"
        width={36}
        height={36}
        alt=""
        aria-hidden="true"
        className="size-9"
      />
      <span
        className={`text-[21px] font-extrabold tracking-tight ${dark ? 'text-white' : 'text-foreground'}`}
      >
        Cloudrive
      </span>
    </span>
  )
}

export function PlayIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M8 5.14v13.72c0 .8.87 1.3 1.56.88l10.5-6.86a1.03 1.03 0 0 0 0-1.76L9.56 4.26A1.03 1.03 0 0 0 8 5.14z" />
    </svg>
  )
}

export function MailIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </StrokeIcon>
  )
}

export function CheckCircleIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </StrokeIcon>
  )
}

export function LockSmallIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </StrokeIcon>
  )
}

/* ---------- UI icons ---------- */

export function SearchIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </StrokeIcon>
  )
}

export function SyncIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </StrokeIcon>
  )
}

export function LayersIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m12 2 10 6-10 6L2 8Z" />
      <path d="m2 14 10 6 10-6" />
    </StrokeIcon>
  )
}

export function UsersIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </StrokeIcon>
  )
}

export function HistoryIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </StrokeIcon>
  )
}

export function LockIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect width="18" height="11" x="3" y="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </StrokeIcon>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M20 6 9 17l-5-5" />
    </StrokeIcon>
  )
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </StrokeIcon>
  )
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m6 9 6 6 6-6" />
    </StrokeIcon>
  )
}

export function MenuIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
    </StrokeIcon>
  )
}

export function CloseIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </StrokeIcon>
  )
}

export function PlugIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 22v-5" />
      <path d="M9 8V2" />
      <path d="M15 8V2" />
      <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
    </StrokeIcon>
  )
}

export function GlobeIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
      <path d="M2 12h20" />
    </StrokeIcon>
  )
}

export function ClockIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </StrokeIcon>
  )
}

export function MapPinIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </StrokeIcon>
  )
}

export function ZapIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
    </StrokeIcon>
  )
}

export function SparklesIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.9 3.6 11.4 8a1 1 0 0 0 .6.6l4.4 1.5a1 1 0 0 1 0 1.9L12 13.4a1 1 0 0 0-.6.6l-1.5 4.4a1 1 0 0 1-1.9 0L6.5 14a1 1 0 0 0-.6-.6L1.5 11.9a1 1 0 0 1 0-1.9L6 8.5a1 1 0 0 0 .6-.6l1.4-4.3a1 1 0 0 1 1.9 0z" />
      <path d="M19 14v4" />
      <path d="M17 16h4" />
    </StrokeIcon>
  )
}

export function ShieldIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    </StrokeIcon>
  )
}

export function QuoteIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M11 7H7a4 4 0 0 0-4 4v6h6v-6H6a2 2 0 0 1 2-2h3V7zm10 0h-4a4 4 0 0 0-4 4v6h6v-6h-3a2 2 0 0 1 2-2h3V7z" />
    </svg>
  )
}

/* ---------- File-type glyphs (flat, colored) ---------- */

function PageGlyph({ color, children, ...props }: IconProps & { color: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" {...props}>
      <path
        d="M6 3.5h8L19 8.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-14A1.5 1.5 0 0 1 6.5 4z"
        fill={color}
        fillOpacity="0.18"
      />
      <path
        d="M6 3.5h8L19 8.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-14A1.5 1.5 0 0 1 6.5 4z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M13.5 3.8V9h5.2" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
      {children}
    </svg>
  )
}

export function DocFileIcon(props: IconProps) {
  return (
    <PageGlyph color="#3B82F6" {...props}>
      <path d="M8.5 13h7M8.5 16.5h7" stroke="#3B82F6" strokeWidth="1.6" strokeLinecap="round" />
    </PageGlyph>
  )
}

export function SheetFileIcon(props: IconProps) {
  return (
    <PageGlyph color="#22C55E" {...props}>
      <path
        d="M8.5 12.5h7v5h-7zM8.5 15h7M11.9 12.5v5"
        stroke="#22C55E"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </PageGlyph>
  )
}

export function PdfFileIcon(props: IconProps) {
  return (
    <PageGlyph color="#EF4444" {...props}>
      <text x="12" y="17.2" textAnchor="middle" fontSize="6" fontWeight="700" fill="#EF4444">
        PDF
      </text>
    </PageGlyph>
  )
}

export function ZipFileIcon(props: IconProps) {
  return (
    <PageGlyph color="#F59E0B" {...props}>
      <path
        d="M12 10.5v6"
        stroke="#F59E0B"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray="2 1.6"
      />
      <path d="M12 16.5v1.6" stroke="#F59E0B" strokeWidth="1.6" strokeLinecap="round" />
    </PageGlyph>
  )
}

export function VideoFileIcon(props: IconProps) {
  return (
    <PageGlyph color="#8B5CF6" {...props}>
      <path d="M10.5 12.2v4.6l4-2.3z" fill="#8B5CF6" />
    </PageGlyph>
  )
}

export function ImageFileIcon(props: IconProps) {
  return (
    <PageGlyph color="#EC4899" {...props}>
      <circle cx="10" cy="13" r="1.2" fill="#EC4899" />
      <path
        d="m8.5 17 2.5-2.6 2 2 1.6-1.8 1.9 2.4"
        stroke="#EC4899"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </PageGlyph>
  )
}

/* ---------- Provider marks (flat, simplified) ---------- */

export function GoogleDriveMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 87.3 78" {...props}>
      <path
        d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z"
        fill="#0066da"
      />
      <path
        d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z"
        fill="#00ac47"
      />
      <path
        d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75L86.1 57.5c.8-1.4 1.2-2.95 1.2-4.5H59.798l5.852 11.5z"
        fill="#ea4335"
      />
      <path
        d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2H34.4c-1.6 0-3.15.45-4.5 1.2z"
        fill="#00832d"
      />
      <path
        d="M59.85 53.5H27.5L13.75 77.3c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
        fill="#2684fc"
      />
      <path
        d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25l16.2 28.5h27.45c0-1.55-.4-3.1-1.2-4.5z"
        fill="#ffba00"
      />
    </svg>
  )
}

export function DropboxMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" {...props}>
      <path
        fill="#0061FF"
        d="M6 1.807 0 5.629l6 3.822 6-3.822zM18 1.807 12 5.629l6 3.822 6-3.822zM0 13.274l6 3.822 6-3.822-6-3.822zM18 9.452l-6 3.822 6 3.822 6-3.822zM6 18.371l6 3.822 6-3.822-6-3.822z"
      />
    </svg>
  )
}

function CloudFill({ color, ...props }: IconProps & { color: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" {...props}>
      <path
        fill={color}
        d="M13.4 6.5c-2 0-3.7 1.1-4.6 2.7-.3-.06-.66-.1-1-.1-2.2 0-4 1.8-4 4 0 .2 0 .44.05.65A3.7 3.7 0 0 0 5 20.5h13.4a3.9 3.9 0 0 0 .85-7.7 5.2 5.2 0 0 0-5.85-6.3z"
      />
    </svg>
  )
}

export function OneDriveMark(props: IconProps) {
  return <CloudFill color="#0364B8" {...props} />
}

// Geometry copied from the web-ui networkShare.svg asset (SMB / Network share).
export function NetworkShareMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 25 25" {...props}>
      <path
        fill="#7254c6"
        d="M10.175 1.05q-.373 .049-.666 .201-.287 .147-.561 .421-.275 .275-.397 .501v.055q-.128 .219-.153 .372-.048 .201-.048 .751v1.776l.024 2.325q0 .324 .049 .47 .152 .476 .513 .843 .366 .36 .842 .512 .171 .049 .305 .061 .14 .013 .665 .037h.727v2.1h-4.901q-.599 0-.849 .048-.152 .025-.372 .129l-.031 .024q-.25 .122-.525 .397-.219 .226-.335 .415-.11 .189-.214 .464-.049 .146-.061 .36-.012 .213-.012 1.086l-.025 1.227h-.598q-.549 0-.812 .037-.262 .036-.543 .177-.274 .134-.525 .384-.396 .403-.549 .903l-.073 .226v4.523q.024 .403 .049 .525 .152 .549 .549 .952 .403 .397 .952 .549 .122 .025 .525 .049h4.547l.25-.073q.403-.153 .727-.439 .323-.287 .5-.635h.025q.103-.25 .128-.403 .049-.226 .073-.751v-1.849q0-2.277-.024-2.472-.074-.427-.324-.775-.128-.177-.354-.379-.226-.201-.397-.299-.299-.152-.5-.189-.202-.037-.8-.061h-.726v-2.1h12.5v2.1h-.726q-.598 .024-.8 .061-.201 .037-.5 .189-.226 .098-.501 .373-.274 .274-.372 .5l-.025 .079q-.103 .196-.14 .361-.037 .164-.037 .61l-.024 3.802q.024 .55 .049 .776 .049 .177 .152 .396l.025 .031q.177 .348 .5 .635 .324 .286 .727 .439l.25 .073h4.547q.403-.024 .525-.049 .549-.152 .946-.549 .403-.403 .555-.952 .025-.122 .049-.525v-4.547l-.073-.25q-.153-.403-.439-.727-.287-.323-.635-.5-.281-.153-.543-.189-.263-.037-.812-.037h-.598l-.025-1.227q0-.873-.012-1.086-.012-.214-.061-.36-.104-.275-.22-.464-.11-.189-.329-.415-.275-.275-.525-.397l-.031-.024q-.219-.104-.372-.129-.25-.048-.848-.048h-4.902v-2.1h.727q.525-.024 .659-.037 .14-.012 .311-.061 .476-.152 .836-.512 .367-.367 .519-.843 .049-.146 .049-.47l.024-2.154v-1.947q0-.55-.048-.751-.025-.153-.153-.372v-.055q-.122-.226-.397-.501-.274-.274-.525-.396l-.055-.025q-.219-.104-.347-.152-.202-.025-.678-.049h-1.794q-2.253 0-2.478 0zM14.6 5.2v2.075h-4.2v-4.15h4.2zM7.275 19.8v2.075h-4.15v-4.15h4.15zM21.875 19.8v2.075h-4.15v-4.15h4.15z"
      />
    </svg>
  )
}

export function S3Mark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" {...props}>
      <path
        fill="#7AA116"
        d="M4.5 4.5h15v3.4h-15zM5.7 9.3h12.6l-1.15 9.1a2.1 2.1 0 0 1-2.08 1.85H8.93a2.1 2.1 0 0 1-2.08-1.85z"
      />
      <path fill="#7AA116" d="M3 3.2h18v1.1H3z" />
    </svg>
  )
}

// Geometry from thesvg.org icon/proton (Proton).
export function ProtonMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" {...props}>
      <path
        fill="#6D4AFF"
        d="M2.474 17.75V24h4.401v-5.979c0-.582.232-1.14.645-1.551a2.204 2.204 0 0 1 1.556-.643h4.513a7.955 7.955 0 0 0 5.612-2.318 7.907 7.907 0 0 0 2.325-5.595 7.91 7.91 0 0 0-2.325-5.596A7.958 7.958 0 0 0 13.587 0H2.474v7.812h4.401V4.129h6.416c.995 0 1.951.394 2.656 1.097.704.7 1.1 1.653 1.101 2.646a3.742 3.742 0 0 1-1.101 2.648 3.766 3.766 0 0 1-2.656 1.097H8.627a6.158 6.158 0 0 0-4.352 1.795 6.133 6.133 0 0 0-1.801 4.338Z"
      />
    </svg>
  )
}

// Geometry from thesvg.org icon/pcloud-badge (pCloud).
export function PCloudMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1024 1024" {...props}>
      <circle cx="512" cy="512" r="512" fill="#1ebcc5" />
      <path
        fill="#fff"
        d="M550.35 470.76a16.57 16.57 0 0 1-16.56 16.57h-41.57V454.2h41.56a16.56 16.56 0 0 1 16.57 16.56Zm92.14 17.67a132 132 0 1 1-132-132 132 132 0 0 1 131.99 132Zm-52.81-17.69a56 56 0 0 0-56.06-56h-62.5A21.28 21.28 0 0 0 449.83 436v115.42a21.28 21.28 0 1 0 42.56 0v-24.56h41.22v-.08a56.05 56.05 0 0 0 56.06-56.04ZM805.06 583.1a94.06 94.06 0 0 1-92.18 94v.16H358.36a139.36 139.36 0 0 1-17.51-277.62 187.32 187.32 0 0 0-17.08 78c0 1.52.14 3 .18 4.53 3.58-100.84 86.4-181.49 188.1-181.49 102 0 185 81.11 188.11 182.33.07-1.79.16-3.57.16-5.37a185.38 185.38 0 0 0-16.94-77.76 78.53 78.53 0 0 1 45.7 147.8 79.17 79.17 0 0 0 40.82-37.94 93.92 93.92 0 0 1 35.16 73.36Zm-143-94.45a151.53 151.53 0 1 0-151.49 151.54 151.52 151.52 0 0 0 151.52-151.53Z"
      />
    </svg>
  )
}

// Geometry from thesvg.org icon/mega (MEGA).
export function MegaMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" {...props}>
      <path
        fill="#D9272E"
        d="M12 0C5.372 0 0 5.372 0 12s5.372 12 12 12 12-5.372 12-12S18.628 0 12 0zm6.23 16.244a.371.371 0 0 1-.373.372H16.29a.371.371 0 0 1-.372-.372v-4.828c0-.04-.046-.06-.08-.033l-3.32 3.32a.742.742 0 0 1-1.043 0l-3.32-3.32c-.027-.027-.08-.007-.08.033v4.828a.371.371 0 0 1-.372.372H6.136a.371.371 0 0 1-.372-.372V7.757c0-.206.166-.372.372-.372h1.076a.75.75 0 0 1 .525.22l4.13 4.13a.18.18 0 0 0 .26 0l4.13-4.13c.14-.14.325-.22.525-.22h1.075c.206 0 .372.166.372.372z"
      />
    </svg>
  )
}

// Geometry from thesvg.org icon/backblaze (Backblaze B2).
export function BackblazeMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" {...props}>
      <path
        fill="#E21E29"
        d="M9.3108.0003c.6527 1.3502 1.5666 4.0812-1.3887 7.1738-1.8096 1.8796-3.078 3.8487-2.3496 6.0644.3642 1.1037 1.1864 2.5079 2.8867 2.7852.6107.1008 1.3425-.0006 1.7403-.1406 2.4538-.8544 2.098-3.4138 1.5546-5.0469-.07-.2129-.1915-.7333-.2363-.9238-.3726-1.6023.776-2.6562 1.129-3.8047.028-.0925.0534-.1819.0702-.2715.042-.21.067-.423.0781-.6387 0-1.8264-.9882-2.6303-1.7754-3.5996C10.1794.5643 9.3107.0003 9.3107.0003Zm6.2754 6.0175s-.709.3366-1.2188.8829c-.4454.4818-.8635.8789-1.2949 1.8593-.028.14-.0518.2863-.0742.4375-.2325 1.6416 1.1473 3.1446.7187 5.1895-.112.535-.3554.7123-.7812 1.6367-.5098 1.1065-.383 2.588.3594 3.5293.6723.8488 1.879 1.2321 3.0527.9492 2.1065-.5042 3.0646-2.2822 2.8965-4.2851-.1317-1.58-.8154-2.7536-2.754-4.961-.9607-1.0925-1.6072-2.409-1.5624-3.4062.1373-1.2074.6582-1.832.6582-1.832zM4.8928 15.1936c-.0222.0145-.0439.0614-.0586.1602a.0469.0469 0 0 1-.0059.0195v.01c-.1148.5406-.1649 1.823.1153 2.9687.353 1.4427 1.4175 3.902 4.412 5.129 2.5184 1.0336 5.718.5411 7.8497-1.627.5294-.5435.408-.4897-.4883-.2012v-.002c-1.1121.3558-3.5182.5463-4.7676-1-1.5239-1.8852-.4302-3.3633-1.3574-3.1504-3.6164.8348-5.2667-1.4657-5.5469-2.1016-.0023-.002-.0857-.2487-.1523-.205z"
      />
    </svg>
  )
}

// Geometry from lucide server-nas (Local), ISC licensed.
export function LocalMark(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="M10 16V8" />
      <path d="M14 16V8" />
      <path d="M18 16V8" />
      <path d="M6 12h.01" />
      <path d="M6 16h.01" />
    </StrokeIcon>
  )
}
