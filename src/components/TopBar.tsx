import { Cpu, Menu } from 'lucide-react'
import type { NavSection } from '../types/codeguard'

interface TopBarProps {
  activeSection: NavSection
  onOpenMobileMenu: () => void
}

const SECTION_TITLES: Record<NavSection, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Developer Dashboard',
    subtitle: 'Workspace overview and supported language runtimes',
  },
  analyzer: {
    title: 'Code Analyzer',
    subtitle: 'Inspect code for bugs, security risks, quality, and suggestions',
  },
  history: {
    title: 'Analysis History',
    subtitle: 'Past scans and saved diagnostic reports',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Editor preferences and workspace configuration',
  },
}

export function TopBar({ activeSection, onOpenMobileMenu }: TopBarProps) {
  const { title, subtitle } = SECTION_TITLES[activeSection]

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-btn mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={18} />
        </button>
        <div className="topbar-title-group">
          <h1 className="topbar-title">{title}</h1>
          <p className="topbar-subtitle">{subtitle}</p>
        </div>
      </div>

      <div className="topbar-right">
        <span className="badge badge-accent">
          <Cpu size={13} />
          <span>Local Static Engine</span>
        </span>
      </div>
    </header>
  )
}
