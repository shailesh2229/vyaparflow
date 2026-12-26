import { Panel, Skeleton } from "./ui";

/** The dashboard's own shape. Shown while the shop opens and while its figures load, so nothing moves in between. */
export function HomeLoading() {
  return <div aria-busy className="space-y-5"><div className="space-y-3 pb-1"><Skeleton className="w-40" /><Skeleton className="h-9 w-80 max-w-full" /><Skeleton className="w-56" /></div>
    <Panel className="grid grid-cols-2 lg:grid-cols-4">{[1, 2, 3, 4].map((n) => <div key={n} className="space-y-3 px-5 py-5"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-7 w-32 max-w-full" /><Skeleton className="h-3 w-28" /></div>)}</Panel>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"><Panel className="space-y-6 p-5"><Skeleton className="h-5 w-44" /><Skeleton className="h-64 rounded-lg" /></Panel><Panel className="space-y-5 p-5"><Skeleton className="h-5 w-36" />{[1, 2, 3, 4, 5].map((n) => <Skeleton key={n} className="h-9" />)}</Panel></div></div>;
}
