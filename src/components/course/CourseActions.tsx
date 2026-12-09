'use client';

import OverflowMenu, { type MenuItem } from './OverflowMenu';

interface CourseActionsProps {
  isRouteCreated: boolean;
  canCreateRoute: boolean;
  onCreateRoute: () => void;
  menuItems: MenuItem[];
}

/** "경로 생성" button plus an overflow menu for secondary actions. */
export default function CourseActions({ isRouteCreated, canCreateRoute, onCreateRoute, menuItems }: CourseActionsProps) {
  return (
    <div className="cb-actions">
      <button className="btn btn-primary cb-actions-main" onClick={onCreateRoute} disabled={!canCreateRoute && !isRouteCreated}>
        {isRouteCreated ? '🔄 다시 생성' : '✨ 경로 생성'}
      </button>
      <OverflowMenu items={menuItems} label="추가 기능" />
    </div>
  );
}
