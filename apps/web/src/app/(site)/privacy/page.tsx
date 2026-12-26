import { Prose } from "@/components/prose";
import { LEGAL_UPDATED, SUPPORT_EMAIL } from "@/lib/site";
export const metadata = { title: "Privacy" };
export default function Privacy() {
  return <Prose title="Privacy" intro={<>What VyaparFlow keeps, why, and what you can do about it. Last changed on {LEGAL_UPDATED}.</>} parts={[
    { title: "What we keep", body: <ul><li><strong>Your account:</strong> name, email, and a one-way hash of your password.</li><li><strong>Your sign-ins:</strong> the device's browser name, address and last use, so you can be signed out safely.</li><li><strong>Your shop's records:</strong> products, bills, payments, customers, suppliers, expenses and who changed what.</li></ul> },
    { title: "Why we keep it", body: <p>Only to run the service for you. We don't sell it, show adverts, or use one shop's records for another.</p> },
    { title: "Your customers' details", body: <p>The names and phone numbers you add belong to your shop. You decide what to record and should only record what you need. We handle them on your behalf.</p> },
    { title: "Cookies", body: <p>One cookie keeps you signed in. Your language, theme and hidden-amounts choice are saved on your device. There are no tracking or advertising cookies.</p> },
    { title: "Who else sees it", body: <p>People you invite to your shop see what their role allows. If you pay for a plan, Razorpay handles the payment and we never receive your card number. Email is sent through a mail provider. Your bills go to WhatsApp only when you press send.</p> },
    { title: "Keeping and deleting", body: <p>Owners can download everything from Settings. To close an account and have its records removed, {SUPPORT_EMAIL ? <>write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></> : <>use the address on the <a href="/contact">contact page</a></>}. Nightly backups are replaced after seven copies.</p> },
  ]} />;
}
