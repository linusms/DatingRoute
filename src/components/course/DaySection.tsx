'use client';

import { Fragment, type ReactNode } from 'react';
import type { CoursePlace } from '@/lib/types';
import { isMainStop, isPlanB } from '@/lib/places';
import type { PlanBDetour } from '@/lib/dayPlan';

export interface DaySectionProps {
  /** The day's rows in order */
  rows: CoursePlace[];
  detours: Map<string, PlanBDetour>;
  header?: ReactNode;
  renderStop: (row: CoursePlace) => ReactNode;
  renderPlanB: (row: CoursePlace) => ReactNode;
  renderLeg: (from: CoursePlace, to: CoursePlace, branches: ReactNode | null) => ReactNode;
  footer?: ReactNode;
}

/**
 * One day: main stops joined by legs, 플랜B hanging off the leg between the main stops around it
 * (spec §7.2) — above the first stop when none comes before, below the last when none comes after.
 */
export default function DaySection({ rows, detours, header, renderStop, renderPlanB, renderLeg, footer }: DaySectionProps) {
  const mains = rows.filter(isMainStop);
  const planBs = rows.filter(isPlanB);
  const branch = (row: CoursePlace) => <div key={row.id} className="dp-branch">{renderPlanB(row)}</div>;
  const branchesAfter = (afterId: string | null) => planBs.filter((b) => (detours.get(b.id)?.afterId ?? null) === afterId);

  if (mains.length === 0) {
    return (
      <div className="dp-day">
        {header}
        {planBs.length > 0 && <div className="dp-branch-group">{planBs.map(branch)}</div>}
        {footer}
      </div>
    );
  }

  const head = branchesAfter(null);
  return (
    <div className="dp-day">
      {header}
      {head.length > 0 && <div className="dp-branch-group head">{head.map(branch)}</div>}
      {mains.map((stop, i) => {
        const next = mains[i + 1];
        const mine = branchesAfter(stop.id);
        return (
          <Fragment key={stop.id}>
            {renderStop(stop)}
            {next
              ? renderLeg(stop, next, mine.length > 0 ? mine.map(branch) : null)
              : mine.length > 0 && <div className="dp-branch-group tail">{mine.map(branch)}</div>}
          </Fragment>
        );
      })}
      {footer}
    </div>
  );
}
