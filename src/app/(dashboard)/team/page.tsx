import { redirect } from "next/navigation";

// The Order team starts on COD confirmation.
export default function TeamHome() {
  redirect("/team/confirmation");
}
