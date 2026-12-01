import { Globe } from 'lucide-react';
import { cn } from '../../../utils/cn';

/**
 * Authentic vector logos for popular connected apps.
 */
export function GithubIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

export function FigmaIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 38 57" fill="none" className={className} aria-hidden="true">
      <path d="M19 28.5C19 23.2533 23.2533 19 28.5 19C33.7467 19 38 23.2533 38 28.5C38 33.7467 33.7467 38 28.5 38C23.2533 38 19 33.7467 19 28.5Z" fill="#1ABCFE" />
      <path d="M0 47.5C0 42.2533 4.25329 38 9.5 38H19V47.5C19 52.7467 14.7467 57 9.5 57C4.25329 57 0 52.7467 0 47.5Z" fill="#0ACF83" />
      <path d="M19 0V19H28.5C33.7467 19 38 14.7467 38 9.5C38 4.25329 33.7467 0 28.5 0H19Z" fill="#FF7262" />
      <path d="M0 9.5C0 14.7467 4.25329 19 9.5 19H19V0H9.5C4.25329 0 0 4.25329 0 9.5Z" fill="#F24E1E" />
      <path d="M0 28.5C0 33.7467 4.25329 38 9.5 38H19V19H9.5C4.25329 19 0 23.2533 0 28.5Z" fill="#A259FF" />
    </svg>
  );
}

export function GoogleDriveIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 87.3 78" className={className} aria-hidden="true">
      <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
      <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.45z" fill="#00ac47" />
      <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.5l5.85 10.15z" fill="#ea4335" />
      <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
      <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
      <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
    </svg>
  );
}

export function GoogleDocsIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z" fill="#4285F4" />
      <path d="M14 2v6h6l-6-6z" fill="#A1C2FA" />
      <rect x="7" y="11" width="10" height="1.5" rx="0.75" fill="#FFFFFF" />
      <rect x="7" y="14" width="10" height="1.5" rx="0.75" fill="#FFFFFF" />
      <rect x="7" y="17" width="6.5" height="1.5" rx="0.75" fill="#FFFFFF" />
    </svg>
  );
}

export function GoogleSheetsIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z" fill="#0F9D58" />
      <path d="M14 2v6h6l-6-6z" fill="#87CEAC" />
      <rect x="7" y="11" width="10" height="7" rx="1" fill="none" stroke="#FFFFFF" strokeWidth="1.4" />
      <line x1="7" y1="14.5" x2="17" y2="14.5" stroke="#FFFFFF" strokeWidth="1.2" />
      <line x1="11.5" y1="11" x2="11.5" y2="18" stroke="#FFFFFF" strokeWidth="1.2" />
    </svg>
  );
}

export function SlackIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 127 127" className={className} aria-hidden="true">
      <path d="M27.2 80c0 7.3-5.9 13.2-13.2 13.2C6.7 93.2.8 87.3.8 80c0-7.3 5.9-13.2 13.2-13.2h13.2V80zm6.6 0c0-7.3 5.9-13.2 13.2-13.2 7.3 0 13.2 5.9 13.2 13.2v33c0 7.3-5.9 13.2-13.2 13.2-7.3 0-13.2-5.9-13.2-13.2V80z" fill="#E01E5A" />
      <path d="M47 27.2c-7.3 0-13.2-5.9-13.2-13.2C33.8 6.7 39.7.8 47 .8c7.3 0 13.2 5.9 13.2 13.2v13.2H47zm0 6.6c7.3 0 13.2 5.9 13.2 13.2 0 7.3-5.9 13.2-13.2 13.2H14C6.7 60.2.8 54.3.8 47c0-7.3 5.9-13.2 13.2-13.2H47z" fill="#36C5F0" />
      <path d="M99.8 47c0-7.3 5.9-13.2 13.2-13.2 7.3 0 13.2 5.9 13.2 13.2 0 7.3-5.9 13.2-13.2 13.2H99.8V47zm-6.6 0c0 7.3-5.9 13.2-13.2 13.2-7.3 0-13.2-5.9-13.2-13.2V14c0-7.3 5.9-13.2 13.2-13.2 7.3 0 13.2 5.9 13.2 13.2V47z" fill="#2EB67D" />
      <path d="M80 99.8c7.3 0 13.2 5.9 13.2 13.2 0 7.3-5.9 13.2-13.2 13.2-7.3 0-13.2-5.9-13.2-13.2V99.8H80zm0-6.6c-7.3 0-13.2-5.9-13.2-13.2 0-7.3 5.9-13.2 13.2-13.2h33c7.3 0 13.2 5.9 13.2 13.2 0 7.3-5.9 13.2-13.2 13.2H80z" fill="#ECB22E" />
    </svg>
  );
}

