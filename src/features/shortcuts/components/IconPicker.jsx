import { useState } from 'react';
import {
  Globe,
  GitBranch,
  Terminal,
  Database,
  BookOpen,
  Mail,
  Calendar,
  MessageSquare,
  Music,
  Palette,
  FileText,
  Code,
  CheckCircle,
  Video,
  Briefcase,
  Sparkles,
  Layers,
  Link as LinkIcon,
  Upload,
} from 'lucide-react';
import {
  GithubIcon,
  GitlabIcon,
  StackOverflowIcon,
  FigmaIcon,
  CanvaIcon,
  GoogleDriveIcon,
  GoogleDocsIcon,
  GoogleSheetsIcon,
  GoogleCalendarIcon,
  GoogleMeetIcon,
  GmailIcon,
  DropboxIcon,
  SlackIcon,
  TeamsIcon,
  NotionIcon,
  VscodeIcon,
  DiscordIcon,
  WhatsappIcon,
  TelegramIcon,
  LinkedInIcon,
  XTwitterIcon,
  RedditIcon,
  SpotifyIcon,
  YoutubeIcon,
  LinearIcon,
  TrelloIcon,
  JiraIcon,
  AsanaIcon,
  ZoomIcon,
  ChatGptIcon,
  GeminiIcon,
  ClaudeIcon,
} from './BrandAppIcon';
import { ACCENTS } from '../../../lib/constants';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';

export const APP_ICONS_MAP = {
  chatgpt: ChatGptIcon,
  gemini: GeminiIcon,
  claude: ClaudeIcon,
  gmail: GmailIcon,
  gdrive: GoogleDriveIcon,
  gdocs: GoogleDocsIcon,
  gsheets: GoogleSheetsIcon,
  gcal: GoogleCalendarIcon,
  gmeet: GoogleMeetIcon,
  github: GithubIcon,
  gitlab: GitlabIcon,
  vscode: VscodeIcon,
  stackoverflow: StackOverflowIcon,
  figma: FigmaIcon,
  canva: CanvaIcon,
  notion: NotionIcon,
  slack: SlackIcon,
  teams: TeamsIcon,
  discord: DiscordIcon,
  whatsapp: WhatsappIcon,
  telegram: TelegramIcon,
  linkedin: LinkedInIcon,
  'x-twitter': XTwitterIcon,
  reddit: RedditIcon,
  dropbox: DropboxIcon,
  trello: TrelloIcon,
  jira: JiraIcon,
  asana: AsanaIcon,
  linear: LinearIcon,
  zoom: ZoomIcon,
  youtube: YoutubeIcon,
  spotify: SpotifyIcon,
  globe: Globe,
  'git-branch': GitBranch,
  terminal: Terminal,
  database: Database,
  'book-open': BookOpen,
  mail: Mail,
  calendar: Calendar,
  'message-square': MessageSquare,
  music: Music,
  palette: Palette,
  'file-text': FileText,
  code: Code,
  'check-circle': CheckCircle,
  video: Video,
  briefcase: Briefcase,
  sparkles: Sparkles,
  layers: Layers,
  link: LinkIcon,
};

export const AVAILABLE_COLORS = Object.keys(ACCENTS);

/**
 * Visual icon and color picker for application shortcuts.
 */
export default function IconPicker({
  selectedIcon = 'globe',
  selectedColor = 'sky',
  onSelectIcon,
  onSelectColor,
}) {
  const { t } = useT();
  const IconComponent = APP_ICONS_MAP[selectedIcon] || Globe;
  const accent = ACCENTS[selectedColor] || ACCENTS.sky;

  return (
    <div className="space-y-4 rounded-2xl border border-ink-100 bg-ink-50/50 p-4 dark:border-ink-800 dark:bg-ink-850/50">
      {/* Live Preview */}
      <div className="flex items-center gap-3">
        <div
          className={cn(
            'grid size-12 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-soft transition-all',
            accent.gradient,
          )}
        >
          <IconComponent className="size-6" />
        </div>
        <div>
          <p className="text-xs font-semibold text-ink-800 dark:text-ink-100">
            {t('ui.icon_color_accent')}
          </p>
          <p className="text-[11px] text-ink-500 dark:text-ink-400">
            {t('ui.customize_how_your_application_launcher_tile_app')}
          </p>
        </div>
      </div>

      {/* Color Swatches */}
      <div>
        <label className="block text-xs font-medium text-ink-600 dark:text-ink-300 mb-1.5">
          {t('ui.accent_color')}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {AVAILABLE_COLORS.map((c) => {
            const acc = ACCENTS[c];
            if (!acc) return null;
            const isSelected = selectedColor === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onSelectColor(c)}
                title={t(`ui.color.${c}`)}
                aria-label={t('apps.form.selectColor', { color: t(`ui.color.${c}`) })}
                className={cn(
                  'grid size-6.5 place-items-center rounded-full transition-all',
                  acc.solid,
                  isSelected
                    ? 'ring-4 ring-brand-500/30 scale-110 shadow-sm'
                    : 'opacity-85 hover:opacity-100 hover:scale-105',
                )}
              >
                {isSelected && <span className="size-2 rounded-full bg-white shadow-sm" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Icon Grid */}
      <div>
        <label className="block text-xs font-medium text-ink-600 dark:text-ink-300 mb-1.5">
          {t('ui.select_icon')}
        </label>
        <div className="grid max-h-52 grid-cols-6 gap-2 overflow-y-auto p-1 sm:grid-cols-9">
          {Object.entries(APP_ICONS_MAP).map(([key, Comp]) => {
            const isSelected = selectedIcon === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectIcon(key)}
                title={key}
                className={cn(
                  'grid size-9 place-items-center rounded-xl border transition-all',
                  isSelected
                    ? 'border-brand-500 bg-brand-50 text-brand-600 ring-2 ring-brand-500/20 dark:border-brand-400 dark:bg-brand-950/40 dark:text-brand-300'
                    : 'border-ink-200 bg-white text-ink-600 hover:border-brand-200 hover:bg-ink-50 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-750',
                )}
              >
                <Comp className="size-4" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
