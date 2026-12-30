import { redirect } from "next/navigation";

export default function LegacyImportsRedirectPage() {
  redirect("/app/data-imports");
}