export function NotionIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.768c-.466-.373-.933-.56-1.68-.466L2.966 2.56c-.56.047-.653.373-.42.56zm1.4 3.733v12.392c0 .84.42 1.12 1.353 1.073l14.15-.84c.886-.046.98-.606.98-1.213V7.054c0-.607-.234-.887-.84-.84l-14.803.887c-.607.047-.84.28-.84.84zm12.3 1.493c.093.373 0 .747-.374.793l-.84.187v7.653c-.42.234-.84.374-1.26.374-.7 0-.98-.28-1.54-.98l-4.153-6.533v6.393l1.353.28c.093.373 0 .747-.373.793l-3.36.187c-.093-.373 0-.747.373-.793l.933-.234V9.62l-1.306-.14c-.093-.374 0-.747.373-.794l3.547-.233 4.433 6.767V9.76l-1.073-.187c-.094-.373 0-.746.373-.793z" />
    </svg>
  );
}

export function VscodeIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M17.5 2L5.8 11.2L2.5 8.7L1 9.7L4.5 12.5L1 15.3L2.5 16.3L5.8 13.8L17.5 23L23 20.3V4.7L17.5 2Z" fill="#007ACC" />
      <path d="M17.5 2L9.2 12L17.5 22L23 20.3V4.7L17.5 2Z" fill="#0065A9" />
      <path d="M4.5 12.5L1 9.7L2.5 8.7L5.8 11.2L4.5 12.5Z" fill="#1F9CF0" />
      <path d="M17.5 2L5.8 11.2L4.5 12.5L17.5 23L19 22.2V2.8L17.5 2Z" fill="#117CAD" />
    </svg>
  );
}

export function DiscordIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

export function SpotifyIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.495 17.303a.75.75 0 01-1.032.248c-2.825-1.727-6.381-2.118-10.57-1.162a.75.75 0 01-.334-1.462c4.582-1.045 8.52-.6 11.688 1.344a.75.75 0 01.248 1.032zm1.467-3.262a.938.938 0 01-1.29.31c-3.234-1.988-8.163-2.563-11.987-1.402a.938.938 0 11-.544-1.794c4.372-1.327 9.805-.688 13.511 1.596a.938.938 0 01.31 1.29zm.126-3.398C15.22 8.358 8.85 8.147 5.154 9.27a1.125 1.125 0 01-.65-2.154c4.24-1.288 11.278-1.043 15.717 1.594a1.125 1.125 0 11-1.133 1.933z" />
    </svg>
  );
}

export function YoutubeIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

export function LinearIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M3.24 3.24a1.5 1.5 0 0 1 2.12 0l15.4 15.4a1.5 1.5 0 0 1-2.12 2.12L3.24 5.36a1.5 1.5 0 0 1 0-2.12z" />
      <path d="M12.44 3.24a1.5 1.5 0 0 1 2.12 0l6.2 6.2a1.5 1.5 0 0 1-2.12 2.12l-6.2-6.2a1.5 1.5 0 0 1 0-2.12z" opacity="0.6" />
      <path d="M3.24 12.44a1.5 1.5 0 0 1 2.12 0l6.2 6.2a1.5 1.5 0 0 1-2.12 2.12l-6.2-6.2a1.5 1.5 0 0 1 0-2.12z" opacity="0.6" />
    </svg>
  );
}

export function TrelloIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect width="24" height="24" rx="4" fill="#0079BF" />
      <rect x="4" y="4" width="6.5" height="13" rx="1.5" fill="#FFFFFF" />
      <rect x="13.5" y="4" width="6.5" height="8" rx="1.5" fill="#FFFFFF" />
    </svg>
  );
}

