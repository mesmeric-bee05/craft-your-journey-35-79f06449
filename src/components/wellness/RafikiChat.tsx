import { useState, useRef, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Send, Loader2, Bot, User, Phone, Shield, Heart, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  crisisDetected?: boolean;
  crisisResources?: { name: string; phone: string; available: string }[];
}

type VoiceLanguage = 'en-KE' | 'sw-KE';

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: { transcript?: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const CRISIS_RESOURCES = [
  { name: 'Befrienders Kenya', phone: '0800 723 253', available: '24/7, free' },
  { name: 'Kenya Red Cross Psychosocial', phone: '+254 703 037 000', available: '24/7' },
  { name: 'AMREF Health Africa', phone: '0800 720 021', available: '24/7, free' },
];

export function RafikiChat() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content: "Habari! 👋 I'm Rafiki, your wellness companion. I'm here to listen, support, and help you navigate the pressures of running a business. What's on your mind today?",
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>('en-KE');
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [recognitionSupported, setRecognitionSupported] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const sendRef = useRef<(overrideText?: string) => void>(() => {});
  const autoSpeakRef = useRef(false);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    setRecognitionSupported(!!getRecognitionCtor());
    setSpeechSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // The browser already closed recognition.
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const cleaned = text
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) return;
      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = voiceLang;
      utterance.rate = 0.98;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Read-aloud is an optional extra; never block the chat.
    }
  };

  const sendMessage = async (overrideText?: string) => {
    const userMsg = (overrideText ?? input).trim();
    if (!userMsg || loading || !user) return;
    setInput('');
    setVoiceError('');
    setMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setLoading(true);

    try {
      const history = messages.slice(-6).map(m => ({
        role: m.role,
        content: m.content,
      }));

      const { data, error } = await supabase.functions.invoke('wellness-ai-chat', {
        body: { chatMessage: userMsg, history },
      });

      if (error) throw error;

      const reply = typeof data?.response === 'string' ? data.response.trim() : '';
      if (!reply) throw new Error('Empty reply');

      setMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: reply,
          crisisDetected: data?.crisisDetected,
          crisisResources: data?.crisisResources,
        },
      ]);

      if (autoSpeakRef.current) {
        speakText(reply);
      }
    } catch {
      setMessages(prev => [
        ...prev,
        { role: 'assistant', content: "I'm having trouble connecting right now. Please try again in a moment. 💛" },
      ]);
    } finally {
      setLoading(false);
    }
  };

  sendRef.current = sendMessage;
  autoSpeakRef.current = autoSpeak;

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors when recognition has already ended.
    }
    setListening(false);
    setInterim('');
  };

  const startListening = () => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setVoiceError('Voice input is not supported in this browser. Use Chrome, Edge or Safari.');
      return;
    }
    if (loading) return;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceError('');

    try {
      const recognition = new Ctor();
      recognition.lang = voiceLang;
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript ?? '';
          if (result.isFinal) finalText += transcript;
          else interimText += transcript;
        }
        if (interimText) setInterim(interimText);
        if (finalText.trim()) {
          const finalMessage = finalText.trim();
          setInterim('');
          setListening(false);
          try {
            recognition.stop();
          } catch {
            // Ignore: recognition may have already ended.
          }
          sendRef.current(finalMessage);
        }
      };

      recognition.onerror = (event) => {
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError('Microphone access is blocked. Allow the microphone in your browser settings and try again.');
        } else if (code === 'no-speech') {
          setVoiceError('I did not hear anything. Tap the microphone and try again.');
        } else if (code === 'language-not-supported') {
          setVoiceError('This browser does not support the selected voice language. Try English (Kenya).');
        } else if (code === 'audio-capture') {
          setVoiceError('No microphone was found. Check that your device has a microphone and try again.');
        } else if (code === 'network') {
          setVoiceError('Voice input needs an internet connection. Check your connection and try again.');
        } else if (code !== 'aborted') {
          setVoiceError('Voice input stopped. Tap the microphone to try again.');
        }
        setListening(false);
        setInterim('');
      };

      recognition.onend = () => {
        setListening(false);
        setInterim('');
      };

      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setInterim('');
      setVoiceError('Voice input could not start. Tap the microphone to try again.');
    }
  };

  const toggleListening = () => {
    if (listening) stopListening();
    else startListening();
  };

  return (
    <Card className="flex flex-col h-[560px]">
      <CardHeader className="pb-3 border-b">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-lg">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
              <Heart className="w-4 h-4 text-white" />
            </div>
            Rafiki AI — Your Wellness Friend
          </CardTitle>
          <Badge variant="outline" className="text-xs gap-1">
            <Shield className="w-3 h-3" /> Private
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          This conversation is private and supportive — not a substitute for professional care.
        </p>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col p-0 overflow-hidden">
        <ScrollArea className="flex-1 px-4 py-3">
          <div className="space-y-4">
            {messages.map((msg, i) => (
              <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center flex-shrink-0 mt-1">
                    <Bot className="w-3.5 h-3.5 text-white" />
                  </div>
                )}
                <div className={`max-w-[80%] space-y-2 ${msg.role === 'user' ? 'order-first' : ''}`}>
                  <div
                    className={`px-4 py-3 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground rounded-br-md'
                        : 'bg-muted rounded-bl-md'
                    }`}
                  >
                    {msg.content}
                  </div>
                  {msg.role === 'assistant' && speechSupported && msg.content && (
                    <button
                      type="button"
                      onClick={() => speakText(msg.content)}
                      className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                      aria-label="Read this reply aloud"
                    >
                      <Volume2 className="w-3 h-3" /> Read aloud
                    </button>
                  )}
                  {msg.crisisDetected && msg.crisisResources && (
                    <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 space-y-2">
                      <p className="text-xs font-semibold text-destructive flex items-center gap-1">
                        <Phone className="w-3 h-3" /> Crisis Support Lines
                      </p>
                      {msg.crisisResources.map(r => (
                        <a
                          key={r.phone}
                          href={`tel:${r.phone.replace(/\s/g, '')}`}
                          className="flex items-center justify-between p-2 rounded-lg bg-background hover:bg-muted transition-colors text-xs"
                        >
                          <span className="font-medium">{r.name}</span>
                          <span className="text-primary font-mono">{r.phone}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
                {msg.role === 'user' && (
                  <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 mt-1">
                    <User className="w-3.5 h-3.5 text-primary" />
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex gap-2 items-center">
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
                  <Bot className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="px-4 py-3 rounded-2xl rounded-bl-md bg-muted text-sm text-muted-foreground flex items-center gap-2">
                  <Loader2 className="w-3 h-3 animate-spin" /> Rafiki is reflecting...
                </div>
              </div>
            )}
            <div ref={scrollRef} />
          </div>
        </ScrollArea>

        {/* Crisis resources always visible */}
        <div className="px-4 py-1.5 border-t bg-muted/30">
          <p className="text-[10px] text-muted-foreground text-center">
            Need help now? <a href="tel:0800723253" className="text-primary font-medium">Befrienders Kenya: 0800 723 253</a> (24/7, free)
          </p>
        </div>

        {/* Voice controls */}
        <div className="px-3 py-2 border-t flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Voice language</span>
          <Select value={voiceLang} onValueChange={(v) => setVoiceLang(v as VoiceLanguage)} disabled={listening}>
            <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Voice language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en-KE">English (Kenya)</SelectItem>
              <SelectItem value="sw-KE">Kiswahili (Kenya)</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant={autoSpeak ? 'secondary' : 'ghost'}
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={() => {
              const next = !autoSpeak;
              setAutoSpeak(next);
              if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
              }
            }}
            disabled={!speechSupported}
            title={speechSupported ? 'Read Rafiki replies aloud' : 'Read-aloud is not supported in this browser'}
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            Read replies aloud
          </Button>
          {!recognitionSupported && (
            <span className="text-[11px] text-muted-foreground">
              Voice input works in Chrome, Edge and Safari.
            </span>
          )}
        </div>

        {/* Input */}
        <div className="p-3 border-t">
          <div className="flex gap-2">
            <Textarea
              value={listening ? interim : input}
              onChange={e => setInput(e.target.value)}
              placeholder={
                listening
                  ? 'Listening… speak now'
                  : 'Zungumza na Rafiki... (Talk to Rafiki)'
              }
              rows={1}
              maxLength={800}
              disabled={listening}
              className="resize-none min-h-[40px]"
              aria-label="Message to Rafiki"
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
            />
            {recognitionSupported && (
              <Button
                type="button"
                size="icon"
                variant={listening ? 'destructive' : 'outline'}
                onClick={toggleListening}
                disabled={loading || !user}
                aria-label={listening ? 'Stop voice input' : 'Speak to Rafiki'}
                title={listening ? 'Stop listening' : 'Speak to Rafiki'}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </Button>
            )}
            <Button size="icon" onClick={() => sendMessage()} disabled={!input.trim() || loading || listening} aria-label="Send message">
              <Send className="w-4 h-4" />
            </Button>
          </div>
          {listening && (
            <p className="mt-2 text-xs text-primary" aria-live="polite">
              Listening… speak now, then pause. Rafiki will reply.
            </p>
          )}
          {voiceError && (
            <p className="mt-2 text-xs text-destructive" role="alert">
              {voiceError}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
