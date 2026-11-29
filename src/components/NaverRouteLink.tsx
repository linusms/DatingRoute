'use client';

import React from 'react';
import { naverSearchUrl, openNaverRoute, type NaverRouteMode } from '@/lib/links';

interface LinkPlace {
  title: string;
  mapx: number;
  mapy: number;
}

interface NaverRouteLinkProps {
  to: LinkPlace;
  /** Omit to start from the user's current location */
  from?: LinkPlace | null;
  mode: NaverRouteMode;
  className?: string;
  title?: string;
  children: React.ReactNode;
}

/** Directions in the Naver Map app on phones; on desktop, the destination on Naver Map web. */
export default function NaverRouteLink({ to, from, mode, className, title = '네이버 지도에서 길찾기', children }: NaverRouteLinkProps) {
  return (
    <a
      href={naverSearchUrl(to.title)}
      target="_blank"
      rel="noreferrer"
      className={className}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        openNaverRoute(e, to, mode, from);
      }}
    >
      {children}
    </a>
  );
}
