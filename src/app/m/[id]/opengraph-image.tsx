import { ImageResponse } from "next/og";
import { loadSharedMap } from "@/lib/server/share";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A shared idea map";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const map = await loadSharedMap(id);
  const ideas = (map?.ideas ?? []).filter((i) => i.kind !== "tag").slice(0, 9);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#0a0a0a",
          color: "#fafafa",
          padding: 64,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ fontSize: 40, fontWeight: 700 }}>Idea map</div>
        <div style={{ fontSize: 26, color: "#a1a1aa", marginTop: 8 }}>
          {`${map?.ideas.length ?? 0} ideas. Open it and remix your own.`}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginTop: 48 }}>
          {ideas.map((i) => (
            <div
              key={i.id}
              style={{
                display: "flex",
                background: "#818cf8",
                color: "#09090b",
                borderRadius: 999,
                padding: "14px 28px",
                fontSize: 30,
              }}
            >
              {i.text.slice(0, 32)}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
