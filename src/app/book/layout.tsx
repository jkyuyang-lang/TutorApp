import { PublicShell } from "@/components/public-shell";

export default async function BookLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PublicShell>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {children}
      </div>
    </PublicShell>
  );
}
