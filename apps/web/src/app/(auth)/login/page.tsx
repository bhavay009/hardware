import { redirect } from "next/navigation";

/** Customer accounts are not part of the storefront experience. */
export default function LoginPage() {
  redirect("/");
}
