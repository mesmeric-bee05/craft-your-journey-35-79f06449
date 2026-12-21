import { useEffect, useState } from 'react';

import { useNavigate } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sparkles, Copy, Check, Star, Clock, Loader2, Calendar, CalendarPlus, Video, Radio, ExternalLink, Users, Target, Lightbulb, Image as ImageIcon, Download } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAIContent, AIContent } from '@/hooks/useAIContent';
import { useCampaigns } from '@/hooks/useCampaigns';
import { useLiveStream } from '@/hooks/useLiveStream';
import { useCalendarEvents } from '@/hooks/useCalendarEvents';
import { useToast } from '@/hooks/use-toast';
import { useBusiness } from '@/hooks/useBusiness';
import { useAuth } from '@/hooks/useAuth';
import { format, formatDistanceStrict } from 'date-fns';
import { ContentCalendar } from '@/components/marketing/ContentCalendar';
import { CreateCampaignDialog } from '@/components/marketing/CreateCampaignDialog';

type ContentType = AIContent['content_type'];
const TYPE_LABELS: Record<string, string> = {
  caption: 'Caption', social_post: 'Social post', description: 'Description', email: 'Email',
  sms: 'SMS', blog: 'Blog post', ad_copy: 'Ad copy', hashtags: 'Hashtags',
  poster_flyer: 'Poster / flyer copy', promo_offer: 'Promotion', product_launch: 'Product launch',
  video_script: 'Video script', google_business_post: 'Google Business post', content_plan: '7-day plan',
  image_brief: 'Image / poster brief', voiceover_script: 'Voice-over ad script', whatsapp_script: 'WhatsApp sales chat',
  forecast: 'Forecast', analysis: 'Analysis', photo_tips: 'Photo tips',
};
type MarketingGoal = 'awareness' | 'sales' | 'leads' | 'engagement' | 'trust' | 'retention';

interface MediaItem {
  id: string;
  kind: 'image' | 'video';
  prompt: string;
  url: string;
  aspect_ratio: string | null;
  created_at: string;
}

const QUICK_STARTS: { label: string; contentType: ContentType; prompt: string }[] = [
  { label: 'Weekend offer', contentType: 'promo_offer', prompt: 'Announce a weekend offer for my business. Use only the details I give you: [product or service, offer, price, dates, location, how to order].' },
  { label: 'New arrival', contentType: 'product_launch', prompt: 'Announce our new arrival: [product name], for [who it is for], at [price]. Available at [location or delivery] and orders through [phone or WhatsApp].' },
  { label: 'Social post', contentType: 'social_post', prompt: 'Write a social post about [topic or product] for my customers in [town or estate].' },
  { label: 'SMS to customers', contentType: 'sms', prompt: 'Write a short SMS to customers about [offer or news]. Keep it under 160 characters.' },
  { label: 'Ads for my business', contentType: 'ad_copy', prompt: 'Write ad copy for [platform] to sell [product or service]. Main benefit: [benefit].' },
  { label: 'Reels / TikTok script', contentType: 'video_script', prompt: 'Write a short video script about [product or tip].' },
  { label: 'Image / poster brief', contentType: 'image_brief', prompt: 'Create an image design brief for a [poster, flyer or social image] about [product, offer or event]. Include the image prompt, the overlay text and the layout.' },
  { label: 'Voice-over ad', contentType: 'voiceover_script', prompt: 'Write a 30-second voice-over ad for [product or service]. Main benefit: [benefit].' },
  { label: 'WhatsApp sales chat', contentType: 'whatsapp_script', prompt: 'Write a WhatsApp sales chat for a customer asking about [product or service].' },
  { label: 'Poster or flyer copy', contentType: 'poster_flyer', prompt: 'Write poster copy for [event, offer or product].' },
  { label: '7-day content plan', contentType: 'content_plan', prompt: 'Plan one week of posts for my business: [what you sell, where you are, who your customers are].' },
];