export function ZoomIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#2D8CFF" />
      <path d="M5 8.5C5 7.67 5.67 7 6.5 7H14.5C15.33 7 16 7.67 16 8.5V15.5C16 16.33 15.33 17 14.5 17H6.5C5.67 17 5 16.33 5 15.5V8.5Z" fill="#FFFFFF" />
      <path d="M17 10L19.5 8.25C19.75 8.06 20.1 8.25 20.1 8.56V15.44C20.1 15.75 19.75 15.94 19.5 15.75L17 14V10Z" fill="#FFFFFF" />
    </svg>
  );
}

export function GmailIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z" fill="#EA4335" />
      <path d="M0 5.457v2.182l12 9 12-9V5.457c0-2.023-2.309-3.178-3.927-1.964L12 9.548 3.927 3.493C2.309 2.28 0 3.434 0 5.457z" fill="#EA4335" />
      <path d="M0 7.636v11.73c0 .904.732 1.636 1.636 1.636h3.819V11.73L0 7.636z" fill="#0066DA" />
      <path d="M24 7.636v11.73c0 .904-.732 1.636-1.636 1.636h-3.819V11.73l5.455-4.094z" fill="#00AC47" />
      <path d="M5.455 21.002V11.73L12 16.64l6.545-4.91v9.272z" fill="#EA4335" />
      <path d="M18.545 3.493L12 8.402 5.455 3.493 3.927 2.35C2.309 1.135 0 2.29 0 4.314v3.322l12 9 12-9V4.314c0-2.024-2.309-3.18-3.927-1.964l-1.528 1.143z" fill="#EA4335" />
    </svg>
  );
}

export function GoogleCalendarIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect width="24" height="24" rx="4.5" fill="#1A73E8" />
      <rect x="3" y="7" width="18" height="14" rx="2" fill="#FFFFFF" />
      <path d="M7 3v3M17 3v3" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      <text x="12" y="17.5" fill="#1A73E8" fontSize="10" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">31</text>
    </svg>
  );
}

export function LinkedInIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect width="24" height="24" rx="4" fill="#0A66C2" />
      <path d="M19 19h-2.8v-4.5c0-1.1-.9-2-2-2s-2 .9-2 2V19H9.4V9.6h2.8v1.3c.6-.8 1.6-1.5 2.8-1.5 2.2 0 4 1.8 4 4V19zM5.5 8.1c-1 0-1.8-.8-1.8-1.8s.8-1.8 1.8-1.8 1.8.8 1.8 1.8-.8 1.8-1.8 1.8zm1.4 10.9H4.1V9.6h2.8V19z" fill="#FFFFFF" />
    </svg>
  );
}

export function ChatGptIcon({ className = 'size-6' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <path
          key={angle}
          d="M14.3 13.33V7.85A4.8 4.8 0 0 0 7.26 12.08"
          transform={angle ? `rotate(${angle} 12 12)` : undefined}
        />
      ))}
    </svg>
  );
}

export function GeminiIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="ms-gemini-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="50%" stopColor="#9B72CB" />
          <stop offset="100%" stopColor="#D96570" />
        </linearGradient>
      </defs>
      <path
        d="M12 2c.3 5.2 4.8 9.7 10 10-5.2.3-9.7 4.8-10 10-.3-5.2-4.8-9.7-10-10 5.2-.3 9.7-4.8 10-10z"
        fill="url(#ms-gemini-grad)"
      />
    </svg>
  );
}

export function ClaudeIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="#D97757" strokeWidth="2.1" strokeLinecap="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="2.2" fill="#D97757" stroke="none" />
      {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg, idx) => (
        <line
          key={deg}
          x1="12"
          y1={idx % 2 === 0 ? '3' : '5'}
          x2="12"
          y2="8.4"
          transform={`rotate(${deg} 12 12)`}
        />
      ))}
    </svg>
  );
}

