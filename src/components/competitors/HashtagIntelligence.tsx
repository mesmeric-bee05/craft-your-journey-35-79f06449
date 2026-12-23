import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Info, Hash } from 'lucide-react';

interface HashtagIntelligenceProps {
  competitors: { id: string; name: string }[];
}

/**
 * Hashtag Intelligence needs real competitor post data from connected channels.
 * Until that data exists we show an honest notice instead of invented figures.
 */
export function HashtagIntelligence({ competitors }: HashtagIntelligenceProps) {
  if (competitors.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>Add competitors to track them here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <Hash className="w-5 h-5 text-primary" />
          Hashtag Intelligence
        </h3>
        <p className="text-sm text-muted-foreground">Hashtags your competitors use, from real post data</p>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Info className="w-4 h-4 text-muted-foreground" /> Not live yet
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-muted-foreground">
          Hashtag performance needs real posts from your competitors' public channels. SmartReach does not show made-up
          engagement numbers. When a competitor channel is connected and its posts are imported, the real hashtags,
          usage counts and engagement rates will appear here.
        </CardContent>
      </Card>
    </div>
  );
}
