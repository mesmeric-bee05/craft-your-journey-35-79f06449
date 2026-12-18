import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Keyboard } from 'lucide-react';

const groups = [
  {
    title: 'Anywhere',
    shortcuts: [
      { keys: ['Ctrl/⌘', 'K'], action: 'Open global search' },
    ],
  },
  {
    title: 'In the Inbox',
    shortcuts: [
      { keys: ['J', '↓'], action: 'Next conversation' },
      { keys: ['K', '↑'], action: 'Previous conversation' },
      { keys: ['Enter', 'O'], action: 'Open selected conversation' },
      { keys: ['Esc'], action: 'Close conversation' },
      { keys: ['/'], action: 'Focus search' },
      { keys: ['R'], action: 'Reply to conversation' },
      { keys: ['E'], action: 'Mark as resolved' },
      { keys: ['A'], action: 'Archive conversation' },
      { keys: ['I'], action: 'Show or hide customer info' },
      { keys: ['1'], action: 'Set status to Open' },
      { keys: ['2'], action: 'Set status to Pending' },
      { keys: ['3'], action: 'Set status to Resolved' },
      { keys: ['4'], action: 'Set status to Archived' },
      { keys: ['?'], action: 'Show all shortcuts' },
    ],
  },
];

export function KeyboardShortcutsSection() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Keyboard className="w-5 h-5" />Keyboard Shortcuts</CardTitle>
        <CardDescription>Speed up your workflow with these shortcuts. Inbox shortcuts work when you are not typing in a text box.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {groups.map((group) => (
          <div key={group.title}>
            <h4 className="text-sm font-medium text-muted-foreground mb-3">{group.title}</h4>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.shortcuts.map((shortcut) => (
                <div key={shortcut.action} className="flex items-center justify-between gap-2 p-3 rounded-lg bg-muted/50">
                  <span className="text-sm text-muted-foreground">{shortcut.action}</span>
                  <div className="flex gap-1 flex-shrink-0">
                    {shortcut.keys.map((key, j) => (
                      <kbd key={j} className="px-2 py-1 text-xs font-semibold bg-background border rounded shadow-sm">{key}</kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
