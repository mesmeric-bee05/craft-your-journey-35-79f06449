import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Info, Play } from 'lucide-react';

interface Competitor { id: string; name: string; }

interface CompetitorReelsFeedProps { competitors: Competitor[]; }

/**
 * Competitor content feed needs real posts imported from connected competitor channels.
 * Until that data exists we show an honest notice instead of invented posts.
 */
export function CompetitorReelsFeed({ competitors }: CompetitorReelsFeedProps) {
  if (competitors.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>Add competitors first to track their content.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <Play className="w-5 h-5 text-primary" />
          Competitor Content Feed
        </h3>
        <p className="text-sm text-muted-foreground">Top recent posts from the competitors you follow</p>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Info className="w-4 h-4 text-muted-foreground" /> Not live yet
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-muted-foreground">
          This feed needs real posts imported from your competitors' public pages. SmartReach does not show invented
          posts, likes or view counts. You have saved {competitors.length === 1 ? '1 competitor' : `${competitors.length} competitors`};
          when channel import is available, their real posts will appear here.
        </CardContent>
      </Card>
    </div>
  );
}
