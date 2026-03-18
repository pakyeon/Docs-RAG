import { useState } from 'react';
import { ChevronDown, Search, Waypoints } from 'lucide-react';
import type { SearchDiagnostics } from '@/types';
import { Badge } from '@/sidepanel/components/ui/badge';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/sidepanel/components/ui/collapsible';

function getStatusVariant(status: SearchDiagnostics['status']): 'secondary' | 'outline' | 'destructive' {
  if (status === 'error') return 'destructive';
  if (status === 'complete') return 'outline';
  return 'secondary';
}

function getStatusLabel(status: SearchDiagnostics['status']): string {
  if (status === 'complete') return 'Complete';
  if (status === 'cancelled') return 'Cancelled';
  if (status === 'error') return 'Error';
  return 'Running';
}

export default function SearchDiagnosticsCard({ diagnostics }: { diagnostics: SearchDiagnostics }) {
  const [open, setOpen] = useState(false);
  const routingLabel = diagnostics.routing.strategy === 'decomposed' ? 'Decomposed search' : 'Direct search';

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="mt-3 rounded-2xl border border-border/60 bg-muted/20">
        <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium text-foreground">Search diagnostics</span>
              <Badge variant={getStatusVariant(diagnostics.status)}>{getStatusLabel(diagnostics.status)}</Badge>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {routingLabel} across {diagnostics.indexNames.length} index{diagnostics.indexNames.length === 1 ? '' : 'es'} with {diagnostics.evidenceCount} retained evidence chunk{diagnostics.evidenceCount === 1 ? '' : 's'}.
            </p>
          </div>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
        </CollapsibleTrigger>

        <CollapsibleContent className="border-t border-border/60 px-3 py-3 text-xs text-muted-foreground">
          <div className="grid gap-3">
            <div className="grid gap-1">
              <div className="flex items-center gap-2 text-foreground">
                <Waypoints className="h-3.5 w-3.5" />
                <span className="font-medium">Routing</span>
              </div>
              <p>{routingLabel}: {diagnostics.routing.reason}</p>
              {diagnostics.normalizedQuery && diagnostics.normalizedQuery !== diagnostics.query && (
                <p className="font-mono text-[11px] text-foreground/80">
                  Normalized: {diagnostics.normalizedQuery}
                </p>
              )}
            </div>

            <div className="grid gap-1">
              <span className="font-medium text-foreground">Selected indexes</span>
              <div className="flex flex-wrap gap-1.5">
                {diagnostics.indexNames.map((indexName) => (
                  <Badge key={indexName} variant="secondary">{indexName}</Badge>
                ))}
              </div>
            </div>

            <div className="grid gap-1">
              <span className="font-medium text-foreground">Sub-queries</span>
              <div className="flex flex-wrap gap-1.5">
                {diagnostics.subQueries.map((subQuery, index) => (
                  <Badge key={`${subQuery}-${index}`} variant="outline" className="max-w-full whitespace-normal text-left">
                    {subQuery}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-border/50 bg-background/60 px-2.5 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Candidates</p>
                <p className="mt-1 text-sm font-medium text-foreground">{diagnostics.candidateCount}</p>
              </div>
              <div className="rounded-xl border border-border/50 bg-background/60 px-2.5 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Evidence</p>
                <p className="mt-1 text-sm font-medium text-foreground">{diagnostics.evidenceCount}</p>
              </div>
              <div className="rounded-xl border border-border/50 bg-background/60 px-2.5 py-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Expanded</p>
                <p className="mt-1 text-sm font-medium text-foreground">{diagnostics.expandedCount}</p>
              </div>
            </div>

            {diagnostics.embeddingProviders.length > 0 && (
              <p>
                Embeddings: {diagnostics.embeddingProviders.join(', ')}
              </p>
            )}

            {diagnostics.error && (
              <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive">
                {diagnostics.error}
              </p>
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}
