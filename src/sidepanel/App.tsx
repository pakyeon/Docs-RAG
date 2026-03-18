import { lazy, Suspense, useEffect, useState } from 'react';
import Header from './components/Header';
import { TooltipProvider } from '@/sidepanel/components/ui/tooltip';
import type { ExtensionSettings } from '@/types';

const OnboardingFlow = lazy(() => import('./components/OnboardingFlow'));
const ChatPanel = lazy(() => import('./components/ChatPanel'));
const IndexManager = lazy(() => import('./components/IndexManager'));
const SettingsPanel = lazy(() => import('./components/SettingsPanel'));

type View = 'chat' | 'indexes' | 'settings' | 'onboarding';

export default function App() {
  const [currentView, setCurrentView] = useState<View>('onboarding');
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('system');

  useEffect(() => {
    // Check if onboarding is complete
    chrome.storage.local.get('docs_rag_settings', (result) => {
      const settings = result.docs_rag_settings as Partial<ExtensionSettings> | undefined;
      if (settings?.theme) {
        setTheme(settings.theme);
      }
      if (settings?.onboardingComplete && (settings?.openaiApiKey || settings?.googleApiKey)) {
        setCurrentView('chat');
      }
    });
  }, []);

  useEffect(() => {
    // Apply theme: bridge data-theme and .dark class for shadcn
    const root = document.documentElement;
    if (theme === 'system') {
      root.removeAttribute('data-theme');
      // For system theme, use media query — add .dark if system prefers dark
      const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.classList.toggle('dark', isDark);
    } else if (theme === 'dark') {
      root.setAttribute('data-theme', 'dark');
      root.classList.add('dark');
    } else {
      root.setAttribute('data-theme', 'light');
      root.classList.remove('dark');
    }
  }, [theme]);

  // Listen for system theme changes
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => {
      document.documentElement.classList.toggle('dark', e.matches);
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  const handleOnboardingComplete = () => {
    setCurrentView('chat');
  };

  if (currentView === 'onboarding') {
    return (
      <TooltipProvider>
        <Suspense fallback={<div className="flex h-screen items-center justify-center text-sm text-muted-foreground">Loading Docs RAG...</div>}>
          <OnboardingFlow onComplete={handleOnboardingComplete} />
        </Suspense>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex flex-col h-screen overflow-hidden">
        <Header currentView={currentView} onNavigate={setCurrentView} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted-foreground">Loading panel...</div>}>
            {currentView === 'chat' && <ChatPanel />}
            {currentView === 'indexes' && <IndexManager />}
            {currentView === 'settings' && (
              <SettingsPanel
                onNavigate={setCurrentView}
                theme={theme}
                onThemeChange={setTheme}
              />
            )}
          </Suspense>
        </main>
      </div>
    </TooltipProvider>
  );
}
