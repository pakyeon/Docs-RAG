import { cn } from '@/lib/utils';
import { ArrowUp, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import TextareaAutosize from 'react-textarea-autosize';

interface MessageInputProps {
  input: string;
  setInput: (value: string) => void;
  onSubmit: () => void;
  isLoading: boolean;
  onStop: () => void;
  disabled?: boolean;
  placeholder?: string;
}

const MessageInput = ({
  input,
  setInput,
  onSubmit,
  isLoading,
  onStop,
  disabled = false,
  placeholder = 'Ask a question...',
}: MessageInputProps) => {
  const [textareaRows, setTextareaRows] = useState(1);
  const [mode, setMode] = useState<'multi' | 'single'>('single');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (textareaRows >= 2 && input && mode === 'single') {
      setMode('multi');
    } else if (!input && mode === 'multi') {
      setMode('single');
    }
  }, [textareaRows, mode, input]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeElement = document.activeElement;
      const isInputFocused =
        activeElement?.tagName === 'INPUT' ||
        activeElement?.tagName === 'TEXTAREA' ||
        activeElement?.hasAttribute('contenteditable');

      if (e.key === '/' && !isInputFocused) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !isLoading) {
      if ((e.nativeEvent as any).isComposing) return;
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (isLoading) {
          onStop();
        } else {
          onSubmit();
        }
      }}
      className={cn(
        'relative glass-panel mt-1',
        'p-2.5 sm:p-3 flex items-center overflow-visible transition-all duration-300',
        'focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/20',
        mode === 'multi' ? 'flex-col rounded-3xl' : 'flex-row rounded-full'
      )}
    >
      <TextareaAutosize
        ref={inputRef}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        onHeightChange={(height, props) => {
          setTextareaRows(Math.ceil(height / props.rowHeight));
        }}
        disabled={disabled}
        className={cn(
          "transition bg-transparent placeholder:text-muted-foreground/60 text-[15px] font-medium text-foreground resize-none focus:outline-none w-full px-3 max-h-[40vh] flex-grow flex-shrink disabled:opacity-50",
          mode === 'multi' ? 'py-2' : 'py-1.5'
        )}
        placeholder={placeholder}
      />

      {mode === 'single' && (
        <button
          type={isLoading ? "button" : "submit"}
          onClick={isLoading ? onStop : undefined}
          disabled={(!input.trim().length && !isLoading) || disabled}
          className={cn(
            "rounded-full p-2.5 ml-2 transition-all duration-300 shrink-0",
            isLoading 
              ? "bg-destructive/90 text-destructive-foreground hover:bg-destructive shadow-md hover:shadow-lg"
              : "bg-[#24a0ed] text-white hover:bg-[#1a8cd4] disabled:bg-muted/60 disabled:text-muted-foreground shadow-md hover:shadow-lg hover:-translate-y-[1px]"
          )}
        >
          {isLoading ? <Square size={16} fill="currentColor" className="scale-90" /> : <ArrowUp size={16} strokeWidth={3} />}
        </button>
      )}

      {mode === 'multi' && (
        <div className="flex flex-row items-center justify-end w-full pt-3 pb-1 pr-1">
          <button
            type={isLoading ? "button" : "submit"}
            onClick={isLoading ? onStop : undefined}
            disabled={(!input.trim().length && !isLoading) || disabled}
            className={cn(
              "rounded-full p-2.5 transition-all duration-300 shrink-0",
              isLoading 
                ? "bg-destructive/90 text-destructive-foreground hover:bg-destructive shadow-md hover:shadow-lg"
                : "bg-[#24a0ed] text-white hover:bg-[#1a8cd4] disabled:bg-muted/60 disabled:text-muted-foreground shadow-md hover:shadow-lg hover:-translate-y-[1px]"
            )}
          >
           {isLoading ? <Square size={16} fill="currentColor" className="scale-90" /> : <ArrowUp size={16} strokeWidth={3} />}
          </button>
        </div>
      )}
    </form>
  );
};

export default MessageInput;
