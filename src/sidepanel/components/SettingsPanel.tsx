import { useState, useEffect } from 'react';
import { Settings, Eye, EyeOff, Check } from 'lucide-react';
import type { ExtensionSettings } from '@/types';
import { sendMessage } from '@/lib/messaging/messages';
import { Button } from '@/sidepanel/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/sidepanel/components/ui/card';
import { Input } from '@/sidepanel/components/ui/input';
import { Label } from '@/sidepanel/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/sidepanel/components/ui/select';
import { Separator } from '@/sidepanel/components/ui/separator';

type View = 'chat' | 'indexes' | 'settings' | 'onboarding';

interface SettingsPanelProps {
  onNavigate: (view: View) => void;
  theme: 'light' | 'dark' | 'system';
  onThemeChange: (newTheme: 'light' | 'dark' | 'system') => void;
}

export default function SettingsPanel({
  onNavigate,
  theme,
  onThemeChange,
}: SettingsPanelProps) {
  const [settings, setSettings] = useState<Partial<ExtensionSettings>>({});
  const [initialSettings, setInitialSettings] = useState<Partial<ExtensionSettings>>({});
  const [saved, setSaved] = useState(false);
  const [showKeys, setShowKeys] = useState(false);

  useEffect(() => {
    chrome.storage.local.get('docs_rag_settings', (res) => {
      setSettings(res.docs_rag_settings || {});
      setInitialSettings(res.docs_rag_settings || {});
    });
  }, []);

  const handleSave = async () => {
    const current = await chrome.storage.local.get('docs_rag_settings');
    
    // Trim keys to prevent whitespace errors
    const cleanedSettings = { ...settings };
    if (cleanedSettings.openaiApiKey) cleanedSettings.openaiApiKey = cleanedSettings.openaiApiKey.trim();
    if (cleanedSettings.googleApiKey) cleanedSettings.googleApiKey = cleanedSettings.googleApiKey.trim();
    
    await chrome.storage.local.set({
      docs_rag_settings: { ...(current.docs_rag_settings || {}), ...cleanedSettings },
    });
    setInitialSettings(cleanedSettings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleThemeChange = async (newTheme: string) => {
    const themeVal = newTheme as 'light' | 'dark' | 'system';
    const s = await chrome.storage.local.get('docs_rag_settings');
    const current = s.docs_rag_settings || {};
    await chrome.storage.local.set({
      docs_rag_settings: { ...current, theme: themeVal },
    });
    onThemeChange(themeVal);
  };

  const handleReset = async () => {
    if (confirm('Reset all settings and data? This will delete all your indexes.')) {
      await sendMessage('RESET_ALL_DATA');
      onNavigate('onboarding');
    }
  };

  const isDirty = 
    settings.openaiApiKey !== initialSettings.openaiApiKey ||
    settings.googleApiKey !== initialSettings.googleApiKey ||
    settings.llmProvider !== initialSettings.llmProvider ||
    settings.embeddingProvider !== initialSettings.embeddingProvider;

  const version = chrome.runtime.getManifest().version;

  return (
    <div className="p-4 space-y-4 overflow-y-auto">
      <h2 className="text-lg font-bold flex items-center gap-2">
        <Settings size={20} /> Settings
      </h2>

      {/* AI Providers */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">AI Providers</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Indexes stay local in the browser. Your selected provider receives queries and the retrieved doc excerpts needed for embeddings or answer generation.
          </p>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">LLM Provider (Chat)</Label>
              <Select
                value={settings.llmProvider || 'openai'}
                onValueChange={(v) => setSettings({ ...settings, llmProvider: v as any })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" sideOffset={4}>
                  <SelectGroup>
                    <SelectItem value="openai">OpenAI (gpt-5-mini & gpt-5-nano)</SelectItem>
                    <SelectItem value="google">Google Gemini (gemini-3-flash & gemini-3.1-flash-lite)</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Embedding Provider (Index)</Label>
              <Select
                value={settings.embeddingProvider || 'openai'}
                onValueChange={(v) => setSettings({ ...settings, embeddingProvider: v as any })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" sideOffset={4}>
                  <SelectGroup>
                    <SelectItem value="openai">OpenAI text-embedding-3-small</SelectItem>
                    <SelectItem value="google">Google gemini-embedding-001</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Separator />

          <div>
            <CardTitle className="text-sm mb-3">API Keys</CardTitle>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">OpenAI API Key</Label>
                <div className="relative">
                  <Input
                    type={showKeys ? "text" : "password"}
                    placeholder="sk-..."
                    value={settings.openaiApiKey || ''}
                    onChange={(e) => setSettings({ ...settings, openaiApiKey: e.target.value })}
                    className="pr-10"
                  />
                  <Button 
                    variant="ghost" 
                    size="icon" 
                    className="absolute right-0 top-0 h-9 w-9 text-muted-foreground hover:bg-transparent" 
                    onClick={() => setShowKeys(!showKeys)}
                  >
                    {showKeys ? <EyeOff size={16} /> : <Eye size={16} />}
                  </Button>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Google Gemini API Key</Label>
                <div className="relative">
                  <Input
                    type={showKeys ? "text" : "password"}
                    placeholder="AIza..."
                    value={settings.googleApiKey || ''}
                    onChange={(e) => setSettings({ ...settings, googleApiKey: e.target.value })}
                    className="pr-10"
                  />
                  <Button 
                    variant="ghost" 
                    size="icon" 
                    className="absolute right-0 top-0 h-9 w-9 text-muted-foreground hover:bg-transparent" 
                    onClick={() => setShowKeys(!showKeys)}
                  >
                    {showKeys ? <EyeOff size={16} /> : <Eye size={16} />}
                  </Button>
                </div>
              </div>
              
              <div className="flex flex-col gap-2 pt-2">
                <div className="text-xs text-muted-foreground leading-relaxed">
                  Provider usage is billed to your own account. Docs RAG does not proxy or subsidize requests.
                </div>
                {isDirty && (
                  <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                    You have unsaved changes. Please click Save API Settings.
                  </div>
                )}
                <div className="flex justify-end">
                  <Button size="sm" variant="outline" className="border-border hover:bg-accent" onClick={handleSave} disabled={!isDirty}>
                    {saved ? <><Check size={14} className="mr-1" /> Saved</> : 'Save API Settings'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Appearance */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-1.5">
            <Label className="text-xs">Theme Preference</Label>
            <Select value={theme} onValueChange={handleThemeChange}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" sideOffset={4}>
                <SelectGroup>
                  <SelectItem value="system">System Default</SelectItem>
                  <SelectItem value="light">Light Mode</SelectItem>
                  <SelectItem value="dark">Dark Mode</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* About */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">About</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm mb-1">Docs RAG v{version}</p>
          <p className="text-xs text-muted-foreground">
            Local-first docs RAG for browser side panels.
            Indexes stay local; provider calls use your own API keys.
          </p>
        </CardContent>
      </Card>

      {/* Danger Zone */}
      <Card className="border-destructive">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm text-destructive">Danger Zone</CardTitle>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" size="sm" onClick={handleReset} className="border border-destructive">
            Reset All Data
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
