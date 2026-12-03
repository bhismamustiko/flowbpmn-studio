"use client";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { Suspense } from "react";

// bpmn-js membutuhkan DOM browser, jadi hanya dimuat di sisi klien.
const BpmnEditor = dynamic(() => import("@/components/editor/BpmnEditor"), { ssr: false });

function EditorLoader() {
  const { projectId } = useParams<{ projectId: string }>();
  return <BpmnEditor projectId={projectId} />;
}

export default function EditorPage() {
  return (
    <Suspense fallback={null}>
      <EditorLoader />
    </Suspense>
  );
}
