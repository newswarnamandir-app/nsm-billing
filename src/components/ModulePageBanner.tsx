import React from 'react';
import { ArrowLeft } from 'lucide-react';

export type ModuleThemeId =
  | 'obsidian-gold'
  | 'sapphire'
  | 'emerald'
  | 'ruby'
  | 'charcoal-amber';

export interface ModuleBannerTab {
  id: string;
  label: string;
  badge?: string | number;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}

interface ModulePageBannerProps {
  theme: ModuleThemeId;
  title: string;
  subtitle?: string;
  bengaliTitle?: string;
  eyebrow?: string;
  onBackHome: () => void;
  tabs?: ModuleBannerTab[];
  rightSlot?: React.ReactNode;
}

const THEME_STYLES: Record<
  ModuleThemeId,
  {
    bg: string;
    border: string;
    barGradient: string;
    eyebrow: string;
    title: string;
    subtitle: string;
    backBtn: string;
    tabContainer: string;
    tabActive: string;
    tabIdle: string;
    badgeActive: string;
    badgeIdle: string;
  }
> = {
  'obsidian-gold': {
    bg: 'bg-[#0B132B]',
    border: 'border-[#B8860B]/45',
    barGradient: 'linear-gradient(90deg, #8C6209 0%, #D4AF37 50%, #8C6209 100%)',
    eyebrow: 'text-[#D4AF37]',
    title: 'text-[#F5E6C4]',
    subtitle: 'text-slate-300/90',
    backBtn:
      'border-[#D4AF37]/40 bg-white/5 text-[#F5E6C4] hover:border-[#D4AF37] hover:bg-[#D4AF37] hover:text-[#0B132B]',
    tabContainer: 'bg-black/25 border-white/10',
    tabActive: 'bg-[#B8860B] text-white shadow-xs',
    tabIdle: 'text-slate-200/85 hover:bg-white/10 hover:text-white',
    badgeActive: 'bg-black/25 text-[#FEF3C7]',
    badgeIdle: 'bg-white/15 text-[#F5E6C4]',
  },
  sapphire: {
    bg: 'bg-[#102A43]',
    border: 'border-[#1D4ED8]/45',
    barGradient: 'linear-gradient(90deg, #1E3A8A 0%, #3B82F6 50%, #1D4ED8 100%)',
    eyebrow: 'text-[#93C5FD]',
    title: 'text-white',
    subtitle: 'text-slate-200/85',
    backBtn:
      'border-[#60A5FA]/40 bg-white/5 text-blue-100 hover:border-[#60A5FA] hover:bg-[#1D4ED8] hover:text-white',
    tabContainer: 'bg-black/25 border-white/10',
    tabActive: 'bg-[#1D4ED8] text-white shadow-xs',
    tabIdle: 'text-blue-100/85 hover:bg-white/10 hover:text-white',
    badgeActive: 'bg-black/25 text-blue-100',
    badgeIdle: 'bg-white/15 text-blue-100',
  },
  emerald: {
    bg: 'bg-[#063B2C]',
    border: 'border-[#047857]/55',
    barGradient: 'linear-gradient(90deg, #065F46 0%, #10B981 50%, #047857 100%)',
    eyebrow: 'text-[#6EE7B7]',
    title: 'text-white',
    subtitle: 'text-emerald-100/85',
    backBtn:
      'border-[#34D399]/40 bg-white/5 text-emerald-100 hover:border-[#34D399] hover:bg-[#047857] hover:text-white',
    tabContainer: 'bg-black/25 border-white/10',
    tabActive: 'bg-[#047857] text-white shadow-xs',
    tabIdle: 'text-emerald-100/85 hover:bg-white/10 hover:text-white',
    badgeActive: 'bg-black/25 text-emerald-100',
    badgeIdle: 'bg-white/15 text-emerald-100',
  },
  ruby: {
    bg: 'bg-[#4C0E20]',
    border: 'border-[#9F1239]/55',
    barGradient: 'linear-gradient(90deg, #881337 0%, #E11D48 50%, #9F1239 100%)',
    eyebrow: 'text-[#FDA4AF]',
    title: 'text-white',
    subtitle: 'text-rose-100/85',
    backBtn:
      'border-[#FDA4AF]/40 bg-white/5 text-rose-100 hover:border-[#FDA4AF] hover:bg-[#9F1239] hover:text-white',
    tabContainer: 'bg-black/25 border-white/10',
    tabActive: 'bg-[#9F1239] text-white shadow-xs',
    tabIdle: 'text-rose-100/85 hover:bg-white/10 hover:text-white',
    badgeActive: 'bg-black/25 text-rose-100',
    badgeIdle: 'bg-white/15 text-rose-100',
  },
  'charcoal-amber': {
    bg: 'bg-[#1C1917]',
    border: 'border-[#B45309]/50',
    barGradient: 'linear-gradient(90deg, #92400E 0%, #F59E0B 50%, #B45309 100%)',
    eyebrow: 'text-[#FCD34D]',
    title: 'text-[#FEF3C7]',
    subtitle: 'text-stone-300/90',
    backBtn:
      'border-[#F59E0B]/40 bg-white/5 text-amber-100 hover:border-[#F59E0B] hover:bg-[#B45309] hover:text-white',
    tabContainer: 'bg-black/30 border-white/10',
    tabActive: 'bg-[#B45309] text-white shadow-xs',
    tabIdle: 'text-stone-200/85 hover:bg-white/10 hover:text-white',
    badgeActive: 'bg-black/25 text-amber-100',
    badgeIdle: 'bg-white/15 text-amber-100',
  },
};

