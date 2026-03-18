import type { SearchStatusPayload } from '@/types';
import { Badge } from '@/sidepanel/components/ui/badge';

const STAGE_ORDER: SearchStatusPayload['id'][] = [
  'analyzing',
  'embedding',
  'searching',
  'expanding',
  'generating',
  'cancelled',
];

function getVariant(status: SearchStatusPayload['status']): 'secondary' | 'outline' | 'destructive' {
  if (status === 'error') return 'destructive';
  if (status === 'cancelled') return 'outline';
  if (status === 'done') return 'outline';
  return 'secondary';
}

export default function SearchStatusBar({ statuses }: { statuses: SearchStatusPayload[] }) {
  if (statuses.length === 0) return null;

  const ordered = [...statuses].sort(
    (a, b) => STAGE_ORDER.indexOf(a.id) - STAGE_ORDER.indexOf(b.id),
  );
  const latest = ordered[ordered.length - 1];

  return (
    <div className="px-4 pt-3 pb-1">
      <div className="rounded-2xl border border-border/60 bg-background/70 px-3 py-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {ordered.map((status) => (
            <Badge key={status.id} variant={getVariant(status.status)} className="capitalize">
              {status.label}
            </Badge>
          ))}
        </div>
        {latest.detail && (
          <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
            {latest.detail}
          </p>
        )}
      </div>
    </div>
  );
}
