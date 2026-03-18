import { useState, useEffect } from 'react';
import type { DocsIndex, ExtensionMessage } from '@/types';
import { sendMessage } from '@/lib/messaging/messages';
import type { PathGroup, ScopeAnalysisResult } from '@/lib/crawler/scope-analyzer';
import ScopeTreeView from './ScopeTreeView';
import { Search, Trash2, BookOpen, Brain, Save, AlertTriangle, FileText, BarChart3, Loader2, Download, Upload, Check, RefreshCw } from 'lucide-react';
import { Button } from '@/sidepanel/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/sidepanel/components/ui/card';
import { Badge } from '@/sidepanel/components/ui/badge';
import { Progress } from '@/sidepanel/components/ui/progress';
import { Alert, AlertDescription } from '@/sidepanel/components/ui/alert';
import { Input } from '@/sidepanel/components/ui/input';

interface IndexingProgress {
  phase: string;
  current: number;
  total: number;
  message: string;
}

type AddStep = 'url' | 'analyzing' | 'scope' | null;

function getOriginPermissionPattern(url: string): string {
  const parsed = new URL(url);
  return `${parsed.protocol}//${parsed.host}/*`;
}

function normalizeScopeResult(result: unknown): ScopeAnalysisResult {
  if (typeof result !== 'object' || result === null || !Array.isArray((result as ScopeAnalysisResult).pathGroups)) {
    throw new Error('Scope analysis returned an invalid response.');
  }

  const raw = result as ScopeAnalysisResult;
  const pathGroups = raw.pathGroups.map((group, index) => {
    if (typeof group !== 'object' || group === null) {
      throw new Error(`Scope analysis returned an invalid path group at index ${index}.`);
    }

    const candidate = group as Partial<PathGroup>;
    return {
      path: typeof candidate.path === 'string' ? candidate.path : '/',
      pageCount: typeof candidate.pageCount === 'number' ? candidate.pageCount : 0,
      isDocumentation: Boolean(candidate.isDocumentation),
      label: typeof candidate.label === 'string' && candidate.label.trim() ? candidate.label : 'Untitled',
      sampleUrls: Array.isArray(candidate.sampleUrls) ? candidate.sampleUrls.filter((url): url is string => typeof url === 'string') : [],
      urls: Array.isArray(candidate.urls) ? candidate.urls.filter((url): url is string => typeof url === 'string') : [],
      description: typeof candidate.description === 'string' ? candidate.description : undefined,
    };
  });

  return {
    siteName: typeof raw.siteName === 'string' && raw.siteName.trim() ? raw.siteName : 'Unknown Site',
    totalLinks: typeof raw.totalLinks === 'number' ? raw.totalLinks : pathGroups.reduce((sum, group) => sum + group.pageCount, 0),
    pathGroups,
  };
}

