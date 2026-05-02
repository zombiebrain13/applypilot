import { redirect } from "next/navigation";

export default async function MatchResultPage() {
  // Match results are rendered from the signed-in user's Jobs flow. Avoid
  // server-side resource lookup by route id here unless a server auth context is added.
  redirect("/dashboard/jobs");
}
