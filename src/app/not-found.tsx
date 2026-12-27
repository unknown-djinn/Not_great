import Link from "next/link";
export default function NotFound() {
  return (
    <main className="mx-auto max-w-md p-8 text-center">
      <h1 className="font-display text-xl font-bold">Page not found</h1>
      <Link href="/" className="btn-primary mt-4">Back to PlateB</Link>
    </main>
  );
}
