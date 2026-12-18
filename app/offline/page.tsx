import Link from 'next/link';

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F6] px-6 text-center text-[#141413] dark:bg-[#0D0E10] dark:text-[#F2F1ED]">
      <div className="max-w-md space-y-4">
        <h1 className="font-display text-3xl font-semibold tracking-tight">
          You are offline
        </h1>
        <p className="text-sm text-[#141413]/75 dark:text-[#F2F1ED]/75">
          Project y needs a connection to load new posts. Check your connection
          and try again.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-lg bg-[#141413] px-5 py-2.5 text-sm font-medium text-[#FAF9F6] transition-opacity hover:opacity-90 dark:bg-[#F2F1ED] dark:text-[#141413]"
          >
            Try again
          </Link>
        </div>
      </div>
    </main>
  );
}
