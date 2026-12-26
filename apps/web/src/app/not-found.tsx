import { LinkButton } from "@/components/ui";
export default function NotFound() { return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="text-4xl">This page isn't in the book</h1><p className="mt-2 text-ink-2">The address may be old or mistyped.</p><LinkButton href="/" className="mt-6">Go to the start</LinkButton></div></main>; }
