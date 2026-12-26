import type { Plan } from "@vyapar/shared/access";
import { plural } from "@/lib/format";
/** Only what the product enforces today; both the pricing page and billing read this. */
export const planLines = (p: Plan) => [p.products ? `${p.products.toLocaleString("en-IN")} products` : "Unlimited products", p.invoicesPerMonth ? `${p.invoicesPerMonth} bills a month` : "Unlimited bills", p.members === 1 ? "Just you" : `${plural(p.members!, "person", "people")} on the team`, p.advancedReports ? "All ten reports, with profit and khata" : "Five everyday reports"];
