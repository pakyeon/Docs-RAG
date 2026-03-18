import { useState } from 'react';
import { sendMessage } from '@/lib/messaging/messages';
import { Search, MessageSquare, Lock, Check } from 'lucide-react';
import { Button } from '@/sidepanel/components/ui/button';
import { Card, CardContent } from '@/sidepanel/components/ui/card';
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

interface OnboardingFlowProps {
  onComplete: (apiKey: string) => void;
}

type Step = 'welcome' | 'apikey' | 'done';

export default function OnboardingFlow({ onComplete }: OnboardingFlowProps) {
  const [step, setStep] = useState<Step>('welcome');
  const [provider, setProvider] = useState<'openai' | 'google'>('openai');
  const [apiKey, setApiKey] = useState('');
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState('');

  const handleValidateKey = async () => {
    if (!apiKey.trim()) {
      setError('Please enter your API key');
      return;
    }
    setValidating(true);
    setError('');

    try {
      const result = await sendMessage<{ valid: boolean }>('VALIDATE_API_KEY', { provider, apiKey });
      if (result.valid) {
        const settingsPayload = {
          onboardingComplete: true,
          topK: 5,
          similarityThreshold: 0.5,
          maxPagesPerIndex: 500,
          theme: 'system' as const,
          llmProvider: provider,
          embeddingProvider: provider,
          ...(provider === 'openai' ? { openaiApiKey: apiKey } : { googleApiKey: apiKey }),
        };

        await chrome.storage.local.set({ docs_rag_settings: settingsPayload });
        setStep('done');
        setTimeout(() => onComplete(apiKey), 1500);
      } else {
        setError('Invalid API key. Please check and try again.');
      }
    } catch {
      setError('Could not validate key. Check your network connection.');
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen p-6 bg-gradient-to-br from-background to-primary/5">
      {step === 'welcome' && (
        <Card className="glass-panel max-w-[380px] w-full text-center shadow-lg animate-slide-up">
          <CardContent className="px-8 py-10 space-y-6">
            <div className="mb-4">
              <img src="/icons/logo-icon.png" alt="Docs RAG" width={56} height={56} className="rounded-xl mx-auto" />
            </div>
            <div>
              <h1 className="text-xl font-bold mb-2">Welcome to Docs RAG</h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Index docs locally in your browser, then use your own AI provider key
                to ask questions against the docs you selected.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 p-2 bg-muted rounded-lg text-sm text-left">
                <Search size={18} className="text-primary shrink-0" />
                <span>1. Crawl and store docs locally in the extension</span>
              </div>
              <div className="flex items-center gap-2 p-2 bg-muted rounded-lg text-sm text-left">
                <MessageSquare size={18} className="text-primary shrink-0" />
                <span>2. Search local chunks and send only needed excerpts to your provider</span>
              </div>
              <div className="flex items-center gap-2 p-2 bg-muted rounded-lg text-sm text-left">
                <Lock size={18} className="text-primary shrink-0" />
                <span>3. Pay provider costs with your own API key, stored locally</span>
              </div>
            </div>
            <Button size="lg" className="w-full" onClick={() => setStep('apikey')}>
              Get Started →
            </Button>
          </CardContent>
        </Card>
      )}

      {step === 'apikey' && (
        <Card className="glass-panel max-w-[380px] w-full shadow-lg animate-slide-up">
          <CardContent className="px-8 py-10 space-y-6">
            <div className="text-center">
              <h2 className="text-xl font-bold mb-2">Connect AI Provider</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Choose the provider Docs RAG will use for embeddings and answers.
                Your API key stays in `chrome.storage.local`, but your selected provider will receive
                your query and retrieved doc excerpts when a search runs.
              </p>
            </div>
            <div className="space-y-4 text-left">
              <div className="space-y-1.5">
                <Label>Provider</Label>
                <Select
                  value={provider}
                  onValueChange={(v) => {
                    setProvider(v as 'openai' | 'google');
                    setApiKey('');
                    setError('');
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="openai">OpenAI</SelectItem>
                      <SelectItem value="google">Google Gemini</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="api-key">
                  {provider === 'openai' ? 'OpenAI API Key' : 'Google Gemini API Key'}
                </Label>
                <Input
                  id="api-key"
                  type="password"
                  placeholder={provider === 'openai' ? "sk-..." : "AIza..."}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleValidateKey()}
                />
                {error && <p className="text-xs text-destructive mt-1">{error}</p>}
                <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
                  Docs RAG has no backend. The provider bills usage directly to your account.
                </p>
                <a
                  className="block mt-2 text-xs text-primary no-underline hover:underline"
                  href={provider === 'openai' ? "https://platform.openai.com/api-keys" : "https://aistudio.google.com/app/apikey"}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  How to get an API key →
                </a>
              </div>
            </div>
            <div className="flex justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep('welcome')}>
                ← Back
              </Button>
              <Button onClick={handleValidateKey} disabled={validating}>
                {validating ? 'Validating...' : 'Verify & Continue'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 'done' && (
        <Card className="glass-panel max-w-[380px] w-full text-center shadow-lg animate-slide-up">
          <CardContent className="px-8 py-10 space-y-4">
            <div className="text-green-500">
              <Check size={48} className="mx-auto" />
            </div>
            <h2 className="text-xl font-bold">All Set!</h2>
            <p className="text-sm text-muted-foreground">
              Next, open Indexes, add a docs URL, and build a local index before starting a chat.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
