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
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M22.28 10.55a6.04 6.04 0 0 0-.52-4.91 6.13 6.13 0 0 0-6.52-2.9 6.06 6.06 0 0 0-4.66-2.07c-2.6 0-4.88 1.63-5.71 4.09a6.07 6.07 0 0 0-4.22 3.06 6.13 6.13 0 0 0 .81 7.12 6.04 6.04 0 0 0 .52 4.91 6.13 6.13 0 0 0 6.52 2.9 6.06 6.06 0 0 0 4.66 2.07c2.6 0 4.88-1.63 5.71-4.09a6.07 6.07 0 0 0 4.22-3.06 6.13 6.13 0 0 0-.81-7.12zm-8.81 10.73c-1.28 0-2.46-.51-3.32-1.34l.11-.06 5.5-3.17c.28-.16.45-.46.45-.78V9.12l2.36 1.36c.03.02.04.05.04.08v6.36c0 2.41-1.95 4.36-4.36 4.36l.22.04zm-8.77-4.14a4.34 4.34 0 0 1-.58-3.53l.11.07 5.5 3.17c.28.16.63.16.91 0l6.76-3.9-2.36-1.36c-.03-.02-.06-.02-.09 0l-5.5 3.17c-2.09 1.2-4.75.49-5.96-1.6l.11-.02zm-1.04-8.88c.4 1.22 1.3 2.19 2.49 2.65l-.01-.13V4.43c0-.32.17-.62.45-.78l6.76-3.9-2.36-1.36c-.03-.02-.06-.01-.08 0L5.42 1.56c-2.09 1.2-2.8 3.86-1.6 5.95l.14.05zm14.11-1.85l-5.5-3.17a1.05 1.05 0 0 0-.91 0L5.6 7.15l2.36 1.36c.03.02.06.01.08 0l5.5-3.17c2.09-1.2 4.75-.49 5.96 1.6.38.65.57 1.38.57 2.12l-.12-.07zm3.17 4.19c.4-1.22.25-2.56-.42-3.64l-.11.06-5.5 3.17c-.28.16-.45.46-.45.78v6.81l2.36-1.36c.03-.02.04-.05.04-.08V9.75c0-1.67-.95-3.14-2.4-3.86l.08.01zm-7.65 3.88l-2.73-1.58 2.73-1.58 2.73 1.58-2.73 1.58z" />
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
  if (target.includes('calendar.google') || target.includes('gcal')) return 'google-calendar';
  if (target.includes('linkedin')) return 'linkedin';
  if (target.includes('github') || iconKey === 'git-branch') return 'github';
  if (target.includes('figma')) return 'figma';
  if (target.includes('drive.google') || target.includes('docs.google') || target.includes('sheets.google') || target.includes('gdrive')) return 'google-drive';
  if (target.includes('slack')) return 'slack';
  if (target.includes('notion')) return 'notion';
  if (target.includes('vscode') || target.includes('code.visualstudio')) return 'vscode';
  if (target.includes('discord')) return 'discord';
  if (target.includes('spotify')) return 'spotify';
  if (target.includes('youtube') || target.includes('youtu.be')) return 'youtube';
  if (target.includes('linear.app') || target.includes('linear')) return 'linear';
  if (target.includes('trello')) return 'trello';
  if (target.includes('zoom.us') || target.includes('zoom')) return 'zoom';
  if (target.includes('openai') || target.includes('chatgpt')) return 'chatgpt';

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
    case 'google-calendar':
      return <GoogleCalendarIcon className={className} />;
    case 'linkedin':
      return <LinkedInIcon className={className} />;
    case 'github':
      return <GithubIcon className={cn('text-ink-900 dark:text-white', className)} />;
    case 'figma':
      return <FigmaIcon className={className} />;
    case 'google-drive':
      return <GoogleDriveIcon className={className} />;
    case 'slack':
      return <SlackIcon className={className} />;
    case 'notion':
      return <NotionIcon className={cn('text-ink-900 dark:text-white', className)} />;
    case 'vscode':
      return <VscodeIcon className={className} />;
    case 'discord':
      return <DiscordIcon className={cn('text-[#5865F2]', className)} />;
    case 'spotify':
      return <SpotifyIcon className={cn('text-[#1DB954]', className)} />;
    case 'youtube':
      return <YoutubeIcon className={cn('text-[#FF0000]', className)} />;
    case 'linear':
      return <LinearIcon className={cn('text-[#5E6AD2]', className)} />;
    case 'trello':
      return <TrelloIcon className={className} />;
    case 'zoom':
      return <ZoomIcon className={className} />;
    case 'chatgpt':
      return <ChatGptIcon className={cn('text-[#10A37F]', className)} />;
    default:
      return <FallbackIcon className={className} />;
  }
}
