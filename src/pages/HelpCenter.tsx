import { Link } from "react-router-dom";
import { useState, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
} from '@/components/ui/accordion';
import {
  HelpCircle, Search, MessageSquare, Book, Video, Keyboard, Smartphone,
  Zap, Users, Settings, BarChart3, Wallet, Sparkles,
  ArrowRight, Play, CheckCircle, ExternalLink,
} from 'lucide-react';
import { useFAQs } from '@/hooks/useFAQs';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SUPABASE_PROJECT_ID, SUPABASE_URL } from '@/lib/supabaseConfig';
import { AIChatWidget } from '@/components/help/AIChatWidget';
import { HelpContactSection } from '@/components/help/HelpContactSection';
import { GettingStartedGuide } from '@/components/help/GettingStartedGuide';
import { VideoTutorialsSection } from '@/components/help/VideoTutorialsSection';
import { KeyboardShortcutsSection } from '@/components/help/KeyboardShortcutsSection';
import { UssdSection } from '@/components/help/UssdSection';

const categoryIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  getting_started: Zap,
  features: Sparkles,
  team: Users,
  billing: Wallet,
  live: Video,
  settings: Settings,
  analytics: BarChart3,
};

export default function HelpCenter() {
  const { faqs, loading: faqsLoading } = useFAQs();
  const { user } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('faq');
  const [apiDocsOpen, setApiDocsOpen] = useState(false);

  const mcpUrl = (() => {
    const url = new URL(SUPABASE_URL);
    const legacy = url.hostname.endsWith('.lovable.cloud') && !url.hostname.startsWith('c--');
    const base = legacy
      ? `https://${SUPABASE_PROJECT_ID}.supabase.co`
      : url.toString().replace(/\/+$/, '');
    return `${base}/functions/v1/mcp`;
  })();

  const guideRef = useRef<HTMLDivElement>(null);
  const videosRef = useRef<HTMLDivElement>(null);
  const shortcutsRef = useRef<HTMLDivElement>(null);
  const ussdRef = useRef<HTMLDivElement>(null);
  const faqRef = useRef<HTMLDivElement>(null);

  const scrollTo = (ref: React.RefObject<HTMLDivElement>) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const quickLinks = [
    { title: 'Getting Started Guide', icon: Book, action: () => scrollTo(guideRef) },
    { title: 'Video Tutorials', icon: Video, action: () => scrollTo(videosRef) },
    { title: 'Phone (USSD)', icon: Smartphone, action: () => scrollTo(ussdRef) },
    { title: 'Keyboard Shortcuts', icon: Keyboard, action: () => scrollTo(shortcutsRef) },
    { title: 'API Documentation', icon: ExternalLink, action: () => setApiDocsOpen(true) },
  ];

  const filteredFAQs = faqs.filter(
    (faq) =>
      faq.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
      faq.answer.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const groupedFAQs = filteredFAQs.reduce((acc, faq) => {
    if (!acc[faq.category]) acc[faq.category] = [];
    acc[faq.category].push(faq);
    return acc;
  }, {} as Record<string, typeof faqs>);

  const content = (
    <>
      <div className="space-y-8 animate-fade-in">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto">
          <div className="w-16 h-16 rounded-2xl bg-gradient-primary flex items-center justify-center mx-auto mb-4">
            <HelpCircle className="w-8 h-8 text-primary-foreground" />
          </div>
          <h1 className="text-3xl font-display font-bold text-foreground">How can we help you?</h1>
          <p className="text-muted-foreground mt-2">Search our knowledge base or chat with our AI assistant</p>
          <Link to="/settings/ai-assistant" className="mt-3 inline-block text-sm text-primary underline">Connect your AI assistant</Link>
          <div className="relative mt-6 max-w-md mx-auto">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
            <Input
              placeholder="Search for help..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-12 h-12 text-lg"
            />
          </div>
        </div>

        {/* Quick Links - Now functional */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {quickLinks.map((link) => (
            <Card
              key={link.title}
              className="cursor-pointer hover:shadow-medium hover:border-primary/30 transition-all group"
              onClick={link.action}
            >
              <CardContent className="flex flex-col items-center justify-center p-6 text-center">
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center mb-3 group-hover:bg-primary/20 transition-colors">
                  <link.icon className="w-6 h-6 text-primary" />
                </div>
                <span className="font-medium text-sm">{link.title}</span>
                <ArrowRight className="w-4 h-4 text-muted-foreground mt-2 opacity-0 group-hover:opacity-100 transition-opacity" />
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Getting Started Guide */}
        <div ref={guideRef}>
          <GettingStartedGuide />
        </div>

        {/* Video Tutorials */}
        <div ref={videosRef}>
          <VideoTutorialsSection />
        </div>

        {/* Phone USSD */}
        <div ref={ussdRef}>
          <UssdSection />
        </div>

        {/* Main Content Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full max-w-md mx-auto grid-cols-2">
            <TabsTrigger value="faq" className="gap-2"><Book className="w-4 h-4" />FAQ</TabsTrigger>
            <TabsTrigger value="contact" className="gap-2"><MessageSquare className="w-4 h-4" />Contact Support</TabsTrigger>
          </TabsList>

          <TabsContent value="faq">
            <div ref={faqRef}>
              <Card>
                <CardHeader>
                  <CardTitle>Frequently Asked Questions</CardTitle>
                  <CardDescription>Find quick answers to common questions</CardDescription>
                </CardHeader>
                <CardContent>
                  {faqsLoading ? (
                    <div className="space-y-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
                  ) : filteredFAQs.length === 0 ? (
                    <div className="text-center py-12">
                      <Search className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold mb-2">No results found</h3>
                      <p className="text-muted-foreground">Try adjusting your search or contact support</p>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {Object.entries(groupedFAQs).map(([category, categoryFaqs]) => {
                        const CategoryIcon = categoryIcons[category] || HelpCircle;
                        return (
                          <div key={category}>
                            <div className="flex items-center gap-2 mb-3">
                              <CategoryIcon className="w-5 h-5 text-primary" />
                              <h3 className="font-semibold capitalize">{category.replace('_', ' ')}</h3>
                              <Badge variant="secondary" className="ml-2">{categoryFaqs.length}</Badge>
                            </div>
                            <Accordion type="single" collapsible className="space-y-2">
                              {categoryFaqs.map((faq) => (
                                <AccordionItem key={faq.id} value={faq.id} className="border rounded-lg px-4">
                                  <AccordionTrigger className="hover:no-underline"><span className="text-left">{faq.question}</span></AccordionTrigger>
                                  <AccordionContent className="text-muted-foreground">{faq.answer}</AccordionContent>
                                </AccordionItem>
                              ))}
                            </Accordion>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="contact">
            <HelpContactSection />
          </TabsContent>
        </Tabs>

        {/* Keyboard Shortcuts */}
        <div ref={shortcutsRef}>
          <KeyboardShortcutsSection />
        </div>
      </div>

      <Dialog open={apiDocsOpen} onOpenChange={setApiDocsOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>API and AI assistant connection</DialogTitle>
            <DialogDescription>
              Connect Claude, ChatGPT or another assistant to your SmartReach workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p>SmartReach AI uses one secure connection address for outside assistants:</p>
            <code className="block break-all rounded-md border bg-muted px-3 py-2 text-xs">{mcpUrl}</code>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Copy the connection address above.</li>
              <li>Open your assistant's connector settings and add it as a custom connector.</li>
              <li>Sign in with your SmartReach account when your assistant asks.</li>
            </ol>
            <p className="text-muted-foreground">
              The assistant can then look up your customers, products and SmartReach score, and add new customers for you. It cannot see your password or payment keys.
            </p>
            <Button asChild className="gap-2">
              <Link to="/settings/ai-assistant">Open AI assistant setup</Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AIChatWidget />
    </>
  );

  if (user) {
    return <DashboardLayout>{content}</DashboardLayout>;
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2 font-display font-bold text-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-accent">
              <Zap className="h-4 w-4 text-white" />
            </span>
            SmartReach AI
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <Link to="/" className="text-muted-foreground hover:text-foreground">Home</Link>
            <Link to="/auth" className="text-muted-foreground hover:text-foreground">Sign in</Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{content}</main>
    </div>
  );
}
