"use client";
import dynamic from "next/dynamic";

// Pratinjau memakai bpmn-js yang membutuhkan DOM browser.
const AiGenerator = dynamic(() => import("@/components/ai/AiGenerator"), { ssr: false });

export default function AiPage() {
  return <AiGenerator />;
}
