import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Users, Info } from 'lucide-react';

/**
 * The entrepreneur community is not open yet. We do not show sample posts or a
 * composer that saves nothing. This tab explains the status honestly.
 */
export function CommunityTab() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg font-display flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            Community
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            A safe, anonymous space for entrepreneurs to share wins and hard days.
          </p>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p className="flex items-start gap-2">
            <Info className="w-4 h-4 mt-0.5 shrink-0" />
            The community space is not open yet. SmartReach does not show sample posts. We will open it after moderation
            and privacy checks are in place, so that anything you share stays safe and anonymous.
          </p>
          <p>
            In the meantime, you can use the check-ins, journal and supportive chat tabs. If you are in crisis, please
            contact a Kenyan helpline or a health worker. This app is not an emergency service.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
