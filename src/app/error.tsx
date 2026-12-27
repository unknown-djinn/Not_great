"use client";
// The error message and stack are never shown to the person; only a generic notice and Next's opaque digest.
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md p-8 text-center">
      <h1 className="font-display text-xl font-bold">Something went wrong</h1>
      <p className="mt-2 text-sm text-slate2-700">Please try again. If it keeps happening, quote this code: <code>{error.digest ?? "none"}</code></p>
      <button className="btn-primary mt-4" onClick={reset}>Try again</button>
    </main>
  );
}