export function WhatsappIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#25D366" />
      <path
        d="M8.8 7.5c-.3 0-.7.1-1 .5-.3.3-1.2 1.1-1.2 2.8s1.2 3.3 1.4 3.5c.2.2 2.4 3.8 5.9 5.2 2.9 1.1 3.5.9 4.1.8.6-.1 2-.8 2.3-1.6.3-.8.3-1.5.2-1.6-.1-.1-.3-.2-.7-.4s-2.1-1-2.4-1.1c-.3-.1-.5-.2-.8.2-.2.3-.9 1.1-1.1 1.4-.2.2-.4.3-.8.1-.4-.2-1.5-.6-2.9-1.8-1.1-1-1.8-2.2-2-2.5-.2-.3 0-.5.2-.7.2-.2.3-.4.5-.6.2-.2.2-.3.3-.6.1-.2 0-.4 0-.6s-.8-1.9-1.1-2.5c-.3-.6-.6-.5-.9-.5z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function TelegramIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#26A5E4" />
      <path
        d="M17.3 7.3L5.9 11.7c-.8.3-.8.8-.1 1l2.9.9 6.7-4.2c.3-.2.6-.1.4.1l-5.4 4.9-.2 3.1c.3 0 .5-.1.7-.3l1.5-1.5 3.1 2.3c.6.3 1 .1 1.1-.5l1.9-9.1c.2-.8-.3-1.2-.9-1z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function GoogleMeetIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="2.5" y="5.5" width="13.5" height="13" rx="2.5" fill="#00832D" />
      <rect x="2.5" y="5.5" width="7" height="6.5" rx="1.5" fill="#0066DA" />
      <rect x="2.5" y="12" width="7" height="6.5" rx="1.5" fill="#FFBA00" />
      <path d="M16 9.5l5.2-3.4a.8.8 0 0 1 1.3.7v10.4a.8.8 0 0 1-1.3.7L16 14.5V9.5z" fill="#00AC47" />
      <path d="M9.5 8.5h4v7h-4z" fill="#FFFFFF" rx="1" />
    </svg>
  );
}

export function TeamsIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="17.5" cy="7.5" r="2.2" fill="#7B83EB" />
      <path d="M15.5 10.5h4.2c.7 0 1.3.6 1.3 1.3v3.7a2.5 2.5 0 0 1-5 0v-5z" fill="#5059C9" />
      <rect x="2.5" y="5.5" width="12.5" height="12.5" rx="2.5" fill="#4B53BC" />
      <path d="M6.2 9.2h5.2v1.6H9.6v4.8H8v-4.8H6.2V9.2z" fill="#FFFFFF" />
    </svg>
  );
}

export function CanvaIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="ms-canva-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#00C4CC" />
          <stop offset="100%" stopColor="#7D2AE8" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="10.5" fill="url(#ms-canva-grad)" />
      <path
        d="M15.2 9.2a4.1 4.1 0 1 0 0 5.6"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DropboxIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="#0061FF" className={className} aria-hidden="true">
      <polygon points="7,3 2,6.2 7,9.4 12,6.2" />
      <polygon points="17,3 12,6.2 17,9.4 22,6.2" />
      <polygon points="2,12.6 7,15.8 12,12.6 7,9.4" />
      <polygon points="17,9.4 12,12.6 17,15.8 22,12.6" />
      <polygon points="12,14.1 7,17.3 12,20.5 17,17.3" />
    </svg>
  );
}

export function XTwitterIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function RedditIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#FF4500" />
      <circle cx="12" cy="13.3" r="5" fill="#FFFFFF" />
      <circle cx="7.4" cy="11.5" r="1.3" fill="#FFFFFF" />
      <circle cx="16.6" cy="11.5" r="1.3" fill="#FFFFFF" />
      <path d="M12 8.5l1.2-3.3 2.5.6" fill="none" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16.2" cy="6" r="1" fill="#FFFFFF" />
      <circle cx="10.1" cy="12.8" r="0.9" fill="#FF4500" />
      <circle cx="13.9" cy="12.8" r="0.9" fill="#FF4500" />
      <path d="M10 15.2c.6.6 3.4.6 4 0" fill="none" stroke="#FF4500" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function StackOverflowIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M17.5 19.5v-5h1.8v6.8H4.7v-6.8h1.8v5h11z" fill="#BCBBBB" />
      <path d="M8.3 15.1l7.9 1.6.3-1.7-7.9-1.6-.3 1.7zm1-3.8l7.3 3.4.7-1.6-7.3-3.4-.7 1.6zm2.1-3.7l6.2 5.2 1.1-1.4-6.2-5.2-1.1 1.4zM15.4 3l-1.4 1 4.8 6.5 1.4-1L15.4 3z" fill="#F48024" />
      <rect x="8.1" y="16.7" width="7.9" height="1.7" fill="#F48024" />
    </svg>
  );
}

