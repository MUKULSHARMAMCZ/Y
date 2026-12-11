import React from 'react';
import { AppShell } from '../src/components/AppShell';

export default function RouteLoading() {
  return (
    <AppShell>
      <div className="px-4 sm:px-6 py-6 border-b border-[#E6E3DC] dark:border-[#24262B] space-y-2.5 animate-pulse">
        <div className="h-7 w-44 rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
        <div className="h-3.5 w-72 max-w-full rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
      </div>
      <div className="divide-y divide-[#E6E3DC] dark:divide-[#24262B]">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="px-4 sm:px-6 py-5 flex gap-3.5 animate-pulse">
            <div className="w-10 h-10 rounded-full bg-[#ECEAE4] dark:bg-[#1E2026] shrink-0" />
            <div className="flex-1 space-y-2.5">
              <div className="h-3.5 w-40 rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
              <div className="h-3.5 w-full rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
              <div className="h-3.5 w-4/5 rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
            </div>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
