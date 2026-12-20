import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useBusiness } from '@/hooks/useBusiness';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { logger } from '@/lib/logger';

export interface AIContent {
  id: string;
  business_id: string;
  user_id: string;
  prompt: string;
  content: string;
  content_type: 'caption' | 'social_post' | 'description' | 'email' | 'sms' | 'blog' | 'ad_copy' | 'hashtags' | 'poster_flyer' | 'promo_offer' | 'product_launch' | 'video_script' | 'google_business_post' | 'content_plan' | 'image_brief' | 'voiceover_script' | 'whatsapp_script' | 'forecast' | 'analysis' | 'photo_tips';
  language: string;
  tone: string;
  platform: string | null;
  tokens_used: number;
  rating: number | null;
  is_used: boolean;
  created_at: string;
}

interface GenerateContentParams {
  prompt: string;
  contentType: AIContent['content_type'];
  language?: string;
  tone?: string;
  platform?: string;
  goal?: 'awareness' | 'sales' | 'leads' | 'engagement' | 'trust' | 'retention';
  audience?: string;
  details?: string;
  cta?: string;
  keywords?: string;
  emoji?: 'none' | 'light' | 'rich';
  length?: 'auto' | 'short' | 'medium' | 'long';
  variants?: number;
}

interface UseAIContentReturn {
  contentHistory: AIContent[];
  loading: boolean;
  generating: boolean;
  error: string | null;
  generateContent: (params: GenerateContentParams) => Promise<string | null>;
  rateContent: (id: string, rating: number) => Promise<void>;
  markAsUsed: (id: string) => Promise<void>;
  refetch: () => Promise<void>;
}

export function useAIContent(): UseAIContentReturn {
  const { business } = useBusiness();
  const { user } = useAuth();
  const { toast } = useToast();
  const [contentHistory, setContentHistory] = useState<AIContent[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchContentHistory = useCallback(async () => {
    if (!business?.id) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const { data, error: fetchError } = await supabase
        .from('ai_content')
        .select('*')
        .eq('business_id', business.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (fetchError) throw fetchError;

      setContentHistory(data as unknown as AIContent[]);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [business?.id]);

  useEffect(() => {
    fetchContentHistory();
  }, [fetchContentHistory]);

  const generateContent = async (params: GenerateContentParams): Promise<string | null> => {
    if (!business?.id || !user) {
      toast({ title: 'Error', description: 'Business not found', variant: 'destructive' });
      return null;
    }

    try {
      setGenerating(true);
      setError(null);

      const { data, error: invokeError } = await supabase.functions.invoke('generate-content', {
        body: {
          prompt: params.prompt,
          contentType: params.contentType,
          language: params.language || 'en',
          tone: params.tone || 'professional',
          platform: params.platform || undefined,
          goal: params.goal || undefined,
          audience: params.audience?.trim() || undefined,
          details: params.details?.trim() || undefined,
          cta: params.cta?.trim() || undefined,
          keywords: params.keywords?.trim() || undefined,
          emoji: params.emoji || 'light',
          length: params.length || 'auto',
          variants: params.variants || 1,
          // Note: no businessId/userId here — the generator's strict schema
          // rejects unknown fields and derives identity from the JWT.
        },
      });

      if (invokeError) throw invokeError;

      const generatedContent = data?.content;

      if (generatedContent) {
        // Save to database
        await supabase.from('ai_content').insert({
          business_id: business.id,
          user_id: user.id,
          prompt: params.prompt,
          content: generatedContent,
          content_type: params.contentType,
          language: params.language || 'en',
          tone: params.tone || 'professional',
          platform: params.platform,
          tokens_used: data?.tokensUsed || 0,
        } as any);

        fetchContentHistory();
        toast({ title: 'Content generated successfully!' });
        return generatedContent;
      }

      return null;
    } catch (err: any) {
      setError(err.message);
      toast({ title: 'Generation failed', description: err.message, variant: 'destructive' });
      return null;
    } finally {
      setGenerating(false);
    }
  };

  const rateContent = async (id: string, rating: number) => {
    try {
      const { error } = await supabase
        .from('ai_content')
        .update({ rating })
        .eq('id', id);

      if (error) throw error;

      setContentHistory((prev) =>
        prev.map((c) => (c.id === id ? { ...c, rating } : c))
      );
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    }
  };

  const markAsUsed = async (id: string) => {
    try {
      const { error } = await supabase
        .from('ai_content')
        .update({ is_used: true })
        .eq('id', id);

      if (error) throw error;

      setContentHistory((prev) =>
        prev.map((c) => (c.id === id ? { ...c, is_used: true } : c))
      );
    } catch (err: any) {
      logger.error('Error marking content as used', err, { hook: 'useAIContent', contentId: id });
    }
  };

  return {
    contentHistory,
    loading,
    generating,
    error,
    generateContent,
    rateContent,
    markAsUsed,
    refetch: fetchContentHistory,
  };
}
