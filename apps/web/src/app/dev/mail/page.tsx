"use client";
import { useQuery } from "@tanstack/react-query";
import { Button, Empty, Failed, Panel } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
/** Stands in for an inbox while developing. The API refuses this in production. */
export default function Mail() {
  const { data: d, error, refetch } = useQuery<any[]>({ queryKey: ["mail"], queryFn: () => api("/dev/mail"), refetchInterval: 3000 });
  return <main className="mx-auto max-w-2xl px-5 py-10"><h1 className="text-[1.75rem]">Local inbox</h1><p className="mb-6 mt-1 text-ink-2">No mail leaves this computer. Messages the app would send are kept here.</p>{error ? <Failed error={error} retry={() => void refetch()} /> : !d?.length ? <Panel><Empty title="No mail yet">Register, invite someone or email a bill.</Empty></Panel> : <div className="space-y-4">{d.map((m) => <Panel key={m.id} className="p-5"><p className="text-[0.875rem] text-ink-2">To {m.to}, {dateTime(m.createdAt)}</p><h2 className="mt-1 text-[1.125rem]">{m.subject}</h2><p className="mt-2 whitespace-pre-line">{m.body}</p>{m.link && <Button className="mt-4" onClick={() => { location.href = m.link; }}>Open the link</Button>}</Panel>)}</div>}</main>;
}
