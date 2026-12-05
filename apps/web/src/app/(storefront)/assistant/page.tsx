import type { Metadata } from "next";
import { AiAssistant } from "@/components/ai/assistant";

export const metadata: Metadata = {
  title: "Smart product finder",
  description:
    "Describe what you need in plain words or Hinglish and find it in the catalogue.",
};

export default function AssistantPage() {
  return (
    <div className="container-page py-12">
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <h1 className="font-display text-display-sm font-semibold">Find hardware in your own words</h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          Search in English, Hindi or everyday shop language. You can also paste a complete
          material list or add an item that is not yet in the catalogue.
        </p>
      </div>
      <AiAssistant />
    </div>
  );
}
