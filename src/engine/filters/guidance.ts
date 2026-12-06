/** FR-32, FR-33: the questions to ask, the documents to demand, and the Protector of Emigrants office. All from stored lists. */
import type { CheckFilter } from "../types";

export const guidanceFilter: CheckFilter = {
  name: "guidance",
  requirements: ["FR-32", "FR-33"],
  async apply(ctx) {
    const kind = ctx.offer.offerType === "direct" ? "direct" : "agent";
    const items = (await ctx.data.guidance()).filter((g) => g.appliesTo === "all" || g.appliesTo === kind);
    ctx.result.guidance = {
      questions: items.filter((g) => g.kind === "question").map((g) => g.text),
      documents: items.filter((g) => g.kind === "document").map((g) => g.text),
    };
    const offices = await ctx.data.protectorOffices(ctx.offer.district);
    ctx.result.offices = { district: ctx.offer.district, forDistrict: offices.forDistrict, all: offices.all };
  },
};
