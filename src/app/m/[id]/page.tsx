import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { IdeaMapApp } from "@/components/idea-map/idea-map-app";
import { loadSharedMap } from "@/lib/server/share";

export async function generateMetadata(props: PageProps<"/m/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const map = await loadSharedMap(id);
  const n = map?.ideas.length ?? 0;
  return {
    title: map?.title ?? "A shared idea map",
    description: n ? `${n} ideas linked on a map. Open it and remix your own copy.` : "A shared idea map.",
  };
}

async function Shared({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const map = await loadSharedMap(id);
  if (!map) notFound();
  return <IdeaMapApp initial={map} readOnly />;
}

export default function SharedPage(props: PageProps<"/m/[id]">) {
  return (
    <Suspense fallback={<div className="text-muted-foreground p-6 text-sm">Loading the shared map...</div>}>
      <Shared params={props.params} />
    </Suspense>
  );
}
