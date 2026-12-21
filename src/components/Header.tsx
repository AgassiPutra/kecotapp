import {
  ArrowLeftRight,
  Cpu,
  Download,
  Globe,
  Layers,
  Moon,
  Sun,
} from 'lucide-react';
import { getEnvironmentBadgeLabel, isDesktop } from '../services/engineAdapter';
import { useCompressorStore } from '../store/useCompressorStore';

const DESKTOP_RELEASES_URL =
  import.meta.env.VITE_DESKTOP_RELEASES_URL ||
  'https://github.com/AgassiPutra/kecotapp/releases/latest';

interface HeaderProps {
  onOpenConvertTools: () => void;
}

export function Header({ onOpenConvertTools }: HeaderProps) {
  const theme = useCompressorStore((state) => state.theme);
  const toggleTheme = useCompressorStore((state) => state.toggleTheme);

  const desktopMode = isDesktop();
  const envBadge = getEnvironmentBadgeLabel();

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200/90 bg-white/85 backdrop-blur-md transition-colors dark:border-[#232832] dark:bg-[#14171D]/85">
      <div className="mx-auto flex h-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left: Logo + App Name + Environment Badge */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#3B82F6]/30 bg-[#3B82F6]/12 text-[#3B82F6] shadow-xs">
            <Layers className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-[#F3F4F6]">
            Kecot
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100/90 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF]">
            {desktopMode ? (
              <Cpu className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
            ) : (
              <Globe className="h-3 w-3 text-[#3B82F6]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{envBadge}</span>
            <span className="sm:hidden">{desktopMode ? 'Desktop' : 'Web'}</span>
          </span>
        </div>

        {/* Right: Convert Tools + Desktop CTA (Web only) + Theme Toggle */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenConvertTools}
            title="Convert Images to PDF or PDF pages to Images"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#3B82F6]/45 hover:bg-[#3B82F6]/8 hover:text-[#3B82F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10]/70 dark:text-[#9CA3AF] dark:hover:border-[#3B82F6]/50 dark:hover:bg-[#1B2028] dark:hover:text-[#60A5FA]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-[#3B82F6]" aria-hidden="true" />
            <span className="hidden sm:inline">Images ↔ PDF</span>
            <span className="sm:hidden">Convert</span>
          </button>

          {!desktopMode && (
            <a
              href={DESKTOP_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10]/70 dark:text-[#9CA3AF] dark:hover:border-[#323947] dark:hover:bg-[#1B2028] dark:hover:text-[#F3F4F6]"
            >
              <Download className="h-3.5 w-3.5 text-[#3B82F6]" aria-hidden="true" />
              <span className="hidden sm:inline">Download Desktop App</span>
              <span className="sm:hidden">Desktop App</span>
            </a>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
            }
            title={
              theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10]/70 dark:text-[#9CA3AF] dark:hover:border-[#323947] dark:hover:bg-[#1B2028] dark:hover:text-[#F3F4F6]"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
