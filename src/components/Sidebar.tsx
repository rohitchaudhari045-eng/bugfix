import {
  Bug,
  Code2,
  History,
  LayoutDashboard,
  Settings,
  X,
} from 'lucide-react'
import type { NavSection } from '../types/codeguard'

interface SidebarProps {
  activeSection: NavSection
  onSelectSection: (section: NavSection) => void
  isOpen: boolean
  onClose: () => void
}

const NAV_ITEMS: ReadonlyArray<{
  id: NavSection
  label: string
  icon: typeof LayoutDashboard
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'analyzer', label: 'Code Analyzer', icon: Code2 },
  { id: 'history', label: 'Analysis History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export function Sidebar({
  activeSection,
  onSelectSection,
  isOpen,
  onClose,
}: SidebarProps) {
  const handleSelect = (section: NavSection) => {
    onSelectSection(section)
    onClose()
  }

  return (
    <>
      <div
        className={`sidebar-backdrop ${isOpen ? 'is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className={`sidebar ${isOpen ? 'is-open' : ''}`} aria-label="Primary">
        <div className="sidebar-header">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Bug size={18} strokeWidth={2.2} />
            </div>
            <div className="brand-text">
              <span className="brand-name">BugFix</span>
              <span className="brand-subtitle">Find Bugs. Fix Code.</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn sidebar-close-btn"
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        </div>

        <div className="sidebar-nav-label">Workspace</div>
        <nav className="sidebar-nav">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeSection === id
            return (
              <button
                key={id}
                type="button"
                className={`nav-item ${isActive ? 'is-active' : ''}`}
                onClick={() => handleSelect(id)}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon size={17} className="nav-item-icon" />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="engine-status-card">
            <div className="engine-status-row">
              <span className="status-dot is-active" aria-hidden="true" />
              <span>Engine: Local Static</span>
            </div>
            <p className="engine-status-note">
              Rule-based checks active for Python &amp; JavaScript.
            </p>
          </div>
        </div>
      </aside>
    </>
  )
}
