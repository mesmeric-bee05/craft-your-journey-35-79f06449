import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, CartesianGrid } from 'recharts';
import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/lib/logger';

interface SLAPerformanceChartProps {
  dateRange: number;
}

interface SlaRow {
  created_at: string;
  first_response_breached: boolean | null;
  resolution_breached: boolean | null;
}

interface Point {
  date: string;
  firstResponse: number | null;
  resolution: number | null;
}

const chartConfig = {
  firstResponse: {
    label: 'First Response',
    color: 'hsl(var(--chart-1))',
  },
  resolution: {
    label: 'Resolution',
    color: 'hsl(var(--chart-2))',
  },
};

/** Groups real SLA tracking rows per day and returns compliance percentages. */
function buildSeries(rows: SlaRow[], days: number): Point[] {
  const buckets = new Map<string, { frTotal: number; frOk: number; resTotal: number; resOk: number }>();

  for (const row of rows) {
    const d = new Date(row.created_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const b = buckets.get(key) ?? { frTotal: 0, frOk: 0, resTotal: 0, resOk: 0 };
    if (row.first_response_breached !== null && row.first_response_breached !== undefined) {
      b.frTotal += 1;
      if (!row.first_response_breached) b.frOk += 1;
    }
    if (row.resolution_breached !== null && row.resolution_breached !== undefined) {
      b.resTotal += 1;
      if (!row.resolution_breached) b.resOk += 1;
    }
    buckets.set(key, b);
  }

  const points: Point[] = [];
  for (let i = days; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const b = buckets.get(key);
    points.push({
      date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      firstResponse: b && b.frTotal > 0 ? Math.round((b.frOk / b.frTotal) * 100) : null,
      resolution: b && b.resTotal > 0 ? Math.round((b.resOk / b.resTotal) * 100) : null,
    });
  }
  return points;
}

export function SLAPerformanceChart({ dateRange }: SLAPerformanceChartProps) {
  const days = Math.min(Math.max(dateRange, 1), 30);
  const [data, setData] = useState<Point[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setFailed(false);
      try {
        const since = new Date();
        since.setDate(since.getDate() - days);
        const { data: rows, error } = await supabase
          .from('sla_tracking')
          .select('created_at, first_response_breached, resolution_breached')
          .gte('created_at', since.toISOString())
          .order('created_at', { ascending: true });
        if (error) throw error;
        if (!cancelled) setData(buildSeries((rows ?? []) as SlaRow[], days));
      } catch (err) {
        logger.error('Failed to load SLA trend', err, { component: 'SLAPerformanceChart' });
        if (!cancelled) {
          setFailed(true);
          setData([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [days]);

  const hasData = data.some((p) => p.firstResponse !== null || p.resolution !== null);

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle>SLA Compliance Trend</CardTitle>
        <CardDescription>
          First response and resolution compliance rates from your tracked conversations
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex h-[300px] items-center justify-center text-sm text-muted-foreground" aria-busy="true">
            Loading SLA data…
          </div>
        ) : failed ? (
          <div className="flex h-[300px] items-center justify-center text-center text-sm text-muted-foreground">
            Could not load SLA data. Pull to refresh or try again shortly.
          </div>
        ) : !hasData ? (
          <div className="flex h-[300px] items-center justify-center px-6 text-center text-sm text-muted-foreground">
            No tracked conversations with SLA results in this period yet. Rates appear here once conversations with an SLA policy are tracked.
          </div>
        ) : (
          <ChartContainer config={chartConfig} className="h-[300px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => `${value}%`}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                  type="monotone"
                  dataKey="firstResponse"
                  stroke="var(--color-firstResponse)"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="resolution"
                  stroke="var(--color-resolution)"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
