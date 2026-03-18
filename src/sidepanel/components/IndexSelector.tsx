import { useState, useRef, useEffect } from 'react';
import type { DocsIndex } from '@/types';
import { Button } from '@/sidepanel/components/ui/button';
import { Checkbox } from '@/sidepanel/components/ui/checkbox';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface IndexSelectorProps {
  indexes: DocsIndex[];
  selectedIds: string[];
  currentSiteIds?: string[];
  recentIds?: string[];
  onChange: (ids: string[]) => void;
}

export default function IndexSelector({
  indexes,
  selectedIds,
  currentSiteIds = [],
  recentIds = [],
  onChange,
}: IndexSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleIndex = (id: string) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((selectedId) => selectedId !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const selectAll = () => {
    onChange(indexes.map((idx) => idx.id));
  };

  const clearAll = () => {
    onChange([]);
  };

  const selectCurrentSite = () => {
    onChange(currentSiteIds);
  };

  const selectRecent = () => {
    onChange(recentIds.filter((id) => indexes.some((index) => index.id === id)));
  };

  // Determine label text
  let labelText = 'Select Indexes...';
  if (selectedIds.length === 1) {
    const index = indexes.find(i => i.id === selectedIds[0]);
    labelText = index ? index.name : '1 Index Selected';
  } else if (selectedIds.length > 1) {
    labelText = `${selectedIds.length} Indexes Selected`;
  }

  return (
    <div className="relative w-full" ref={containerRef}>
      <button 
        className="flex items-center justify-between w-full px-3 py-2 bg-background border border-input rounded-md text-sm cursor-pointer transition-colors hover:border-ring focus:outline-none focus:ring-2 focus:ring-ring"
        onClick={() => setIsOpen(!isOpen)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="truncate">{labelText}</span>
        {isOpen ? <ChevronUp size={14} className="text-muted-foreground ml-2 shrink-0" /> : <ChevronDown size={14} className="text-muted-foreground ml-2 shrink-0" />}
      </button>

      {isOpen && (
        <div className="absolute top-[calc(100%+4px)] left-0 w-full max-h-[300px] bg-popover text-popover-foreground border border-border rounded-md shadow-lg z-50 flex flex-col animate-fade-in">
          <div className="flex justify-between px-2 py-1.5 border-b border-border bg-muted/50">
            <div className="flex flex-wrap gap-1">
              <Button variant="ghost" size="sm" onClick={selectAll}>All</Button>
              <Button variant="ghost" size="sm" onClick={selectCurrentSite} disabled={currentSiteIds.length === 0}>Current Site</Button>
              <Button variant="ghost" size="sm" onClick={selectRecent} disabled={recentIds.length === 0}>Recent</Button>
            </div>
            <Button variant="ghost" size="sm" onClick={clearAll}>Clear</Button>
          </div>
          
          <ul className="list-none m-0 p-0 overflow-y-auto flex-1" role="listbox" aria-multiselectable="true">
            {indexes.length === 0 ? (
              <li className="p-3 text-center text-muted-foreground text-sm">No indexes available</li>
            ) : (
              indexes.map((idx) => (
                <li key={idx.id} className="border-b border-border/50 last:border-b-0" role="option" aria-selected={selectedIds.includes(idx.id)}>
                  <label className="flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors hover:bg-accent">
                    <Checkbox
                      checked={selectedIds.includes(idx.id)}
                      onCheckedChange={() => toggleIndex(idx.id)}
                    />
                    <span className="flex-1 text-sm truncate">{idx.name}</span>
                    <span className="text-xs text-muted-foreground">({idx.chunkCount})</span>
                  </label>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
