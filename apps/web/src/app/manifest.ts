import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app", name: "VyaparFlow", short_name: "VyaparFlow", description: "Billing, stock and khata for Indian shops.",
    start_url: "/app", scope: "/", display: "standalone", background_color: "#7d1728", theme_color: "#7d1728", lang: "en-IN", categories: ["business", "finance"],
    icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
    shortcuts: [{ name: "New sale", url: "/app/sales/new" }, { name: "Products", url: "/app/products" }, { name: "Customers", url: "/app/customers" }],
  };
}
