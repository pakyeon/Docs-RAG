import React, { useMemo, useState } from 'react';
import type { PathGroup } from '@/lib/crawler/scope-analyzer';
import { ChevronRight, ChevronDown, Check, FileText } from 'lucide-react';

interface ScopeTreeViewProps {
  groups: PathGroup[];
  selectedPaths: Set<string>;
  onChange: (newPaths: Set<string>) => void;
  siteName: string;
}

interface TreeNode {
  name: string;          // Display name (path segment or page slug)
  fullPath: string;      // Full unique key for this node
  children: Map<string, TreeNode>;
  url?: string;          // If this is a leaf page, the full URL
  group?: PathGroup;     // If this node corresponds to a PathGroup root
}

export default function ScopeTreeView({ groups, selectedPaths, onChange, siteName }: ScopeTreeViewProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set(['root']));

  // Build a deep tree from all URLs across all groups
  const tree = useMemo(() => {
    const root: TreeNode = { name: 'root', fullPath: 'root', children: new Map() };

    for (const g of groups) {
      const urls = g.urls || [];

      for (const urlStr of urls) {
        try {
          const url = new URL(urlStr);
          const segments = url.pathname.split('/').filter(Boolean);

          if (segments.length === 0) {
            // Root-level page
            const key = '/';
            if (!root.children.has(key)) {
              root.children.set(key, {
                name: siteName,
                fullPath: '/',
                children: new Map(),
                url: urlStr,
                group: g,
              });
            }
            continue;
          }

          let current = root;
          let currentPath = '';

          for (let i = 0; i < segments.length; i++) {
            const segment = segments[i];
            currentPath += `/${segment}`;
            const isLast = i === segments.length - 1;

            if (!current.children.has(currentPath)) {
              current.children.set(currentPath, {
                name: segment,
                fullPath: currentPath,
                children: new Map(),
                url: isLast ? urlStr : undefined,
              });
            } else if (isLast) {
              // Mark existing intermediate node as also being a page
              current.children.get(currentPath)!.url = urlStr;
            }

            const node = current.children.get(currentPath)!;
            // If this node matches the group's path prefix, attach the group metadata
            if (currentPath + '/' === g.path || currentPath === g.path) {
              node.group = g;
            }

            current = node;
          }
        } catch {
          // Skip invalid URLs
        }
      }
    }

    return root;
  }, [groups, siteName]);

  // Is the tree flat? (All direct children of root, no deeper nesting)
  const isFlat = useMemo(() => {
    for (const node of tree.children.values()) {
      if (node.children.size > 0) return false;
    }
    return true;
  }, [tree]);

  // Get all leaf URLs in this subtree
  const getAllLeafUrls = (node: TreeNode): string[] => {
    const urls: string[] = [];
    if (node.url) urls.push(node.url);
    for (const child of node.children.values()) {
      urls.push(...getAllLeafUrls(child));
    }
    return urls;
  };

  const toggleExpand = (nodePath: string) => {
    setExpandedNodes(prev => {
      const next = new Set(prev);
      if (next.has(nodePath)) next.delete(nodePath);
      else next.add(nodePath);
      return next;
    });
  };

  const handleToggleNode = (node: TreeNode, currentlySelected: boolean) => {
    const leafUrls = getAllLeafUrls(node);
    const nextSelection = new Set(selectedPaths);

    for (const url of leafUrls) {
      if (currentlySelected) nextSelection.delete(url);
      else nextSelection.add(url);
    }
    onChange(nextSelection);
  };

  const getSelectionState = (node: TreeNode): 'all' | 'some' | 'none' => {
    const leafUrls = getAllLeafUrls(node);
    if (leafUrls.length === 0) return 'none';

    let count = 0;
    for (const url of leafUrls) {
      if (selectedPaths.has(url)) count++;
    }

    if (count === 0) return 'none';
    if (count === leafUrls.length) return 'all';
    return 'some';
  };

  const getPageSlug = (url: string): string => {
    try {
      const pathname = new URL(url).pathname;
      const segments = pathname.split('/').filter(Boolean);
      return segments[segments.length - 1] || '/';
    } catch {
      return url;
    }
  };

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    // Skip rendering virtual root
    if (node.name === 'root') {
      return Array.from(node.children.values()).map(n => renderNode(n, depth));
    }

    const state = getSelectionState(node);
    const hasChildren = node.children.size > 0;
    const isExpanded = expandedNodes.has(node.fullPath);
    const isLeafPage = node.url && node.children.size === 0;
    const leafCount = getAllLeafUrls(node).length;

    return (
      <div key={node.fullPath} className="tree-node" style={{ marginLeft: depth * 16 }}>
        <div className={`tree-node-row ${state !== 'none' ? 'tree-node-selected' : ''} ${isLeafPage ? 'tree-node-leaf' : ''}`}>
          <div className="tree-node-toggle" onClick={() => hasChildren && toggleExpand(node.fullPath)}>
            {hasChildren ? (
              isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />
            ) : <span style={{ width: 14 }}><FileText size={12} /></span>}
          </div>

          <div
            className={`tree-node-checkbox ${state === 'some' ? 'indeterminate' : ''}`}
            onClick={() => handleToggleNode(node, state === 'all')}
          >
            {state === 'all' && <Check size={12} className="text-[var(--color-primary-foreground)]" />}
            {state === 'some' && <div className="indeterminate-dash" />}
          </div>

          <div className="tree-node-content" onClick={() => handleToggleNode(node, state === 'all')}>
            <span className={`tree-node-name ${isLeafPage ? 'tree-node-name-leaf' : ''}`}>
              {node.name === '/' ? siteName : node.name}
            </span>
            {!isLeafPage && leafCount > 0 && (
              <span className="tree-node-badge">
                {leafCount} page{leafCount !== 1 ? 's' : ''}
              </span>
            )}
          </div>
        </div>

        {node.group && node.group.description && (
          <div className="tree-node-desc" style={{ marginLeft: 38 }}>
            {node.group.description}
          </div>
        )}

        {hasChildren && isExpanded && (
          <div className="tree-node-children">
            {Array.from(node.children.values()).map(child => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  if (isFlat) {
    // Fallback simple list rendering for flat URL structures
    const allUrls = groups.flatMap(g => g.urls || []);
    return (
      <div className="scope-list">
        {allUrls.map(url => (
          <label key={url} className={`scope-item ${selectedPaths.has(url) ? 'scope-item-selected' : ''}`}>
            <input
              type="checkbox"
              checked={selectedPaths.has(url)}
              onChange={(e) => {
                const next = new Set(selectedPaths);
                if (e.target.checked) next.add(url);
                else next.delete(url);
                onChange(next);
              }}
              className="scope-checkbox"
            />
            <div className="scope-item-info">
              <span className="scope-item-path">{getPageSlug(url)}</span>
              <span className="scope-item-label">{new URL(url).pathname}</span>
            </div>
          </label>
        ))}
      </div>
    );
  }

  return (
    <div className="scope-tree">
      {renderNode(tree, 0)}
    </div>
  );
}
