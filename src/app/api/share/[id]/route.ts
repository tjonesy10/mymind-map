import { loadSharedMap } from "@/lib/server/share";

export async function GET(_req: Request, ctx: RouteContext<"/api/share/[id]">) {
  const { id } = await ctx.params;
  const map = await loadSharedMap(id);
  if (!map) return Response.json({ error: "This shared map wasn't found." }, { status: 404 });
  return Response.json(map);
}
