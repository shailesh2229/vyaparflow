import { Prose } from "@/components/prose";
import { LEGAL_UPDATED, SUPPORT_EMAIL } from "@/lib/site";
export const metadata = { title: "Terms" };
export default function Terms() {
  return <Prose title="Terms" intro={<>The agreement between you and VyaparFlow, in plain words. Last changed on {LEGAL_UPDATED}.</>} parts={[
    { title: "Using the service", body: <p>You may use VyaparFlow to run a lawful business. Keep your password to yourself, give each person their own sign-in, and don't try to reach another shop's records or overload the service.</p> },
    { title: "Your records", body: <p>What you enter is yours. You allow us to store and process it to run the service. You are responsible for its accuracy, and for having the right to record your customers' details.</p> },
    { title: "Tax and accounts", body: <p>VyaparFlow does the arithmetic with the rates you set. It is not tax advice and does not file returns. Check the figures with your accountant before you rely on them for a filing.</p> },
    { title: "Plans and payment", body: <p>Free has limits, shown on the pricing page. Paid plans last one month from payment. When one ends you have seven more days, and then the shop goes back to Free with its records intact.</p> },
    { title: "The live demo", body: <p>The demo is a shared sample shop. Others can see what you type there, and it is replaced with a fresh one regularly. Don't enter real details.</p> },
    { title: "If something goes wrong", body: <p>We work to keep the service running and your records safe, but can't promise it will never fail. Download your data regularly if you depend on it.</p> },
    { title: "Contact", body: <p>Questions about these terms go to {SUPPORT_EMAIL ? <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> : <>the address on the <a href="/contact">contact page</a></>}.</p> },
  ]} />;
}
