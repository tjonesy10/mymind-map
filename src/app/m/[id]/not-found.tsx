import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">This shared map wasn&apos;t found</h1>
      <Link className="underline" href="/">
        Start your own map
      </Link>
    </div>
  );
}
