import { Cpu, Menu } from 'lucide-react'
import {
  getGlobalEngineStatus,
  type BackendHealthStatus,
} from '../services/analyzeClient'
import type { NavSection } from '../types/codeguard'

interface TopBarProps {
  activeSection: NavSection
  isMobileMenuOpen: boolean
  onOpenMobileMenu: () => void
  backendHealth: BackendHealthStatus | null
  isCheckingHealth: boolean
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

export function TopBar({
  activeSection,
  isMobileMenuOpen,
  onOpenMobileMenu,
  backendHealth,
  isCheckingHealth,
}: TopBarProps) {
  const { title, subtitle } = SECTION_TITLES[activeSection]
  const engine = getGlobalEngineStatus(backendHealth, isCheckingHealth)
  const badgeClass =
    engine.tone === 'warning'
      ? 'badge badge-warning'
      : engine.tone === 'success'
        ? 'badge badge-success'
        : 'badge badge-accent'

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-btn mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          aria-expanded={isMobileMenuOpen}
          aria-controls="primary-sidebar"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <div className="topbar-title-group">
          <h1 className="topbar-title">{title}</h1>
          <p className="topbar-subtitle">{subtitle}</p>
        </div>
      </div>

      <div className="topbar-right">
        <span className={badgeClass} role="status" aria-live="polite">
          <Cpu size={13} aria-hidden="true" />
          <span>{engine.label}</span>
        </span>
      </div>
    </header>
  )
}