export const ModulePageBanner: React.FC<ModulePageBannerProps> = ({
  theme,
  title,
  subtitle,
  bengaliTitle,
  eyebrow,
  onBackHome,
  tabs,
  rightSlot,
}) => {
  const palette = THEME_STYLES[theme];

  return (
    <section
      className={`no-print mb-5 overflow-hidden rounded-2xl border ${palette.border} ${palette.bg} text-white shadow-[0_14px_34px_-18px_rgba(11,19,43,0.45)]`}
    >
      <div className="h-[3px] w-full" style={{ background: palette.barGradient }} />
      <div className="flex flex-col gap-3.5 px-4 py-3.5 sm:px-6 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <button
            type="button"
            onClick={onBackHome}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-bold transition-colors ${palette.backBtn}`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Home</span>
          </button>

          <div className="min-w-0">
            {eyebrow && (
              <div
                className={`text-[10px] font-bold uppercase tracking-[0.14em] ${palette.eyebrow}`}
              >
                {eyebrow}
              </div>
            )}
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className={`font-display text-xl font-bold leading-tight sm:text-2xl ${palette.title}`}>
                {title}
              </h1>
              {bengaliTitle && (
                <span
                  className={`text-sm font-semibold opacity-90 ${palette.eyebrow}`}
                  style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
                >
                  {bengaliTitle}
                </span>
              )}
            </div>
            {subtitle && (
              <p className={`mt-0.5 text-xs leading-snug ${palette.subtitle}`}>{subtitle}</p>
            )}
          </div>
        </div>

        {(tabs && tabs.length > 0) || rightSlot ? (
          <div className="flex flex-wrap items-center gap-2.5">
            {tabs && tabs.length > 0 && (
              <div
                role="tablist"
                aria-label={`${title} views`}
                className={`inline-flex flex-wrap items-center gap-1 rounded-xl border p-1 ${palette.tabContainer}`}
              >
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={tab.active}
                    disabled={tab.disabled}
                    onClick={tab.onClick}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                      tab.active ? palette.tabActive : palette.tabIdle
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.badge !== undefined && tab.badge !== null && tab.badge !== '' && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-extrabold tabular-nums ${
                          tab.active ? palette.badgeActive : palette.badgeIdle
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            {rightSlot}
          </div>
        ) : null}
      </div>
    </section>
  );
};
