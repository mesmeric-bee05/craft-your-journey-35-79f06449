import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Play, Video, CheckCircle } from 'lucide-react';
import { VideoPlayerDialog } from './VideoPlayerDialog';
import { cn } from '@/lib/utils';

const tutorials = [
  { id: 1, title: 'Dashboard tour', description: 'See your key numbers, notifications and quick actions.', steps: 4, category: 'Getting Started', thumbnail: 'bg-gradient-to-br from-primary/20 to-accent/20' },
  { id: 2, title: 'Social Inbox', description: 'Read and reply to customer conversations from one place.', steps: 4, category: 'Social Inbox', thumbnail: 'bg-gradient-to-br from-accent/20 to-primary/20' },
  { id: 3, title: 'AI Marketing', description: 'Write posts, SMS, posters and plans with AI, then plan them on the calendar.', steps: 4, category: 'AI Marketing', thumbnail: 'bg-gradient-to-br from-primary/30 to-secondary/30' },
  { id: 4, title: 'M-Pesa payments', description: 'Send payment prompts from Till and track your wallet.', steps: 3, category: 'Payments', thumbnail: 'bg-gradient-to-br from-success/20 to-primary/20' },
  { id: 5, title: 'Live Studio', description: 'Set up a live broadcast and review past streams.', steps: 3, category: 'Live Studio', thumbnail: 'bg-gradient-to-br from-destructive/20 to-accent/20' },
  { id: 6, title: 'Team and roles', description: 'Invite team members and see how roles work.', steps: 3, category: 'Team', thumbnail: 'bg-gradient-to-br from-warning/20 to-primary/20' },
];

export function VideoTutorialsSection() {
  const [selectedTutorial, setSelectedTutorial] = useState<typeof tutorials[0] | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [watched, setWatched] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('smartreach_watched_tutorials') || '[]');
    } catch { return []; }
  });

  const handlePlay = (tutorial: typeof tutorials[0]) => {
    setSelectedTutorial(tutorial);
    setDialogOpen(true);
  };

  const handleComplete = (id: number) => {
    const updated = watched.includes(id) ? watched : [...watched, id];
    setWatched(updated);
    localStorage.setItem('smartreach_watched_tutorials', JSON.stringify(updated));
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Video className="w-5 h-5 text-primary" /> Guided Walkthroughs
          </CardTitle>
          <CardDescription>Short step-by-step guides you can read at your own pace</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tutorials.map((tutorial) => {
              const isWatched = watched.includes(tutorial.id);
              return (
                <div
                  key={tutorial.id}
                  className={cn(
                    'group rounded-xl border overflow-hidden hover:shadow-medium transition-all cursor-pointer',
                    isWatched && 'ring-1 ring-primary/30'
                  )}
                  onClick={() => handlePlay(tutorial)}
                >
                  <div className={`relative h-32 ${tutorial.thumbnail} flex items-center justify-center`}>
                    <div className="w-12 h-12 rounded-full bg-background/90 flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform">
                      {isWatched ? (
                        <CheckCircle className="w-5 h-5 text-primary" />
                      ) : (
                        <Play className="w-5 h-5 text-primary ml-0.5" />
                      )}
                    </div>
                    <Badge className="absolute top-2 right-2 text-xs" variant="secondary">
                      {tutorial.steps} steps
                    </Badge>
                    {isWatched && (
                      <Badge className="absolute top-2 left-2 text-xs bg-primary text-primary-foreground">
                        Done
                      </Badge>
                    )}
                  </div>
                  <div className="p-3">
                    <Badge variant="outline" className="text-xs mb-2">{tutorial.category}</Badge>
                    <h4 className="font-medium text-sm leading-tight">{tutorial.title}</h4>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{tutorial.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <VideoPlayerDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        tutorial={selectedTutorial}
        onComplete={handleComplete}
      />
    </>
  );
}
