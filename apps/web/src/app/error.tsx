"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui";
import { t } from "@/lib/i18n";
import { reportError } from "@/lib/report";
export default function Broken({ error }: { error: Error }) {
  useEffect(() => reportError(error), [error]);
  return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="text-4xl">{t("This page stopped working")}</h1><p className="mt-2 max-w-md text-ink-2">{t("Your saved bills and stock are safe. Open the page again to carry on.")}</p><Button className="mt-6" onClick={() => location.reload()}>Open it again</Button></div></main>;
}