export function GitlabIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 21L8.4 10.2h7.2L12 21z" fill="#E24329" />
      <path d="M12 21l-3.6-10.8H3.2L12 21z" fill="#FC6D26" />
      <path d="M3.2 10.2L2.1 13.7a.8.8 0 0 0 .3.9L12 21 3.2 10.2z" fill="#FCA326" />
      <path d="M3.2 10.2h5.2L6.2 3.4a.4.4 0 0 0-.8 0l-2.2 6.8z" fill="#E24329" />
      <path d="M12 21l3.6-10.8h5.2L12 21z" fill="#FC6D26" />
      <path d="M20.8 10.2l1.1 3.5a.8.8 0 0 1-.3.9L12 21l8.8-10.8z" fill="#FCA326" />
      <path d="M20.8 10.2h-5.2l2.2-6.8a.4.4 0 0 1 .8 0l2.2 6.8z" fill="#E24329" />
    </svg>
  );
}

export function JiraIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M20.4 11.4L12.7 3.7 12 3l-5.8 5.8-2.6 2.6a.9.9 0 0 0 0 1.2l5.2 5.2 3.2 3.2 5.8-5.8.1-.1 2.5-2.5a.9.9 0 0 0 0-1.2zM12 14.7L9.3 12 12 9.3 14.7 12 12 14.7z" fill="#2684FF" />
      <path d="M12 9.3A4.5 4.5 0 0 1 11.9 3l-5.7 5.7 3.1 3.1L12 9.3z" fill="#0052CC" />
      <path d="M14.7 12L12 14.7A4.5 4.5 0 0 1 12 21l5.8-5.8-3.1-3.2z" fill="#0052CC" />
    </svg>
  );
}

export function AsanaIcon({ className = 'size-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="#F06A6A" className={className} aria-hidden="true">
      <circle cx="12" cy="7.2" r="3.6" />
      <circle cx="6.8" cy="15.8" r="3.6" />
      <circle cx="17.2" cy="15.8" r="3.6" />
    </svg>
  );
}

/**
 * Intelligent Brand Detection & SVG Icon Resolver.
 * Automatically identifies apps by their URL, Name, or icon key.
 */
export function detectAppBrand(url = '', name = '', iconKey = '') {
  const target = `${url} ${name} ${iconKey}`.toLowerCase();

  if (target.includes('gmail') || target.includes('mail.google')) return 'gmail';
  if (target.includes('meet.google') || iconKey === 'gmeet') return 'google-meet';
  if (target.includes('calendar.google') || target.includes('gcal')) return 'google-calendar';
  if (target.includes('teams.microsoft') || iconKey === 'teams') return 'teams';
  if (target.includes('linkedin')) return 'linkedin';
  if (target.includes('github') || iconKey === 'git-branch') return 'github';
  if (target.includes('gitlab')) return 'gitlab';
  if (target.includes('stackoverflow') || target.includes('stack overflow')) return 'stackoverflow';
  if (target.includes('figma')) return 'figma';
  if (target.includes('canva')) return 'canva';
  if (target.includes('docs.google') || target.includes('google docs') || iconKey === 'gdocs') return 'google-docs';
  if (target.includes('sheets.google') || target.includes('google sheets') || iconKey === 'gsheets') return 'google-sheets';
  if (target.includes('drive.google') || target.includes('gdrive') || target.includes('google drive')) return 'google-drive';
  if (target.includes('dropbox')) return 'dropbox';
  if (target.includes('slack')) return 'slack';
  if (target.includes('notion')) return 'notion';
  if (target.includes('vscode') || target.includes('code.visualstudio')) return 'vscode';
  if (target.includes('discord')) return 'discord';
  if (target.includes('whatsapp') || target.includes('wa.me')) return 'whatsapp';
  if (target.includes('telegram') || target.includes('t.me')) return 'telegram';
  if (target.includes('reddit')) return 'reddit';
  if (target.includes('twitter.com') || target.includes('x.com') || iconKey === 'x-twitter') return 'x-twitter';
  if (target.includes('spotify')) return 'spotify';
  if (target.includes('youtube') || target.includes('youtu.be')) return 'youtube';
  if (target.includes('linear.app') || target.includes('linear')) return 'linear';
  if (target.includes('trello')) return 'trello';
  if (target.includes('jira') || target.includes('atlassian')) return 'jira';
  if (target.includes('asana')) return 'asana';
  if (target.includes('zoom.us') || target.includes('zoom')) return 'zoom';
  if (target.includes('openai') || target.includes('chatgpt')) return 'chatgpt';
  if (target.includes('gemini.google') || iconKey === 'gemini') return 'gemini';
  if (target.includes('claude.ai') || target.includes('anthropic') || iconKey === 'claude') return 'claude';

  return null;
}

