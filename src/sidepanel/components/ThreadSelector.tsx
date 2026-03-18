import type { StoredChatThread } from '@/sidepanel/lib/chat-persistence';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/sidepanel/components/ui/select';

interface ThreadSelectorProps {
  threads: StoredChatThread[];
  activeThreadId: string | null;
  onSelect: (threadId: string) => void;
}

export default function ThreadSelector({ threads, activeThreadId, onSelect }: ThreadSelectorProps) {
  if (threads.length === 0) {
    return null;
  }

  return (
    <Select value={activeThreadId || threads[0]?.id} onValueChange={onSelect}>
      <SelectTrigger size="sm" className="w-full min-w-0 bg-background/80">
        <SelectValue placeholder="Recent threads" />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectGroup>
          {threads.map((thread) => (
            <SelectItem key={thread.id} value={thread.id}>
              {thread.title}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
