import React from 'react';
import { Compass, Home, Library, User } from 'lucide-react';
import type { NavigationTab } from '../core/types';
import { navigationActions, useNavigationStore } from '../store/navigationStore';

const NAV_ITEMS: Array<{
  id: NavigationTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Compass },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'profile', label: 'Profile', icon: User },
];

export const BottomNavBar: React.FC = React.memo(() => {
  const activeTab = useNavigationStore((s) => s.activeTab);
  const hasSubView = useNavigationStore((s) => s.routeStack.length > 0);

  return (
    <nav
      aria-label="Navigasi Utama"
      className="fixed bottom-0 inset-x-0 z-40 bg-[#0B0B0F]/92 backdrop-blur-2xl border-t border-white/[0.07] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="max-w-5xl mx-auto grid grid-cols-4 h-16 px-2">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (isActive && hasSubView) {
                  navigationActions.setTab(id);
                } else {
                  navigationActions.setTab(id);
                }
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${
                isActive ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 w-8 h-[2.5px] rounded-b-full bg-crimson-500 shadow-crimson" />
              )}
              <Icon
                className={`w-5 h-5 transition-transform duration-200 ${
                  isActive ? 'text-crimson-500 scale-105' : ''
                }`}
              />
              <span className="text-[11px] font-semibold tracking-tight">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
});

BottomNavBar.displayName = 'BottomNavBar';