export default function IndexManager() {
  const [indexes, setIndexes] = useState<DocsIndex[]>([]);
  const [loading, setLoading] = useState(true);
  const [addStep, setAddStep] = useState<AddStep>(null);
  const [newUrl, setNewUrl] = useState('');
  const [newName, setNewName] = useState('');
  const [progress, setProgress] = useState<IndexingProgress | null>(null);
  const [indexingError, setIndexingError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  // Scope analysis state (shared by add & update flows)
  const [scopeResult, setScopeResult] = useState<ScopeAnalysisResult | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());

  // Update-specific state
  const [updateTargetIndex, setUpdateTargetIndex] = useState<DocsIndex | null>(null);
  type UpdateStep = 'analyzing' | 'scope' | null;
  const [updateStep, setUpdateStep] = useState<UpdateStep>(null);

  useEffect(() => {
    loadIndexes();
  }, []);

  // Auto-fill current tab URL when form opens
  useEffect(() => {
    if (addStep === 'url') {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.url) {
          setNewUrl(tabs[0].url);
          setNewName(tabs[0].title || new URL(tabs[0].url).hostname);
        }
      });
    }
  }, [addStep]);

  // Listen for indexing progress from service worker
  useEffect(() => {
    const listener = (message: ExtensionMessage) => {
      if (message.type === 'INDEXING_PROGRESS') {
        const payload = message.payload as IndexingProgress;
        setProgress(payload);
        setIndexingError(null);
      } else if (message.type === 'INDEXING_COMPLETE') {
        setProgress(null);
        setIndexingError(null);
        loadIndexes();
      } else if (message.type === 'INDEXING_CANCELLED') {
        // Cancelled by user: clear progress and refresh list (partial entry was deleted in background)
        setProgress(null);
        setIndexingError(null);
        loadIndexes();
      } else if (message.type === 'INDEXING_ERROR') {
        const payload = message.payload as { error: string };
        setProgress(null);
        setIndexingError(payload.error);
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const loadIndexes = async () => {
    setLoading(true);
    try {
      const result = await sendMessage<DocsIndex[]>('GET_INDEXES');
      setIndexes(Array.isArray(result) ? result : []);
    } catch (error) {
      console.error('Failed to load indexes:', error);
    } finally {
      setLoading(false);
    }
  };

  const ensureOriginPermission = async (url: string) => {
    const origins = [getOriginPermissionPattern(url)];
    const hasPermission = await chrome.permissions.contains({ origins });
    if (hasPermission) return;

    const granted = await chrome.permissions.request({ origins });
    if (!granted) {
      throw new Error(`Permission denied for ${new URL(url).origin}`);
    }
  };

  // Step 1 → Step 2: Analyze site scope
  const handleAnalyze = async () => {
    if (!newUrl.trim()) return;
    setAddStep('analyzing');
    setIndexingError(null);

    try {
      await ensureOriginPermission(newUrl.trim());
      const result = normalizeScopeResult(await sendMessage<ScopeAnalysisResult>('ANALYZE_SCOPE', {
        url: newUrl.trim(),
      }));

      setScopeResult(result);

      // Pre-select all URLs from groups that LLM classified as documentation
      const docUrls = new Set<string>();
      for (const g of result.pathGroups) {
        if (g.isDocumentation && g.urls) {
          for (const url of g.urls) {
            docUrls.add(url);
          }
        }
      }
      setSelectedPaths(docUrls);
      setAddStep('scope');
    } catch (error) {
      console.error('Failed to analyze scope:', error);
      setIndexingError(String(error));
      setAddStep('url');
    }
  };

  // Step 2 → Start Indexing with selected scope
  const handleStartIndexing = async () => {
    if (!newUrl.trim()) return;

    // Derive unique path prefixes from selected URLs for crawl scope
    const selectedUrlList = Array.from(selectedPaths);
    const includePathSet = new Set<string>();
    for (const url of selectedUrlList) {
      try {
        const pathname = new URL(url).pathname;
        const firstSeg = pathname.split('/').filter(Boolean)[0];
        if (firstSeg) includePathSet.add(`/${firstSeg}/`);
        else includePathSet.add('/');
      } catch { /* skip */ }
    }
    const includePaths = Array.from(includePathSet);
    const excludePaths = scopeResult
      ? scopeResult.pathGroups
          .filter(g => !includePathSet.has(g.path))
          .map(g => g.path)
      : [];

    setIndexingError(null);
    setProgress({ phase: 'crawling', current: 0, total: 0, message: 'Starting...' });
    setAddStep(null);
    setScopeResult(null);

    try {
      await ensureOriginPermission(newUrl.trim());
      await sendMessage('START_INDEXING', {
        url: newUrl.trim(),
        name: newName.trim() || new URL(newUrl).hostname,
        scopeRules: includePaths.length > 0
          ? { includePaths, excludePaths }
          : undefined,
      });
      setNewUrl('');
      setNewName('');
    } catch (error) {
      console.error('Failed to start indexing:', error);
      setIndexingError(String(error));
      setProgress(null);
    }
  };

  const handleCancelIndexing = () => {
    sendMessage('CANCEL_INDEXING');
    setProgress(null);
  };

  const handleDelete = async (indexId: string) => {
    if (!confirm('Delete this index? This cannot be undone.')) return;
    try {
      await sendMessage('DELETE_INDEX', { indexId });
      setIndexes((prev) => prev.filter((i) => i.id !== indexId));
      showToast('Index deleted successfully', 'success');
    } catch (error) {
      console.error('Failed to delete index:', error);
      showToast('Failed to delete index', 'error');
    }
  };

  const handleExport = async (indexId: string) => {
    try {
      setExportingId(indexId);
      const res = await sendMessage<{ success: boolean; error?: string }>('EXPORT_INDEX', { indexId });
      if (res && res.success) {
        showToast('Export initiated successfully', 'success');
      } else {
        throw new Error(res?.error || 'Unknown error');
      }
    } catch (error) {
      console.error('Failed to export index:', error);
      showToast(`Export failed: ${error}`, 'error');
    } finally {
      setExportingId(null);
    }
  };

  // Update flow: Analyze → Scope Selection → Update
  const handleStartUpdate = async (idx: DocsIndex) => {
    setUpdateTargetIndex(idx);
    setUpdateStep('analyzing');
    setIndexingError(null);
    setScopeResult(null);

    try {
      await ensureOriginPermission(idx.baseUrl);
      const result = normalizeScopeResult(await sendMessage<ScopeAnalysisResult>('ANALYZE_SCOPE', { url: idx.baseUrl }));
      setScopeResult(result);

      // Pre-select paths that match previously crawled URLs (from contentHashes)
      const previousUrls = new Set(Object.keys(idx.contentHashes || {}));
      const preSelected = new Set<string>();
      for (const g of result.pathGroups) {
        if (g.urls) {
          for (const url of g.urls) {
            if (previousUrls.has(url)) {
              preSelected.add(url);
            }
          }
        }
      }
      // If no previous URL matches (e.g. first update), fall back to doc-classified paths
      if (preSelected.size === 0) {
        for (const g of result.pathGroups) {
          if (g.isDocumentation && g.urls) {
            for (const url of g.urls) preSelected.add(url);
          }
        }
      }
      setSelectedPaths(preSelected);
      setUpdateStep('scope');
    } catch (error) {
      console.error('Failed to analyze scope for update:', error);
      setIndexingError(String(error));
      setUpdateStep(null);
      setUpdateTargetIndex(null);
    }
  };

  const handleConfirmUpdate = async () => {
    if (!updateTargetIndex) return;

    const selectedUrlList = Array.from(selectedPaths);
    const includePathSet = new Set<string>();
    for (const url of selectedUrlList) {
      try {
        const pathname = new URL(url).pathname;
        const firstSeg = pathname.split('/').filter(Boolean)[0];
        if (firstSeg) includePathSet.add(`/${firstSeg}/`);
        else includePathSet.add('/');
      } catch { /* skip */ }
    }
    const includePaths = Array.from(includePathSet);
    const excludePaths = scopeResult
      ? scopeResult.pathGroups
          .filter(g => !includePathSet.has(g.path))
          .map(g => g.path)
      : [];

    setIndexingError(null);
    setProgress({ phase: 'crawling', current: 0, total: 0, message: 'Starting update...' });
    setUpdateStep(null);
    setScopeResult(null);
    const targetId = updateTargetIndex.id;
    setUpdateTargetIndex(null);

    try {
      await ensureOriginPermission(updateTargetIndex.baseUrl);
      await sendMessage('UPDATE_INDEX', {
        indexId: targetId,
        scopeRules: includePaths.length > 0 ? { includePaths, excludePaths } : undefined,
      });
    } catch (error) {
      console.error('Failed to start update:', error);
      setIndexingError(String(error));
      setProgress(null);
    }
  };

  const resetUpdateFlow = () => {
    setUpdateStep(null);
    setUpdateTargetIndex(null);
    setScopeResult(null);
    setSelectedPaths(new Set());
    setIndexingError(null);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Reset input so the exact same file could be selected again
    event.target.value = '';

    setIsImporting(true);
    const reader = new FileReader();

    reader.onload = async (e) => {
      try {
        const text = e.target?.result as string;
        const payload = JSON.parse(text);
        
        const res = await sendMessage<{ success: boolean; error?: string }>('IMPORT_INDEX', payload);
        if (res && res.success) {
          showToast('Knowledge Base imported successfully!', 'success');
          loadIndexes();
        } else {
          throw new Error(res?.error || 'Unknown error');
        }
      } catch (err) {
        console.error('Failed to parse or import knowledge base:', err);
        showToast(`Import failed: ${err instanceof Error ? err.message : 'Invalid file format'}`, 'error');
      } finally {
        setIsImporting(false);
      }
    };

    reader.onerror = () => {
      showToast('Failed to read file', 'error');
      setIsImporting(false);
    };

    reader.readAsText(file);
  };

  const showToast = (text: string, type: 'success' | 'error') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3000);
  };

  const toggleAllPaths = (selectAll: boolean) => {
    if (selectAll && scopeResult) {
      const allUrls = new Set<string>();
      for (const g of scopeResult.pathGroups) {
        if (g.urls) {
          for (const url of g.urls) allUrls.add(url);
        }
      }
      setSelectedPaths(allUrls);
    } else {
      setSelectedPaths(new Set());
    }
  };

  const selectedPageCount = selectedPaths.size;

  const resetForm = () => {
    setAddStep(null);
    setScopeResult(null);
    setSelectedPaths(new Set());
    setNewUrl('');
    setNewName('');
    setIndexingError(null);
  };

  const phaseLabel = (phase: string) => {
    const map: Record<string, { icon: React.ReactNode; label: string }> = {
      analyzing: { icon: <Search size={16} />, label: 'Analyzing Scope' },
      crawling: { icon: <Search size={16} />, label: 'Crawling URLs' },
      extracting: { icon: <FileText size={16} />, label: 'Extracting Content' },
      embedding: { icon: <Brain size={16} />, label: 'Generating Embeddings' },
      storing: { icon: <Save size={16} />, label: 'Storing Vectors' },
    };
    return map[phase] || { icon: <Loader2 size={16} className="animate-spin" />, label: phase };
  };

  const statusBadge = (status: DocsIndex['status']) => {
    const map: Record<string, { variant: 'default' | 'secondary' | 'destructive' | 'outline'; label: string }> = {
      ready: { variant: 'default', label: 'Ready' },
      crawling: { variant: 'secondary', label: 'Crawling...' },
      analyzing: { variant: 'secondary', label: 'Analyzing...' },
      embedding: { variant: 'secondary', label: 'Embedding...' },
      error: { variant: 'destructive', label: 'Error' },
      idle: { variant: 'outline', label: 'Idle' },
    };
    const { variant, label } = map[status] || map.idle;
    return <Badge variant={variant}>{label}</Badge>;
  };

  const progressPercent = progress && progress.total > 0
    ? Math.round((progress.current / progress.total) * 100)
    : 0;

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <BookOpen size={20} /> My Indexes
        </h2>
        <div className="flex gap-2 items-center">
          {!progress && addStep === null && updateStep === null && (
            <>
              <Button
                variant="secondary"
                size="sm"
                disabled={isImporting}
                asChild
              >
                <label className="cursor-pointer">
                  {isImporting ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                  Import KB
                  <input 
                    type="file" 
                    accept=".docsrag.json,.json"
                    className="hidden" 
                    onChange={handleFileUpload}
                    disabled={isImporting}
                  />
                </label>
              </Button>
              <Button size="sm" onClick={() => setAddStep('url')}>
                + Index This Site
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Indexing Progress Card */}
      {progress && (
        <Card className="mb-4 border-l-[3px] border-l-primary animate-slide-up">
          <CardContent className="py-3">
            <div className="flex justify-between items-center mb-2">
              <span className="font-semibold text-sm flex items-center gap-2">
                {phaseLabel(progress.phase).icon} {phaseLabel(progress.phase).label}
              </span>
              <Button variant="ghost" size="sm" onClick={handleCancelIndexing} title="Cancel indexing">
                ✕ Cancel
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mb-2 truncate">{progress.message}</p>
            <Progress value={progressPercent} className="h-1.5" />
            <p className="text-xs text-muted-foreground mt-1 text-right">
              {progress.total > 0
                ? `${progress.current} / ${progress.total} (${progressPercent}%)`
                : 'Preparing...'}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Error Banner */}
      {indexingError && (
        <Alert variant="destructive" className="mb-4">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex items-center justify-between w-full">
            <span>{indexingError}</span>
            <Button variant="ghost" size="sm" onClick={() => setIndexingError(null)}>✕</Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Step 1: URL Input */}
      {addStep === 'url' && (
        <Card className="mb-4 animate-slide-up">
          <CardContent className="py-4 space-y-3">
            <h3 className="text-sm font-semibold">Index New Docs</h3>
            <Input
              placeholder="https://docs.example.com/"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
            />
            <Input
              placeholder="Name (optional)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Alert className="bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <AlertDescription className="text-xs">
                <strong>Robots.txt Notice:</strong> This extension does not check or enforce robots.txt policies.
                By proceeding, you acknowledge that responsibility for compliance with the target site's robots.txt
                and crawling policies lies solely with you.
              </AlertDescription>
            </Alert>
            <div className="flex gap-2">
              <Button
                className="flex-1"
                onClick={handleAnalyze}
                disabled={!newUrl.trim()}
              >
                <Search size={16} /> Analyze Site
              </Button>
              <Button variant="ghost" onClick={resetForm}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 1.5: Analyzing... */}
      {addStep === 'analyzing' && (
        <Card className="mb-4 animate-slide-up">
          <CardContent className="py-8 text-center">
            <div className="loading-dots mb-3">
              <span></span><span></span><span></span>
            </div>
            <p className="font-medium text-sm">Analyzing site structure...</p>
            <p className="text-xs text-muted-foreground mt-1">
              Extracting navigation links and classifying with AI
            </p>
          </CardContent>
        </Card>
      )}

      {/* Update Flow: Analyzing... */}
      {updateStep === 'analyzing' && updateTargetIndex && (
        <Card className="mb-4 animate-slide-up">
          <CardContent className="py-8 text-center">
            <div className="loading-dots mb-3">
              <span></span><span></span><span></span>
            </div>
            <p className="font-medium text-sm">Analyzing site scope...</p>
            <p className="text-xs text-muted-foreground mt-1">
              Re-analyzing <span className="font-mono">{updateTargetIndex.baseUrl}</span>
            </p>
          </CardContent>
        </Card>
      )}

      {/* Update Flow: Scope Selection */}
      {updateStep === 'scope' && scopeResult && updateTargetIndex && (
        <Card className="mb-4 border-l-[3px] border-l-amber-500 animate-slide-up">
          <CardContent className="py-4 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <RefreshCw size={16} /> Update Scope — {updateTargetIndex.name}
              </h3>
              <span className="text-xs text-muted-foreground">
                {scopeResult.totalLinks} links found
              </span>
            </div>

            <p className="text-xs text-muted-foreground">
              Previously indexed paths are pre-selected. Adjust as needed:
            </p>

            <div className="flex gap-2 text-xs">
              <Button variant="ghost" size="sm" onClick={() => toggleAllPaths(true)}>Select All</Button>
              <Button variant="ghost" size="sm" onClick={() => toggleAllPaths(false)}>Deselect All</Button>
            </div>

            <ScopeTreeView
              groups={scopeResult.pathGroups}
              selectedPaths={selectedPaths}
              onChange={setSelectedPaths}
              siteName={scopeResult.siteName}
            />

            <div className="text-center text-xs text-muted-foreground pt-2 border-t border-border">
              {selectedPaths.size} section{selectedPaths.size !== 1 ? 's' : ''} selected
              ({selectedPageCount} pages estimated)
            </div>

            <div className="flex gap-2">
              <Button
                className="flex-1"
                onClick={handleConfirmUpdate}
                disabled={selectedPaths.size === 0}
              >
                <RefreshCw size={16} /> Start Update
              </Button>
              <Button variant="ghost" onClick={resetUpdateFlow}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Scope Confirmation (new index) */}
      {addStep === 'scope' && scopeResult && (
        <Card className="mb-4 border-l-[3px] border-l-primary animate-slide-up">
          <CardContent className="py-4 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <BarChart3 size={16} /> Crawling Scope
              </h3>
              <span className="text-xs text-muted-foreground">
                {scopeResult.totalLinks} links found
              </span>
            </div>

            <p className="text-xs text-muted-foreground">
              Select which sections to include in the index:
            </p>

            <div className="flex gap-2 text-xs">
              <Button variant="ghost" size="sm" onClick={() => toggleAllPaths(true)}>Select All</Button>
              <Button variant="ghost" size="sm" onClick={() => toggleAllPaths(false)}>Deselect All</Button>
            </div>

            <ScopeTreeView
              groups={scopeResult.pathGroups}
              selectedPaths={selectedPaths}
              onChange={setSelectedPaths}
              siteName={scopeResult.siteName}
            />

            <div className="text-center text-xs text-muted-foreground pt-2 border-t border-border">
              {selectedPaths.size} section{selectedPaths.size !== 1 ? 's' : ''} selected
              ({selectedPageCount} pages estimated)
            </div>

            <div className="flex gap-2">
              <Button
                className="flex-1"
                onClick={handleStartIndexing}
                disabled={selectedPaths.size === 0}
              >
                <Search size={16} /> Start Indexing
              </Button>
              <Button variant="ghost" onClick={() => setAddStep('url')}>
                ← Back
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Index List */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="loading-dots">
            <span></span><span></span><span></span>
          </div>
        </div>
      ) : indexes.length === 0 && !progress ? (
        <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
          <div className="mb-3 opacity-50">
            <FileText size={48} />
          </div>
          <p className="font-medium mb-1">No indexes yet</p>
          <p className="text-xs">
            Click "+ Index This Site" to index the current documentation.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {indexes.map((idx) => (
            <Card key={idx.id}>
              <CardContent className="py-3 space-y-2">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="text-sm font-semibold">{idx.name}</h3>
                    <p className="text-xs text-muted-foreground break-all">{idx.baseUrl}</p>
                  </div>
                  {statusBadge(idx.status)}
                </div>
                <div className="flex gap-2 text-xs text-muted-foreground">
                  <span>{idx.pageCount} pages</span>
                  <span>•</span>
                  <span>{idx.chunkCount} chunks</span>
                  <span>•</span>
                  <span>{formatBytes(idx.sizeBytes)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs text-muted-foreground/70">
                    Updated {timeAgo(idx.updatedAt)}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => handleStartUpdate(idx)}
                      title="Update index"
                      disabled={!!updateTargetIndex || !!progress || idx.status !== 'ready'}
                    >
                      {updateTargetIndex?.id === idx.id
                        ? <Loader2 size={16} className="animate-spin" />
                        : <RefreshCw size={16} />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => handleExport(idx.id)}
                      title="Export Knowledge Base"
                      disabled={exportingId === idx.id || idx.status !== 'ready'}
                    >
                      {exportingId === idx.id ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => handleDelete(idx.id)}
                      title="Delete index"
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className={`fixed bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium text-white shadow-lg z-50 animate-slide-up ${
          toastMessage.type === 'success' ? 'bg-green-600' : 'bg-destructive'
        }`}>
          {toastMessage.type === 'success' ? <Check size={16} /> : <AlertTriangle size={16} />}
          <span>{toastMessage.text}</span>
        </div>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function timeAgo(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
