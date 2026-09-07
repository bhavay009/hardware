import type { Metadata } from "next";
import { AiAssistant } from "@/components/ai/assistant";

export const metadata: Metadata = {
  title: "AI assistant",
  description:
    "Describe what you need in plain words, speak your order, or photograph an item — and find it in the catalogue.",
};

export default function AssistantPage() {
  return (
    <div className="container-page py-12">
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <h1 className="font-display text-display-sm font-semibold">Ask for it your way</h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          Describe the job, speak the order the way you would at the counter, or photograph
          the fitting you need to replace. Everything the assistant proposes is a draft you
          confirm — nothing is ordered on your behalf.
        </p>
      </div>
      <AiAssistant />
    </div>
  );
}