/** Reads the friendly message from an edge-function error response. */
async function functionErrorMessage(err: any, fallback: string): Promise<string> {
  try {
    const ctx = err?.context;
    if (ctx && typeof ctx.json === 'function') {
      const body = await ctx.json();
      if (body?.error?.message) return String(body.error.message);
    }
  } catch {
    // Fall through to the generic message.
  }
  return err?.message || fallback;
}

export default function Marketing() {
  const navigate = useNavigate();
  const { contentHistory, generating, generateContent, rateContent, markAsUsed } = useAIContent();
  const { campaigns } = useCampaigns();
  const { streams, isStreaming, stream } = useLiveStream();
  const { toast } = useToast();
  const { business } = useBusiness();
  const { user } = useAuth();
  
  const [prompt, setPrompt] = useState('');
  const [contentType, setContentType] = useState<ContentType>('caption');
  const [language, setLanguage] = useState('en');
  const [tone, setTone] = useState('professional');
  const [platform, setPlatform] = useState('');
  const [goal, setGoal] = useState<MarketingGoal | ''>('');
  const [audience, setAudience] = useState('');
  const [details, setDetails] = useState('');
  const [cta, setCta] = useState('');
  const [keywords, setKeywords] = useState('');
  const [emoji, setEmoji] = useState<'none' | 'light' | 'rich'>('light');
  const [length, setLength] = useState<'auto' | 'short' | 'medium' | 'long'>('auto');
  const [variants, setVariants] = useState('1');
  const [generatedContent, setGeneratedContent] = useState('');
  const [copied, setCopied] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarTitle, setCalendarTitle] = useState('');
  const [calendarDate, setCalendarDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [calendarSaving, setCalendarSaving] = useState(false);
  const { createEvent } = useCalendarEvents();

  // Image and video maker state
  const [mediaPrompt, setMediaPrompt] = useState('');
  const [imageRatio, setImageRatio] = useState('1:1');
  const [imageLoading, setImageLoading] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoRatio, setVideoRatio] = useState('9:16');
  const [videoStarting, setVideoStarting] = useState(false);
  const [videoRendering, setVideoRendering] = useState(false);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoError, setVideoError] = useState('');
  const [mediaHistory, setMediaHistory] = useState<MediaItem[]>([]);

  const loadMediaHistory = async () => {
    if (!business?.id) return;
    // Table added after the generated types; cast keeps the call type-safe at runtime.
    const db = supabase as any;
    const { data } = await db
      .from('media_generations')
      .select('id, kind, prompt, url, aspect_ratio, created_at')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(20);
    if (data) setMediaHistory(data as unknown as MediaItem[]);
  };

  useEffect(() => {
    loadMediaHistory();
    // Reload when the business changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id]);

  const saveMedia = async (kind: 'image' | 'video', promptText: string, url: string, ratio: string) => {
    if (!business?.id || !user) return;
    try {
      await (supabase as any).from('media_generations').insert({
        business_id: business.id,
        user_id: user.id,
        kind,
        prompt: promptText,
        aspect_ratio: ratio,
        url,
      });
      loadMediaHistory();
    } catch {
      // Saving history must never block a picture or clip that is already made.
    }
  };

  const handleGenerateImage = async () => {
    if (!mediaPrompt.trim()) {
      toast({ title: 'Describe the picture first', variant: 'destructive' });
      return;
    }
    setImageLoading(true);
    setImageUrl('');
    setImageError('');
    try {
      const { data, error } = await supabase.functions.invoke('generate-image', {
        body: { prompt: mediaPrompt.trim(), aspect_ratio: imageRatio },
      });
      if (error) throw error;
      if (!data?.imageUrl) throw new Error('The image service did not return a picture. Please try again.');
      setImageUrl(data.imageUrl);
      await saveMedia('image', mediaPrompt.trim(), data.imageUrl, imageRatio);
    } catch (err: any) {
      const message = await functionErrorMessage(err, 'Please try again.');
      setImageError(message);
      toast({ title: 'Image not generated', description: message, variant: 'destructive' });
    } finally {
      setImageLoading(false);
    }
  };

  const handleGenerateVideo = async () => {
    if (!videoPrompt.trim()) {
      toast({ title: 'Describe the video first', variant: 'destructive' });
      return;
    }
    setVideoUrl('');
    setVideoError('');
    setVideoStarting(true);
    try {
      const { data, error } = await supabase.functions.invoke('generate-video', {
        body: { action: 'start', prompt: videoPrompt.trim(), aspect_ratio: videoRatio, quality: '540p', duration: 5 },
      });
      if (error) throw error;
      if (!data?.videoId) throw new Error('The video service did not start the clip. Please try again.');
      setVideoStarting(false);
      setVideoRendering(true);
      const startedAt = Date.now();
      while (Date.now() - startedAt < 240000) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        const { data: statusData, error: statusError } = await supabase.functions.invoke('generate-video', {
          body: { action: 'status', videoId: data.videoId },
        });
        if (statusError) throw statusError;
        if (statusData?.status === 'done' && statusData.videoUrl) {
          setVideoUrl(statusData.videoUrl);
          setVideoRendering(false);
          await saveMedia('video', videoPrompt.trim(), statusData.videoUrl, videoRatio);
          return;
        }
        if (statusData?.status === 'failed') throw new Error('The video service could not finish this clip. Please try again.');
      }
      throw new Error('The clip is taking longer than 4 minutes. Try again later.');
    } catch (err: any) {
      const message = await functionErrorMessage(err, 'Please try again.');
      setVideoStarting(false);
      setVideoRendering(false);
      setVideoError(message);
      toast({ title: 'Video not generated', description: message, variant: 'destructive' });
    }
  };

  const recentStreams = streams.filter(s => s.status === 'ended').slice(0, 3);

  const applyQuickStart = (start: typeof QUICK_STARTS[number]) => {
    setContentType(start.contentType);
    setPrompt(start.prompt);
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast({ title: 'Please enter a prompt', variant: 'destructive' });
      return;
    }

    const content = await generateContent({
      prompt,
      contentType,
      language,
      tone,
      platform: platform || undefined,
      goal: goal || undefined,
      audience: audience.trim() || undefined,
      details: details.trim() || undefined,
      cta: cta.trim() || undefined,
      keywords: keywords.trim() || undefined,
      emoji,
      length,
      variants: Number(variants) || 1,
    });

    if (content) {
      setGeneratedContent(content);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(generatedContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: 'Could not copy', description: 'Select the text and copy it manually.', variant: 'destructive' });
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: 'Copied to clipboard' });
    } catch {
      toast({ title: 'Could not copy', description: 'Select the text and copy it manually.', variant: 'destructive' });
    }
  };

  const openCalendarDialog = () => {
    const firstLine = generatedContent.split('\n').find((line) => line.trim())?.trim() || prompt.trim();
    setCalendarTitle(firstLine.slice(0, 80));
    setCalendarDate(format(new Date(), 'yyyy-MM-dd'));
    setCalendarOpen(true);
  };

  const handleAddToCalendar = async () => {
    if (!calendarTitle.trim()) return;
    setCalendarSaving(true);
    try {
      await createEvent.mutateAsync({
        title: calendarTitle.trim(),
        description: generatedContent,
        event_type: 'post',
        all_day: true,
        start_date: new Date(`${calendarDate}T09:00:00`).toISOString(),
        color: '#3B82F6',
      });
      setCalendarOpen(false);
      toast({ title: 'Added to calendar', description: 'Open the Calendar tab to see it.' });
    } catch {
      // The calendar hook shows its own error toast.
    } finally {
      setCalendarSaving(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold">AI Marketing Suite</h1>
          <p className="text-muted-foreground">Generate engaging content with AI assistance</p>
        </div>

        <Tabs defaultValue="generate" className="space-y-6">
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="generate">AI Generator</TabsTrigger>
            <TabsTrigger value="media" className="gap-2">
              <ImageIcon className="w-4 h-4" />
              Images &amp; Video
            </TabsTrigger>
            <TabsTrigger value="history">Content History</TabsTrigger>
            <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
            <TabsTrigger value="calendar" className="gap-2">
              <Calendar className="w-4 h-4" />
              Calendar
            </TabsTrigger>
            <TabsTrigger value="live" className="gap-2">
              <Video className="w-4 h-4" />
              Go Live
            </TabsTrigger>
          </TabsList>

          <TabsContent value="generate" className="space-y-6">
            <div className="grid lg:grid-cols-2 gap-6">
              {/* Input Section */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-primary" />
                    Content Generator
                  </CardTitle>
                  <CardDescription>Describe what you want to create</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>What do you want to create?</Label>
                    <Select value={contentType} onValueChange={(v) => setContentType(v as ContentType)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectLabel>Social media</SelectLabel>
                          <SelectItem value="caption">Social media caption</SelectItem>
                          <SelectItem value="social_post">General social post</SelectItem>
                          <SelectItem value="video_script">Video script (Reels / TikTok)</SelectItem>
                          <SelectItem value="hashtags">Hashtags</SelectItem>
                        </SelectGroup>
                        <SelectGroup>
                          <SelectLabel>Ads and scripts</SelectLabel>
                          <SelectItem value="ad_copy">Ad copy</SelectItem>
                          <SelectItem value="voiceover_script">Audio ad script (radio / voice-over, 30 sec)</SelectItem>
                          <SelectItem value="whatsapp_script">WhatsApp sales chat script</SelectItem>
                          <SelectItem value="promo_offer">Promotion or offer</SelectItem>
                          <SelectItem value="product_launch">New product launch</SelectItem>
                        </SelectGroup>
                        <SelectGroup>
                          <SelectLabel>Images and design</SelectLabel>
                          <SelectItem value="image_brief">Image / poster design brief (for Canva or AI image tools)</SelectItem>
                          <SelectItem value="poster_flyer">Poster or flyer copy</SelectItem>
                        </SelectGroup>
                        <SelectGroup>
                          <SelectLabel>Direct and long-form</SelectLabel>
                          <SelectItem value="sms">SMS (160 characters)</SelectItem>
                          <SelectItem value="email">Marketing email</SelectItem>
                          <SelectItem value="description">Product description</SelectItem>
                          <SelectItem value="blog">Blog post</SelectItem>
                          <SelectItem value="google_business_post">Google Business post</SelectItem>
                          <SelectItem value="content_plan">7-day content plan</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className="flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-primary" />
                      Quick start
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      {QUICK_STARTS.map((start) => (
                        <button
                          key={start.label}
                          type="button"
                          onClick={() => applyQuickStart(start)}
                          className="px-2.5 py-1 rounded-full text-xs border border-border bg-muted/40 hover:bg-muted transition-colors"
                        >
                          {start.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Language</Label>
                      <Select value={language} onValueChange={setLanguage}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="en">English</SelectItem>
                          <SelectItem value="sw">Swahili</SelectItem>
                          <SelectItem value="sheng">Sheng</SelectItem>
                          <SelectItem value="kenglish">Kenglish (English + Swahili)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Tone</Label>
                      <Select value={tone} onValueChange={setTone}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="professional">Professional</SelectItem>
                          <SelectItem value="casual">Casual</SelectItem>
                          <SelectItem value="friendly">Friendly</SelectItem>
                          <SelectItem value="formal">Formal</SelectItem>
                          <SelectItem value="humorous">Humorous</SelectItem>
                          <SelectItem value="urgent">Urgent</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Platform (optional)</Label>
                      <Select value={platform || 'general'} onValueChange={(v) => setPlatform(v === 'general' ? '' : v)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="general">Any / general</SelectItem>
                          <SelectItem value="whatsapp">WhatsApp</SelectItem>
                          <SelectItem value="instagram">Instagram</SelectItem>
                          <SelectItem value="facebook">Facebook</SelectItem>
                          <SelectItem value="tiktok">TikTok</SelectItem>
                          <SelectItem value="twitter">Twitter / X</SelectItem>
                          <SelectItem value="email">Email</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className="flex items-center gap-1.5"><Target className="w-3.5 h-3.5 text-primary" /> Goal (optional)</Label>
                      <Select value={goal || 'no-goal'} onValueChange={(v) => setGoal(v === 'no-goal' ? '' : (v as MarketingGoal))}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="no-goal">No specific goal</SelectItem>
                          <SelectItem value="awareness">Get noticed</SelectItem>
                          <SelectItem value="sales">Drive sales</SelectItem>
                          <SelectItem value="leads">Get enquiries</SelectItem>
                          <SelectItem value="engagement">Start conversations</SelectItem>
                          <SelectItem value="trust">Build trust</SelectItem>
                          <SelectItem value="retention">Bring customers back</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Your Prompt</Label>
                    <Textarea
                      placeholder="Describe your product, service, or the message you want to convey..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      rows={4}
                    />
                  </div>

                  <div className="rounded-lg border border-border p-3 space-y-3">
                    <p className="text-sm font-medium">Fine-tune the content (optional)</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label>Length</Label>
                        <Select value={length} onValueChange={(v) => setLength(v as typeof length)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="auto">Auto</SelectItem>
                            <SelectItem value="short">Short</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="long">Long</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Emoji</Label>
                        <Select value={emoji} onValueChange={(v) => setEmoji(v as typeof emoji)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">None</SelectItem>
                            <SelectItem value="light">Light</SelectItem>
                            <SelectItem value="rich">Rich</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label>Versions</Label>
                        <Select value={variants} onValueChange={setVariants}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1">1 version</SelectItem>
                            <SelectItem value="2">2 versions</SelectItem>
                            <SelectItem value="3">3 versions</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Call to action</Label>
                        <Input
                          placeholder="e.g., Order on WhatsApp"
                          value={cta}
                          onChange={(e) => setCta(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Target audience</Label>
                      <Input
                        placeholder="e.g., young mothers in Nakuru"
                        value={audience}
                        onChange={(e) => setAudience(e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Key details (price, offer, location, hours)</Label>
                      <Textarea
                        placeholder="Only facts you want included. Missing details stay as [placeholders]."
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        rows={2}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Words or hashtags to include (optional)</Label>
                      <Input
                        placeholder="e.g., handcrafted, #NairobiFashion"
                        value={keywords}
                        onChange={(e) => setKeywords(e.target.value)}
                      />
                    </div>
                  </div>

                  <Button onClick={handleGenerate} disabled={generating} className="w-full">
                    {generating ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Generating...</>
                    ) : (
                      <><Sparkles className="w-4 h-4 mr-2" /> Generate Content</>
                    )}
                  </Button>
                </CardContent>
              </Card>

              {/* Output Section */}
              <Card>
                <CardHeader>
                  <CardTitle>Generated Content</CardTitle>
                  <CardDescription>Your AI-generated content will appear here</CardDescription>
                </CardHeader>
                <CardContent>
                  {generatedContent ? (
                    <div className="space-y-4">
                      <div className="p-4 rounded-lg bg-muted min-h-[200px] whitespace-pre-wrap">
                        {generatedContent}
                      </div>
                      {contentType === 'sms' && (
                        <p className={`text-xs ${generatedContent.length > 160 ? 'text-destructive' : 'text-muted-foreground'}`}>
                          {generatedContent.length} characters {generatedContent.length > 160 ? '— over the 160 SMS limit' : '— fits one SMS'}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={handleCopy} className="flex-1">
                          {copied ? <Check className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}
                          {copied ? 'Copied!' : 'Copy'}
                        </Button>
                        <Button variant="outline" onClick={openCalendarDialog} className="flex-1">
                          <CalendarPlus className="w-4 h-4 mr-2" />
                          Add to calendar
                        </Button>
                        <Button variant="outline" onClick={() => setGeneratedContent('')}>
                          Clear
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-[200px] text-muted-foreground">
                      <Sparkles className="w-12 h-12 mb-4 opacity-20" />
                      <p>Your generated content will appear here</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="media" className="space-y-6">
            <div className="grid lg:grid-cols-2 gap-6">
              {/* Image maker */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <ImageIcon className="w-5 h-5 text-primary" />
                    Make an image
                  </CardTitle>
                  <CardDescription>A picture for a post, poster or status. It has no text on it; add your words in Canva or your phone.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="media-prompt">Describe the picture</Label>
                    <Textarea
                      id="media-prompt"
                      placeholder="Example: a glass of fresh mango juice on a wooden table in warm morning light, product photo"
                      value={mediaPrompt}
                      onChange={(e) => setMediaPrompt(e.target.value)}
                      rows={3}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Shape</Label>
                    <Select value={imageRatio} onValueChange={setImageRatio}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1:1">Square (feed post)</SelectItem>
                        <SelectItem value="4:5">Portrait (poster)</SelectItem>
                        <SelectItem value="9:16">Tall (WhatsApp status, Story)</SelectItem>
                        <SelectItem value="16:9">Wide (banner, website)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button onClick={handleGenerateImage} disabled={imageLoading} className="w-full">
                    {imageLoading ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Making the picture...</>
                    ) : (
                      <><Sparkles className="w-4 h-4 mr-2" /> Generate Image</>
                    )}
                  </Button>
                  {imageError && (
                    <p className="text-sm text-destructive">{imageError}</p>
                  )}
                  {imageUrl && (
                    <div className="space-y-3">
                      <img src={imageUrl} alt="Picture made with SmartReach AI" className="w-full rounded-lg border border-border" />
                      <a
                        href={imageUrl}
                        target="_blank"
                        rel="noreferrer"
                        download
                        className="inline-flex items-center justify-center w-full h-10 rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent"
                      >
                        <Download className="w-4 h-4 mr-2" /> Open and save the picture
                      </a>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Video maker */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Video className="w-5 h-5 text-primary" />
                    Make a short video clip
                  </CardTitle>
                  <CardDescription>A 5-second clip without sound for Reels, TikTok or WhatsApp status. It takes 1 to 3 minutes.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="video-prompt">Describe the clip</Label>
                    <Textarea
                      id="video-prompt"
                      placeholder="Example: slow pan across a glass of fresh mango juice on a wooden table, warm morning light, steam rising"
                      value={videoPrompt}
                      onChange={(e) => setVideoPrompt(e.target.value)}
                      rows={3}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Shape</Label>
                    <Select value={videoRatio} onValueChange={setVideoRatio}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="9:16">Vertical (Reels, TikTok, Status)</SelectItem>
                        <SelectItem value="1:1">Square (feed post)</SelectItem>
                        <SelectItem value="16:9">Wide (YouTube, website)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button onClick={handleGenerateVideo} disabled={videoStarting || videoRendering} className="w-full">
                    {videoStarting ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Starting...</>
                    ) : videoRendering ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Making the clip (1 to 3 minutes)...</>
                    ) : (
                      <><Video className="w-4 h-4 mr-2" /> Generate Video Clip</>
                    )}
                  </Button>
                  {videoRendering && (
                    <p className="text-xs text-muted-foreground">Keep this page open. The clip will appear here when it is ready.</p>
                  )}
                  {videoError && (
                    <p className="text-sm text-destructive">{videoError}</p>
                  )}
                  {videoUrl && (
                    <div className="space-y-3">
                      <video src={videoUrl} controls playsInline className="w-full max-h-[480px] rounded-lg border border-border bg-black" />
                      <a
                        href={videoUrl}
                        target="_blank"
                        rel="noreferrer"
                        download
                        className="inline-flex items-center justify-center w-full h-10 rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent"
                      >
                        <Download className="w-4 h-4 mr-2" /> Open and save the clip
                      </a>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Image &amp; video history</CardTitle>
                <CardDescription>Pictures and clips made here are saved so you can open, save or reuse them later.</CardDescription>
              </CardHeader>
              <CardContent>
                {mediaHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing yet. Pictures and clips you make will appear here.</p>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {mediaHistory.map((item) => (
                      <div key={item.id} className="rounded-lg border border-border overflow-hidden">
                        {item.kind === 'image' ? (
                          <img src={item.url} alt={item.prompt} className="w-full h-40 object-cover bg-muted" />
                        ) : (
                          <video src={item.url} controls playsInline className="w-full h-40 object-cover bg-black" />
                        )}
                        <div className="p-3 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <Badge variant="secondary">{item.kind === 'image' ? 'Image' : 'Video clip'}</Badge>
                            <span className="text-xs text-muted-foreground">{format(new Date(item.created_at), 'MMM d, HH:mm')}</span>
                          </div>
                          <p className="text-xs text-muted-foreground line-clamp-2">{item.prompt}</p>
                          <a href={item.url} target="_blank" rel="noreferrer" download className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                            <Download className="w-3 h-3" /> Open and save
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="history">
            <Card>
              <CardHeader>
                <CardTitle>Content History</CardTitle>
                <CardDescription>Previously generated content</CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-[500px]">
                  {contentHistory.length === 0 ? (
                    <div className="text-center py-12 text-muted-foreground">
                      No content generated yet
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {contentHistory.map((item) => (
                        <div key={item.id} className="p-4 rounded-lg border border-border">
                          <div className="flex items-center justify-between mb-2">
                            <Badge variant="secondary">{TYPE_LABELS[item.content_type] ?? item.content_type}</Badge>
                            <span className="text-xs text-muted-foreground">
                              <Clock className="w-3 h-3 inline mr-1" />
                              {format(new Date(item.created_at), 'MMM d, HH:mm')}
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground mb-2">Prompt: {item.prompt}</p>
                          <p className="text-sm whitespace-pre-wrap">{item.content}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                            <div className="flex items-center gap-2">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button key={star} onClick={() => rateContent(item.id, star)} aria-label={`Rate ${star} stars`}>
                                  <Star className={`w-4 h-4 ${item.rating && item.rating >= star ? 'fill-yellow-400 text-yellow-400' : 'text-muted-foreground'}`} />
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-2">
                              {item.is_used && <Badge variant="secondary">Used</Badge>}
                              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => copyText(item.content)}>
                                <Copy className="w-3 h-3" /> Copy
                              </Button>
                              {!item.is_used && (
                                <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => markAsUsed(item.id)}>
                                  <Check className="w-3 h-3" /> Mark as used
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="campaigns">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Campaigns</CardTitle>
                  <CardDescription>Manage your marketing campaigns</CardDescription>
                </div>
                <CreateCampaignDialog />
              </CardHeader>
              <CardContent>
                {campaigns.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <p>No campaigns yet. Create one to get started!</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {campaigns.map((campaign) => {
                      const statusColors: Record<string, string> = {
                        draft: 'bg-muted text-muted-foreground',
                        scheduled: 'bg-blue-500/10 text-blue-600',
                        active: 'bg-success/10 text-success',
                        paused: 'bg-warning/10 text-warning',
                        completed: 'bg-primary/10 text-primary',
                        cancelled: 'bg-destructive/10 text-destructive',
                      };
                      return (
                        <div key={campaign.id} className="p-4 rounded-lg border border-border hover:bg-muted/30 transition-colors">
                          <div className="flex items-center justify-between">
                            <h4 className="font-medium">{campaign.name}</h4>
                            <Badge className={statusColors[campaign.status] || ''} variant="secondary">
                              {campaign.status}
                            </Badge>
                          </div>
                          {campaign.description && (
                            <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{campaign.description}</p>
                          )}
                          <div className="flex items-center gap-4 mt-3 text-xs text-muted-foreground">
                            <span>Type: {campaign.type}</span>
                            {campaign.budget && <span>Budget: KES {Number(campaign.budget).toLocaleString()}</span>}
                            {campaign.target_channels?.length > 0 && (
                              <span>{campaign.target_channels.length} channel{campaign.target_channels.length > 1 ? 's' : ''}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="calendar">
            <ContentCalendar />
          </TabsContent>

          <TabsContent value="live" className="space-y-6">
            <div className="grid lg:grid-cols-2 gap-6">
              {/* Live Status Card */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Video className="w-5 h-5 text-primary" />
                    Live Streaming
                  </CardTitle>
                  <CardDescription>
                    Stream to multiple platforms simultaneously
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {isStreaming && stream ? (
                    <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20">
                      <div className="flex items-center gap-3 mb-3">
                        <Badge variant="destructive" className="animate-pulse">
                          <Radio className="w-3 h-3 mr-1" />
                          LIVE NOW
                        </Badge>
                        <span className="text-sm font-medium">{stream.title}</span>
                      </div>
                      <div className="flex items-center gap-4 text-sm text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Users className="w-4 h-4" />
                          {stream.viewer_count || 0} viewers
                        </span>
                      </div>
                      <Button 
                        className="w-full mt-4" 
                        onClick={() => navigate('/live')}
                      >
                        <ExternalLink className="w-4 h-4 mr-2" />
                        Open Live Studio
                      </Button>
                    </div>
                  ) : (
                    <div className="text-center py-8">
                      <Video className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                      <p className="text-muted-foreground mb-4">
                        No active stream. Start a new broadcast.
                      </p>
                      <Button onClick={() => navigate('/live')}>
                        <Video className="w-4 h-4 mr-2" />
                        Open Live Studio
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Recent Streams */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Recent Streams</CardTitle>
                  <CardDescription>Your past broadcasts</CardDescription>
                </CardHeader>
                <CardContent>
                  {recentStreams.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <p>No past streams yet</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {recentStreams.map((pastStream) => (
                        <div
                          key={pastStream.id}
                          className="p-3 rounded-lg border border-border"
                        >
                          <h4 className="font-medium text-sm truncate">
                            {pastStream.title}
                          </h4>
                          <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Users className="w-3 h-3" />
                              {pastStream.peak_viewers || 0} peak viewers
                            </span>
                            {pastStream.ended_at && pastStream.started_at && (
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatDistanceStrict(
                                  new Date(pastStream.ended_at),
                                  new Date(pastStream.started_at)
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Stream Features */}
            <Card>
              <CardHeader>
                <CardTitle>Streaming Features</CardTitle>
                <CardDescription>What you can do with Live Studio</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-4 rounded-lg bg-muted/50">
                    <Video className="w-8 h-8 text-primary mb-2" />
                    <h4 className="font-medium">Multi-Platform</h4>
                    <p className="text-sm text-muted-foreground">
                      Stream to Facebook, YouTube, TikTok and more
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <Radio className="w-8 h-8 text-primary mb-2" />
                    <h4 className="font-medium">Real-time Chat</h4>
                    <p className="text-sm text-muted-foreground">
                      Engage with your audience live
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <Users className="w-8 h-8 text-primary mb-2" />
                    <h4 className="font-medium">Viewer Analytics</h4>
                    <p className="text-sm text-muted-foreground">
                      Track viewer count and engagement
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <Sparkles className="w-8 h-8 text-primary mb-2" />
                    <h4 className="font-medium">Screen Sharing</h4>
                    <p className="text-sm text-muted-foreground">
                      Share your screen for presentations
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={calendarOpen} onOpenChange={setCalendarOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add to content calendar</DialogTitle>
            <DialogDescription>The generated content is saved in the event description.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="calendar-title">Event title</Label>
              <Input id="calendar-title" value={calendarTitle} onChange={(e) => setCalendarTitle(e.target.value)} maxLength={200} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="calendar-date">Date</Label>
              <Input id="calendar-date" type="date" value={calendarDate} onChange={(e) => setCalendarDate(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCalendarOpen(false)}>Cancel</Button>
            <Button onClick={handleAddToCalendar} disabled={calendarSaving || !calendarTitle.trim()}>
              {calendarSaving ? 'Saving...' : 'Add to calendar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