/**
 * Renders the authentic official brand SVG or falls back to custom/generic icon.
 */
export default function BrandAppIcon({
  url = '',
  name = '',
  iconKey = '',
  className = 'size-6',
  fallbackIcon: FallbackIcon = Globe,
}) {
  const brand = detectAppBrand(url, name, iconKey);

  switch (brand) {
    case 'gmail':
      return <GmailIcon className={className} />;
    case 'google-meet':
      return <GoogleMeetIcon className={className} />;
    case 'google-calendar':
      return <GoogleCalendarIcon className={className} />;
    case 'teams':
      return <TeamsIcon className={className} />;
    case 'linkedin':
      return <LinkedInIcon className={className} />;
    case 'github':
      return <GithubIcon className={cn('text-ink-900 dark:text-white', className)} />;
    case 'gitlab':
      return <GitlabIcon className={className} />;
    case 'stackoverflow':
      return <StackOverflowIcon className={className} />;
    case 'figma':
      return <FigmaIcon className={className} />;
    case 'canva':
      return <CanvaIcon className={className} />;
    case 'google-docs':
      return <GoogleDocsIcon className={className} />;
    case 'google-sheets':
      return <GoogleSheetsIcon className={className} />;
    case 'google-drive':
      return <GoogleDriveIcon className={className} />;
    case 'dropbox':
      return <DropboxIcon className={className} />;
    case 'slack':
      return <SlackIcon className={className} />;
    case 'notion':
      return <NotionIcon className={cn('text-ink-900 dark:text-white', className)} />;
    case 'vscode':
      return <VscodeIcon className={className} />;
    case 'discord':
      return <DiscordIcon className={cn('text-[#5865F2]', className)} />;
    case 'whatsapp':
      return <WhatsappIcon className={className} />;
    case 'telegram':
      return <TelegramIcon className={className} />;
    case 'reddit':
      return <RedditIcon className={className} />;
    case 'x-twitter':
      return <XTwitterIcon className={cn('text-ink-900 dark:text-white', className)} />;
    case 'spotify':
      return <SpotifyIcon className={cn('text-[#1DB954]', className)} />;
    case 'youtube':
      return <YoutubeIcon className={cn('text-[#FF0000]', className)} />;
    case 'linear':
      return <LinearIcon className={cn('text-[#5E6AD2]', className)} />;
    case 'trello':
      return <TrelloIcon className={className} />;
    case 'jira':
      return <JiraIcon className={className} />;
    case 'asana':
      return <AsanaIcon className={className} />;
    case 'zoom':
      return <ZoomIcon className={className} />;
    case 'chatgpt':
      return <ChatGptIcon className={cn('text-[#10A37F]', className)} />;
    case 'gemini':
      return <GeminiIcon className={className} />;
    case 'claude':
      return <ClaudeIcon className={className} />;
    default:
      return <FallbackIcon className={className} />;
  }
}
