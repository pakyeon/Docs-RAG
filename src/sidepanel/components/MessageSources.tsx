import { useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/sidepanel/components/ui/dialog';
import { File } from 'lucide-react';
import { SearchResult } from '@/types';
import { buildSourceSnippet, getSearchResultSection, getSearchResultUrl } from '@/lib/rag/search-results';

const MessageSources = ({ sources }: { sources: SearchResult[] }) => {
  // Deduplicate by anchor URL when available so section-level evidence stays inspectable.
  const uniqueSources = useMemo(() => {
    const seen = new Map<string, SearchResult>();
    for (const source of sources) {
      const url = getSearchResultUrl(source);
      if (!url) continue; // skip chunks with no URL
      const existing = seen.get(url);
      if (!existing || source.score > existing.score) {
        seen.set(url, source);
      }
    }
    return Array.from(seen.values());
  }, [sources]);


  const displayDomain = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  };
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 w-full mt-3">
      {uniqueSources.slice(0, 3).map((source, i) => (
        <a
          className="bg-background/50 hover:bg-muted border border-border/50 transition duration-200 rounded-lg p-3 flex flex-col space-y-2 font-medium"
          key={i}
          href={getSearchResultUrl(source)}
          target="_blank"
          rel="noreferrer"
        >
          <p className="text-foreground text-xs overflow-hidden whitespace-nowrap text-ellipsis">
            {source.chunk.pageTitle || 'Untitled'}
          </p>
          <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2 min-h-[2rem]">
            {getSearchResultSection(source)}
          </p>
          <p className="text-[11px] text-foreground/80 leading-relaxed line-clamp-3 min-h-[3rem]">
            {buildSourceSnippet(source.chunk.content, 120)}
          </p>
          <div className="flex flex-row items-center justify-between">
            <div className="flex flex-row items-center space-x-1">
              <div className="bg-muted hover:bg-muted/80 transition duration-200 flex items-center justify-center w-6 h-6 rounded-full shrink-0">
                <File size={12} className="text-muted-foreground" />
              </div>
              <p className="text-xs text-muted-foreground overflow-hidden whitespace-nowrap text-ellipsis">
                {displayDomain(source.chunk.sourceUrl)}
              </p>
            </div>
            <div className="flex flex-row items-center space-x-1 text-muted-foreground text-xs font-mono">
              <div className="bg-muted-foreground/30 h-[4px] w-[4px] rounded-full" />
              <span>{i + 1}</span>
            </div>
          </div>
        </a>
      ))}
      {uniqueSources.length > 3 && (
        <Dialog>
          <DialogTrigger asChild>
            <button
              className="bg-background/50 hover:bg-muted border border-border/50 transition duration-200 rounded-lg p-3 flex flex-col space-y-2 font-medium cursor-pointer"
            >
              <div className="flex flex-row items-center space-x-1">
                {uniqueSources.slice(3, 6).map((source, i) => (
                  <div
                    key={i}
                    className="bg-muted hover:bg-muted/80 transition duration-200 flex items-center justify-center w-6 h-6 rounded-full shrink-0 -ml-2 first:ml-0 ring-2 ring-background"
                  >
                    <File size={12} className="text-muted-foreground" />
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground text-left">
                View {uniqueSources.length - 3} more
              </p>
            </button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Sources</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 overflow-y-auto max-h-[60vh] p-1">
              {uniqueSources.map((source, i) => (
                <a
                  className="bg-background/50 hover:bg-muted border border-border/50 transition duration-200 rounded-lg p-3 flex flex-col space-y-2 font-medium"
                  key={i}
                  href={getSearchResultUrl(source)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <p className="text-foreground text-xs overflow-hidden whitespace-nowrap text-ellipsis">
                    {source.chunk.pageTitle || 'Untitled'}
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2">
                    {getSearchResultSection(source)}
                  </p>
                  <p className="text-[11px] text-foreground/80 leading-relaxed line-clamp-4">
                    {buildSourceSnippet(source.chunk.content, 180)}
                  </p>
                  <div className="flex flex-row items-center justify-between">
                    <div className="flex flex-row items-center space-x-1">
                      <div className="bg-muted hover:bg-muted/80 transition duration-200 flex items-center justify-center w-6 h-6 rounded-full shrink-0">
                        <File size={12} className="text-muted-foreground" />
                      </div>
                      <p className="text-xs text-muted-foreground overflow-hidden whitespace-nowrap text-ellipsis">
                      {displayDomain(source.chunk.sourceUrl)}
                      </p>
                    </div>
                    <div className="flex flex-row items-center space-x-1 text-muted-foreground text-xs font-mono">
                      <div className="bg-muted-foreground/30 h-[4px] w-[4px] rounded-full" />
                      <span>{i + 1}</span>
                    </div>
                  </div>
                </a>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default MessageSources;
