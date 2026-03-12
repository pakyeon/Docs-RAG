import { MessageSquare, FileText, Settings, Menu } from 'lucide-react';
import { Button } from '@/sidepanel/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/sidepanel/components/ui/dropdown-menu';

type View = 'chat' | 'indexes' | 'settings' | 'onboarding';

interface HeaderProps {
  currentView: View;
  onNavigate: (view: View) => void;
}

export default function Header({ currentView, onNavigate }: HeaderProps) {
  return (
    <header className="flex items-center justify-between px-4 py-3 border-b border-border bg-gradient-to-r from-card via-card to-primary/5 relative z-10 shadow-sm">
      <div className="flex items-center gap-2">
        <img src="/icons/logo-icon.png" alt="Docs RAG" width={22} height={22} className="rounded" />
        <h1 className="text-base font-bold text-foreground">
          Docs RAG
        </h1>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Menu">
            <Menu className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[160px]">
          <DropdownMenuGroup>
            <DropdownMenuItem
              onClick={() => onNavigate('chat')}
              className={currentView === 'chat' ? 'bg-accent font-medium' : ''}
            >
              <MessageSquare />
              Chat
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => onNavigate('indexes')}
              className={currentView === 'indexes' ? 'bg-accent font-medium' : ''}
            >
              <FileText />
              Indexes
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => onNavigate('settings')}
              className={currentView === 'settings' ? 'bg-accent font-medium' : ''}
            >
              <Settings />
              Settings
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
