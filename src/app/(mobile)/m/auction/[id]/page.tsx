import type { Metadata } from "next";
import { AuctionDetailView } from "@/components/features/auction/detail/AuctionDetailView";
import { fetchPublishedProduct } from "@/services/products";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_RE.test(id)) return {};
  const product = await fetchPublishedProduct(id).catch(() => null);
  if (!product) return {};
  const desc = product.description.slice(0, 160);
  const cover = product.thumbnailUrls[0] || product.imageUrls[0];
  return {
    title: product.title,
    description: desc,
    alternates: { canonical: `/auction/${id}` },
    openGraph: {
      title: product.title,
      description: desc,
      images: cover ? [{ url: cover }] : undefined,
    },
  };
}

export default async function MobileAuctionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AuctionDetailView id={id} surface="mobile" />;
}
