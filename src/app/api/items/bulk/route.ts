import { handler, readJson } from "@/lib/wardrobe/http";
import { groupAsSet, markClean, markWorn, ungroup, getItems, updateItem } from "@/lib/wardrobe/queries";
import { BulkActionSchema } from "@/lib/wardrobe/schemas";

/** POST /api/items/bulk — { action: "markWorn" | "markClean" | "group" | "ungroup" | "setStatus", ids, ... } */
export const POST = handler(async (req, user) => {
  const body = await readJson(req, BulkActionSchema);
  switch (body.action) {
    case "markWorn":
      return Response.json({ items: markWorn(user.id, body.ids, body.date) });
    case "markClean":
      return Response.json({ items: markClean(user.id, body.ids) });
    case "group": {
      const setId = groupAsSet(user.id, body.ids);
      return Response.json({ setId, items: getItems(user.id, body.ids) });
    }
    case "ungroup":
      ungroup(user.id, body.ids);
      return Response.json({ items: getItems(user.id, body.ids) });
    case "setStatus":
      for (const id of body.ids) updateItem(user.id, id, { status: body.status });
      return Response.json({ items: getItems(user.id, body.ids) });
  }
});
